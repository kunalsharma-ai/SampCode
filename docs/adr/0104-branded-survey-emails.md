# ADR 0104: Branded survey lifecycle emails per panel

- Status: accepted
- Date: 2027-01-02
- Builds on: ADR 0074 (Settings > Email), ADR 0102 (panel brand engine), blueprint phase 3 (email waves)

## Context

Kunal asked for email templates for the whole survey process (invitation, reminders, completion, reward,
cancellation, new date, expiry, custom), branded per panel (Turn2Opinion, MyFrequentRewards, MyHealthOpinions)
and never mixed, with safe HTML, variables with fallbacks, an editor with desktop/mobile preview and a test
email, built on Settings > Email. Until now, invitations and notification emails were plain text only.

## Decision

- **Templates** (`@zapx/survey-schema` `survey-emails.ts`): 10 kinds x 4 brands (3 panels + "no panel", which
  uses the organization's From name and reply-to). Each template is plain text: subject, preview text, heading,
  message (blank line = paragraph) and button text, with `{{variables}}`: first_name, survey_title, minutes,
  reward, deadline, new_date, panel_name, support_email. Built-in wording only states true things; the reward
  wording appears only in the reward email.
- **Safe rendering**: one renderer for the studio preview and the API. Templates never contain HTML; every text
  and value is escaped; links are only http(s)/mailto; colours must be #rrggbb. Table-based 600 px layout with
  inline styles, phone media query, hidden preview text, bulletproof button plus a copyable link, footer with
  the panel's support email, website and unsubscribe. A paragraph whose optional variable has no value is
  dropped; first name falls back to the audience greeting, title to "our survey". A plain text part is always sent.
- **Storage**: `EmailSettings.surveyEmails` (only the templates an org changed). API `/api/survey-emails`
  (GET, PUT/DELETE `/:brand/:kind`, POST `/test`), admins only, no API keys, unknown variables and a missing
  button on link emails are refused.
- **Sending**: `OutgoingEmail.html` (SMTP and SendGrid send text + HTML).
  - Waves get `design` (`plain` default = unchanged, `branded`) and `emailValues` (reward, deadline). Branded
    waves send the invitation template, then reminder 1 / reminder 2 / final reminder (the last reminder of a
    wave is always the final one). Surveys with a panel default to branded in the Distribution tab.
  - Surveys with a panel send the branded completion template as their thank-you email (when the thank-you
    event is on); surveys without a panel keep the event's own text.
  - `POST /api/surveys/:id/distributions/:waveId/notice` (survey editors): cancelled / new date / closed go to
    people of the wave who have not finished; custom to everyone emailed; reward ONLY to completes with review
    state ACCEPTED, once per response. Queued as notification emails (org mail server, retries, delivery log);
    `EmailMessage.html` holds the HTML.
- Studio: Settings > Email > Survey emails editor (brand tabs, email list, fields, variable chips, live problems,
  audience colours, desktop/phone preview in a sandboxed iframe, save, back to built-in, send test);
  Distribution > wave "Email design" and "Email this wave".

## Consequences

Panel repos send their own "new survey" emails through MADP; these templates are for SampCode's own waves.
Logos load from `RUNTIME_BASE_URL/survey-brands/*.png`, so the runtime must be reachable from mail apps.
