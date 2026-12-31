# 0079. Support Assistance: FAQ, chat with the support team and support tickets

Date: 2026-12-30 · Status: Accepted

(Numbers 0076 to 0078 are used by records of other changes made the same day.)

## Context

Kunal asked (2026-12-30) for a new left-menu section, Support Assistance, with:

1. an FAQ with a search bar giving setup guidance for every option of the app;
2. a chat to reach the SampCode support team directly;
3. when the FAQ does not help, a support ticket sent by email to support@sampledge.com with subject, full
   details, attachments, email, phone and priority, followed by a pop-up saying the team will connect within
   24 to 48 hours with a resolution.

Kunal's standing rule: every key lives in the database (Settings > Integrations, Settings > Email), never in
environment files (ADR 0043).

## Decision

- **Who.** Every team member (administrator, programmer, interviewer) can use Support Assistance. Viewers are
  outside people who only see the survey status dashboard (ADR 0080), so they have none. The routes
  are outside the super admin feature gate and the per-option permissions grid (ADR 0072), so nobody can be
  locked out of help. API keys are refused: support is for people signed in to the studio.
- **The support team** is the administrators of the organization that runs the installation
  (`Tenant.platformOperator`, the same people who manage Integrations) plus the super admin. They get a
  Support inbox tab with every organization's chats and tickets. No outside chat vendor is used.
- **FAQ** (`apps/studio/lib/supportFaq.ts`): about 40 hand-written questions in 12 areas, each with numbered
  steps and a link to the right page, plus every "i" help card of `lib/help.ts` as a screen guide (so a new
  help card is searchable without more work). Search runs in the browser: every word must match; matches in
  the question rank first. Super admin cards are shown to the super admin only.
- **Chat.** One conversation per member (`SupportConversation`, `SupportMessage`), plain text up to 2,000
  characters. Unread counters on both sides; the menu shows a badge (refreshed every minute) and the chat polls
  every 10 seconds while visible (inbox lists every 15 seconds). The support team gets one bell notification
  per conversation when it becomes unread; the member gets one when support replies. The team can mark a
  conversation resolved; a new member message reopens it.
- **Tickets** (`SupportTicket`, number `SC-<year>-<6 digits>`, status OPEN / IN_PROGRESS / RESOLVED / CLOSED,
  priority LOW / MEDIUM / HIGH / URGENT). The ticket is **saved first**, attachments in the file store (local
  disk or S3, `<tenant>/support/<id>`), then emailed to support@sampledge.com with every detail and the files,
  reply-to = the address the member typed. The mail server is the operator organization's Settings > Email
  server, else SampCode's shared server (Integrations: SMTP or SendGrid). Nothing comes from environment
  variables.
- **No mail server.** The ticket is still saved with `emailState = NOT_CONFIGURED`; the form warns before
  sending, the pop-up says the email was not sent, and the support team sees the ticket in the inbox and can
  press "Send email to support again" once email is set up. A send error is stored as `FAILED` with a short
  reason (never the password or the email text).
- **Input safety.** Text is plain (React escapes it; emails are text/plain), control characters and direction
  marks are removed, subjects are one line (no header injection), lengths are limited (subject 150, details
  5,000, message 2,000), email and phone are checked. Attachments: at most 5 files, 5 MB each, 15 MB in all;
  type from the file's bytes (PNG, JPEG, GIF, WebP, PDF, DOCX/XLSX/PPTX, UTF-8 TXT/CSV/LOG), never HTML, SVG,
  scripts, executables or other ZIPs; file names sanitized; downloads are `attachment` with `nosniff` and a
  sandbox CSP, for the ticket's author and the support team only.
- **Rate limits.** Chat 30 messages a minute per address; tickets 20 per 10 minutes per address and 10 an hour
  per member; resending 20 per 10 minutes.
- Audit: support.ticket_create, support.ticket_status, support.ticket_resend, support.chat_reply,
  support.chat_status.

## Consequences

- The support address is a constant (`SUPPORT_EMAIL` in `apps/api/src/support/support.service.ts`); changing it
  is a code change.
- Chat is polled, not pushed (no WebSockets); a reply can take up to 10 seconds to show.
- The mobile app has no Support Assistance screen yet.
- No acknowledgement email is sent to the member; the pop-up, My tickets and the bell cover it.
