# 0074. Email (SMTP) settings and notification emails per organization

Date: 2026-12-30 · Status: Accepted

## Context

Kunal asked (2026-12-30) for "an email SMTP setup page for sending mail as notification for any survey or
any type of mail acknowledgment". SampCode already had one shared mail server for the whole installation
(super admin > Integrations: SMTP, Zoho by default, or SendGrid; ADR 0043/0044), used for invitations,
password resets and automation emails. There was no page for an organization to send from its own mailbox,
to see whether email works, or to choose which survey events send email. The only way to email on a survey
event was an automation rule, which has a fixed text and cannot reach respondents.

## Decision

- **Settings > Email (SMTP)** (`/settings/email`, organization admins, signed in; API keys get 403 like API
  key management). API: `GET/PUT /api/email-settings`, `DELETE /api/email-settings/server`,
  `POST /api/email-settings/test` (connect and sign in, nothing sent), `POST /api/email-settings/send-test`,
  `GET /api/email-settings/messages`, `POST /api/email-settings/messages/:id/resend`. Tests are throttled
  to 10 a minute. Every change and test is audited (never the password).
- **Mail server**: "SampCode's shared mail server" (default) or "Our own SMTP server": host, port (465, 587
  or 2525), security (SSL/TLS on 465, STARTTLS otherwise; STARTTLS is required, never plain), user name,
  password, From address (defaults to the user name; required when the user name is not an address). From
  name and reply-to apply to both modes. Stored in the new `EmailSettings` collection, one row per
  organization. Following ADR 0043 nothing is read from the environment.
- **Password**: sealed with SecretBox (AES-256-GCM, SECRETS_KEY), never returned by any API (only its last
  four characters), kept when the form is saved with the password left empty, deleted by "Forget our server".
- **Network safety**: the host must be a public DNS name (`smtpHostProblem`, no IPs or local names) and is
  resolved before connecting; any private or loopback address is refused, and the connection goes to the
  checked address with the certificate checked against the host name (`servername`). Tests use
  `SMTP_TEST_ENDPOINT` (refused in production).
- **Status**: Connected / Not tested yet / Not working / Incomplete / Off, from the last test and
  `serverChangedAt` (a test older than the last server change does not count).
- **Events** (`apps/api/src/notifications/email-events.ts`), each off until switched on, with recipients and
  an editable subject and text with `{{placeholders}}` (unknown ones are refused on save; the page shows a
  live preview with sample values):
  - thank-you to the respondent on a complete: address from the survey's first open question with the Email
    format, else the `email` link variable; at most one per response and 500 per organization per hour;
  - survey launched (first publish, or set back to Live), put on hold, closed;
  - quota full; completes target reached (once per survey); every N completes.
    Team events go to the survey team (admins and members who can open the project), all admins and/or up to
    10 other addresses, at most 50 recipients. Test responses never send email.
- **Delivery**: `WebhookService.emit` (the one place every platform event passes) hands the event to
  `EmailSettingsService.enqueue`, which writes one `EmailMessage` per recipient (a `dedupeKey` stops
  repeats). The job worker sends them (`deliverDue`, 4 attempts at 1, 5 and 30 minutes), so a slow mail
  server never slows a respondent. The rows are the delivery log on the page ("Send again" for failed
  ones) and are deleted after 30 days.
- **Automation rules'** "Email" action now uses the organization's mail server too (own server, From name,
  reply-to). `survey.published` webhooks gain `firstPublish`.

## Consequences

- An organization can send from its own domain without the platform operator, and sees in one place whether
  email works and what was sent.
- Invitations, reminders and password resets still use the shared server (they are sent by one platform
  sender); moving invitations to the organization's server is a possible next step.
- Emails are plain text. Respondent addresses and email texts are stored for 30 days in the delivery log.
