# 0093 Survey link previews (Open Graph cards)

Date: 2026-12-31. Status: accepted (Kunal: "Add link previews").

## Context

Survey links are shared in WhatsApp, email, Teams, Slack and panel apps. Those apps read Open Graph tags to draw a
card, but their link readers do not run JavaScript, and the respondent runtime is a static single-page app whose
`index.html` has only a generic title.

## Decision

- `GET /api/public/s/:surveyId/preview` (public, throttled) returns a tiny HTML page with Open Graph and Twitter
  tags: the welcome page heading (or the survey title), the welcome text as plain text (200 characters at most)
  and the welcome picture (`/api/public/media/:id`, absolute via `RUNTIME_BASE_URL`). It accepts the survey ID or
  its custom link ending, like the start endpoint. Drafts, unknown links and odd ids get a generic card. The
  internal survey name, client and status are never shown. A person who lands there is sent on to the survey.
- The runtime's nginx (`infra/nginx/runtime.conf`) sends known link readers (by user agent: WhatsApp, Facebook,
  X, LinkedIn, Slack, Telegram, Discord, Microsoft preview, Skype, Apple, Google, Bing, Pinterest, Reddit,
  Embedly, Iframely) on `/s/<id>` to that page. Everyone else gets the survey app as before. No change to
  the start, redirect or quota logic.
- The Build tab's welcome picture hint says the picture also becomes the link card.

## Consequences

Link readers that are not in the list get the generic page title. SUPPLY360 / MADP showing a survey card inside
their own app is separate: it needs their API to accept a title, text and picture with the SampAudience request.
