# 0102. SampCode Console, and its connection to the Master Samp Console

- Status: Accepted
- Date: 2027-01-02

## Context

SampCode is administered from the Super admin pages inside the studio ([ADR 0036](0036-super-admin.md)), by studio
members with one all-or-nothing right. The Master Samp Console administers all Samp applications and needs a signed API.
People should sign in once, at the Master Console.

## Decision

- **Same code, second door.** `/console` shows the Super admin pages in its own frame. Both call the same services, so
  they show and change the same data. The Super admin pages and their addresses stay as they are.
- **Own accounts.** `ConsoleAdmin` and `ConsoleSession` are apart from studio members. The cookie goes to
  `/api/console` only. A Console session opens no studio route and the reverse. Roles: Owner, Administrator, Support,
  Viewer, Custom. Only owners manage Console admins, sign-in rules and members of the operator organization, so that no
  role can raise its own rights. Two-step sign-in is optional, or required for everyone.
- **Super admins are connected, not moved.** A super admin sets up the first owner at `/console/setup`. Owners see
  every super admin and give Console access with one click.
- **Changing a client is shown first.** A plan change is refused while the client pays through Stripe, because Stripe
  sets that plan. The Super admin page and the automation action `change_plan` have no such check; that is as before.
- **Email.** The Console edits the shared `smtp` integration. Servers of single organizations (ADR 0074) are not
  touched. A new organization gets one invitation (`ClientInvitation`, one row per organization, made in the same
  transaction). Organizations from before never get one by themselves.
- **Master Console.** `/api/master/v1` follows the Master Console's contract (`apps/api/src/master/contract` is a copy
  of it) and is off until `MASTER_CONSOLE_KEYS` is set. Each request is signed for one scope and accepted once. A
  preview runs the real service in a transaction that is then undone. The result of a command is saved with the change,
  so a repeated command is made once.
- **One sign-in.** `POST /api/master/v1/launch` gives a code that works once within 60 seconds and opens the Console as
  the linked Console account, with its rights and nothing more.
- **Free trials.** `TrialOffer` keeps what a trial includes. Starting one uses the same service as registering an organization, in one
  transaction with the saved answer, so a repeated request starts nothing twice. What happens at the end stays with the automation
  rules. The ordinary sign-up does not use any of this.

## Consequences

- New collections only: `ConsoleAdmin`, `ConsoleSession`, `ConsoleSettings`, `ConsoleLaunch`, `ClientInvitation`,
  `MasterCommand`, `MasterRequest`, `TrialOffer`. Run `pnpm db:migrate` for their indexes.
- "Change settings" is a high right: password links travel through the mail server set there.
