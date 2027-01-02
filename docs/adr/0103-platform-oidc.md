# ADR 0103: Sign-in through the company's own OpenID Connect server

Status: accepted, 2027-01-02

## Context

Clients should be able to sign in to every application, and create their account, through one company-wide OpenID Connect server,
set up from the Master Samp Console. SampCode had single sign-on per organization only ([ADR 0020 and later](README.md)): one
provider for the staff of one client, found by email domain.

## Decision

- One more connection for the whole installation (`PlatformOidc`), beside `TenantSso`. Neither reads or changes the other. An
  organization that requires its own provider still does.
- The settings have one service, used by the SampCode Console and the Master Console. The client secret is sealed, never sent
  back, and kept only while the server and client stay the same.
- Authorization code flow with PKCE, state and nonce. They are kept in `OidcFlow` under the hash of a cookie, for ten minutes, and
  taken in one step, so an answer works once and only in the browser that started.
- A person is issuer and subject (`OidcIdentity`), never just an email.
- **An existing account is linked only after its password was given once.** SampCode never confirmed the email addresses of its
  accounts, so a stranger could have signed up with someone else's address and waited for them to arrive.
- A new organization is created by the same service as the ordinary sign-up (`AccountService.signUp`), after the person entered its
  name, and only while `ALLOW_SIGNUP` is on.
- Super admins and administrators of the operating organization cannot sign in this way. Console accounts are separate anyway.

## Consequences

- New collections only: `PlatformOidc`, `OidcIdentity`, `OidcFlow`, `OidcSignIn`. Run `pnpm db:migrate` for their indexes.
- Nothing shows until someone sets it up.
- An account made this way has no password its owner knows. "Forgot password" sets one, which needs email to be set up.
- There is no approval step for new organizations, so the Master Console offers only "off" and "create".
