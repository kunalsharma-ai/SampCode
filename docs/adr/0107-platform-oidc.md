# ADR 0107: One Sampledge account next to SampCode's own sign-in

Status: accepted, 2027-01-02

## Context

A person should have one account for all Samp applications, and be able to sign in at the Sampledge website as well as at each
application's own address. Existing SampCode accounts, passwords and super admins must stay as they are. SampCode had single
sign-on per organization only ([ADR 0020 and later](README.md)): one provider for the staff of one client, found by email domain.

## Decision

- One more OpenID Connect connection for the whole installation (`PlatformOidc`), beside `TenantSso`. Neither reads or changes the
  other. An organization that requires its own provider still does.
- The settings have one service, used by the SampCode Console and the Master Console. The client secret is sealed, never sent
  back, and kept only while the server and client stay the same.
- Authorization code flow with PKCE, state and nonce. They are kept in `OidcFlow` under the hash of a cookie, for ten minutes, and
  taken in one step, so an answer works once and only in the browser that started.
- A person is issuer and subject (`OidcIdentity`), never just an email. One account has one person, and the other way round.
- **An existing account is linked only after its owner proved it**: with its SampCode password, from My account while signed in, or
  with the one-time link of an invitation. SampCode never confirmed the email addresses of its accounts, so a stranger could have
  signed up with someone else's address and waited for them to arrive.
- Signing in never creates an account. People register on the Sampledge website; the Master Console then starts the trial here,
  with the person already linked. Someone without an account sees a page that says so.
- SampCode's own password keeps working after linking, unless the account was made for a Sampledge account and never had one.
- Super admins and administrators of the operating organization cannot sign in this way. Console accounts are separate anyway.
- Signing out also ends the session at the identity server, only for sessions that started there. Signing out elsewhere reaches
  SampCode through back-channel logout (`OidcSession`, `OidcLogoutToken`).
- The Master Console can suspend a person. That ends their sessions and stops both ways to sign in. It does not stop the API keys of
  their organization, which belong to the organization; suspend the organization for that.

## Consequences

- New collections only: `PlatformOidc`, `OidcIdentity`, `OidcPerson`, `OidcSession`, `OidcLogoutToken`, `OidcFlow`, `OidcSignIn`, and
  the field `User.identityBlockedAt`. Run `pnpm db:migrate` for their indexes.
- Nothing shows until someone sets it up. Without the identity server SampCode works as before.
