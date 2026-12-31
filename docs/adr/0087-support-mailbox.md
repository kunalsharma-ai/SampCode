# 0087. Support mailbox: support@sampledge.com sends and receives support email

Date: 2026-12-31 · Status: Accepted

(Numbers 0082 to 0086 are used by records of other changes made the same days.)

## Context

Support Assistance (ADR 0079) emailed each ticket to support@sampledge.com through the platform operator's
Settings > Email server or SampCode's shared server. Members got no email at all: no confirmation, no status
update, and the From address was whatever that server used.

Kunal asked (2026-12-31) for a built-in mail setup so that notifications reach members from
support@sampledge.com, and so that this address receives every support ticket. Every secret is entered in the
app and stored in the database (ADR 0043).

## Decision

- **Support mailbox integration** (`support_mailbox` in `apps/api/src/platform/integrations.ts`), under
  Settings > Integrations > Email and SMS, managed by the operator organization's administrators and the super
  admin like every platform integration. Fields: SMTP server (default `smtppro.zoho.in`), port 465/587,
  encryption ssl/starttls, mailbox (default `support@sampledge.com`), password (sealed with SecretBox, never
  returned), From name (default "SampCode Support"). "Test connection" signs in without sending. The
  `set-integration` CLI works for it too. The address constant is `SUPPORT_MAILBOX`.
- **Tickets** are emailed to support@sampledge.com through the support mailbox when it is on (reply-to = the
  member's contact email, as before). When it is off, the old path is kept: operator Email server, else the
  shared server.
- **Emails to members**, all plain text, from the support mailbox:
  1. _Ticket received_, sent with the ticket email: ticket number, subject, priority, status and the 24 to 48
     hour promise, to the contact email given on the ticket.
  2. _Status update_ whenever the support team changes a ticket's status, with an optional message from the
     team (Support inbox > ticket > "Message to the member"). `notify: false` in the API changes it quietly.
  3. _Chat reply_: the first support reply after the member last read the chat (the same rule as the bell),
     to the member's account email.
     When the mailbox is off these go through the fallback server with reply-to support@sampledge.com, so
     replies still reach support.
- The outcome of the last member email is kept on the ticket (`memberEmailKind`, `memberEmailState`,
  `memberEmailError`, `memberEmailedAt`) and shown in My tickets and the Support inbox. "Send again" in the
  inbox also re-sends a confirmation that never arrived.
- Settings > Email (SMTP) > All mail accounts lists the support mailbox for every organization; its server and
  password hint are shown only to Integrations managers.

## Consequences

- Kunal must enter the support@sampledge.com mailbox password (a Zoho app password when two-factor sign-in is
  on) in Settings > Integrations > Support mailbox and switch it on. Until then support emails use the
  fallback server and do not come from support@sampledge.com.
- Ticket creation waits for both emails (sent in parallel, 30 s limit each). Failures never lose a ticket.
- Emails are sent once with no retry queue; the inbox shows failures and offers "send again" for the
  confirmation. Status and chat emails that fail are only logged and shown on the ticket.
