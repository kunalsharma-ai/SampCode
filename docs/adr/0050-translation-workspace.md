# 0050. Translation workspace with Google Translate; Settings sub-sections

Date: 2026-12-16 · Status: Accepted

## Context

Kunal asked (2026-12-16) for three changes:

1. Themes and appearance should not be a menu entry of their own but a sub-section of Settings, called
   "Application view settings".
2. The Languages tab should list every question and answer already programmed, with the translation next to
   each, offer every language, translate automatically with Google Translate, show each question translated in
   a pane on the right, and let the user translate by hand, one text at a time, or correct the automatic
   translation afterwards.
3. The survey's separate Preview tab should go: each question has its own Preview button and the test link is
   at the top of the survey page.

His standing rule (ADR 0043) is that every API key is entered in the app and stored in the database.

## Decision

- **Google Translate is a platform integration** (`googletranslate`, Settings > Integrations), with one secret
  field, the Google Cloud API key, sealed like every other secret. There is no environment variable for the key;
  `GOOGLE_TRANSLATE_API_BASE` only points tests at a stand-in. "Test connection" lists the languages.
- `POST /api/surveys/:id/translate` takes `engine: 'ai' | 'google'` (default `ai`, as before). Google uses the
  Cloud Translation Basic (v2) API with `format: html`; piping placeholders (`{{Q1}}`, `{n}`) are wrapped in
  `<span translate="no">` so they come back unchanged, and the answer is turned back into plain text. Results are
  stored as `machine` translations: a person still reviews every text before the language can be offered.
  Audit action `survey.translate.google`. Organizations with "block outside processors" on cannot use it.
  `GET /api/surveys/:id/translate/engines` tells the studio which engines are ready.
- **Languages tab = translation workspace**: languages on the left (any of the ~130 languages Google supports,
  or a typed tag), every text grouped question by question in the middle (source on the left, translation on
  the right), and the selected question rendered in the target language on the right, live. Automatic
  translation for one question, one language or all languages; it only fills missing or outdated texts, so
  hand-made translations are never overwritten. Unsaved edits are saved first.
- **Settings sub-sections**: Organization, Application view settings (`/settings/appearance`, every role),
  Integrations, Audit log. `/appearance` redirects there. The sidebar's "Themes & appearance" entry is gone;
  members without organization settings get a "Settings" entry that opens Application view settings.
- **The Preview tab is removed**. `?tab=preview` links and the spoken "preview" open Design, whose device preview
  (desktop, tablet, phone, device matrix) runs the whole survey.

## Consequences

- Google's glossary support needs the v3 API and a Cloud project id; the glossary is still checked by the
  translation QA warnings after a Google translation, not sent to Google.
- A developer only needs to enable the Cloud Translation API and create a key; nothing changes in `.env`.
