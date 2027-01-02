# SampCode Console and Master Samp Console

Why it is built this way: [ADR 0102](../adr/0102-sampcode-console.md).

## Open the SampCode Console for the first time

1. Sign in to the studio as a super admin, open **Super admin** and press **Set up the SampCode Console**.
2. Confirm your name and email, then choose a password for the Console.
3. Under **Console admins**, give the other super admins access.

Without a super admin, or when no owner can get in any more, run this on the server. It prints a one-time link:

```sh
node apps/api/dist/cli/set-console-owner.js <email> "<name>"
```

## Connect the Master Samp Console

Deploy the Master Console first. Then:

1. In the Master Console, register an application with key `sampcode`, API address `https://<studio address>/api`, Console Admin
   address `https://<studio address>/console`, and the environment that matches `NODE_ENV`.
2. Copy the line it shows (`k_...=...`) into `MASTER_CONSOLE_KEYS` in `environment/api.env` and restart the API. This is a
   public key, not a secret. While a key is being replaced, put both lines in, separated by a comma.
3. Press **Test the connection**, approve the scopes and switch it on.
4. Under **Console admins**, link each Master admin to a SampCode Console account. **Open SampCode console** then opens
   it already signed in.

To cut the connection, empty `MASTER_CONSOLE_KEYS` and restart the API. Every address under `/api/master/v1` then answers 404.

In the SampCode Console, **System health** shows whether the connection is on. Everything done from the Master Console is in the
audit log as "Master Console: (name)".

## Free trials from the Sampledge website

The Master Console decides who gets a trial and what it includes; SampCode creates the client. Nothing happens until trials are
switched on there.

- **What it includes**: the number of days, the plan, and features added to or left out of that plan. Limits come with the plan.
  Before anyone saves this, it is 14 days on the first plan of the list. A change reaches later trials only; change a running trial
  on that client's page.
- **Starting one** creates the organization with status Trial and an end date, and sends the ordinary invitation, in which the person
  chooses a password. So SampCode's email must be set up and the invitation switched on. Without them no trial can start.
- An email address that already has a SampCode account gets no second one.
- **When a trial ends**, SampCode does nothing by itself: the client can go on until someone changes that. Switch on the
  ready-made rule "Move to Free when a trial ends" under **Automation** in the SampCode Console, or add one that suspends them.
- Do not use the ready-made rule "New organizations start a 14-day trial" together with this: it would add 14 days to these trials.
## Sign-in through your own OpenID Connect server

Why it is built this way: [ADR 0103](../adr/0103-platform-oidc.md). Set it up in the SampCode Console under **Client sign-in**, or in
the Master Console on SampCode's page. Both show the same settings.

1. On the OpenID Connect server, add a confidential client for SampCode with the return address
   `https://<studio address>/api/auth/oidc/callback`. The ID token must carry `email` and `email_verified`.
2. Enter the server address, client ID and secret, and the buttons. The provider name of a button goes to the server as
   `kc_idp_hint`, so that it opens that provider directly.
3. Choose what happens with someone who has no account. Creating accounts needs `ALLOW_SIGNUP=true`, as the ordinary sign-up does.
4. Save, then check the connection.

## What stays in the SampCode Console

Keys of integrations, generated passwords, and a member's own feature switches. No key or password passes through the
Master Console, except the mail password and the OIDC client secret, which SampCode stores encrypted and never sends back.
