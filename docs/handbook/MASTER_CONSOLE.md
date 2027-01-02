# SampCode Console and Master Samp Console

Why it is built this way: [ADR 0106](../adr/0106-sampcode-console.md).

## Open the SampCode Console for the first time

1. Sign in to the studio as a super admin, open **Super admin** and press **Set up the SampCode Console**.
2. Confirm your name and email, then choose a password for the Console.
3. Under **Console admins**, give the other super admins access.

Without a super admin, or when no owner can get in any more, run this on the server. It prints a one-time link:

```sh
node apps/api/dist/cli/set-console-owner.js <email> "<name>"
```

## On a fresh server: choose who runs SampCode

One organization, yours, runs the installation: its administrators manage the integrations and answer the support of all clients. While
`MASTER_CONSOLE_KEYS` is set, SampCode never chooses it by itself, because the first organization could be a visitor's free trial.

1. Create your own organization: sign up at SampCode's address (with `ALLOW_SIGNUP=true`), or register it in the SampCode Console.
2. Run this on the server with your email. It marks your organization and makes you the super admin:

```sh
node apps/api/dist/cli/set-super-admin.js <your email>
```

Do this before free trials are switched on. A server that already has such an organization needs nothing. To choose another one later,
run `node apps/api/dist/cli/set-operator.js <member email>`.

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
- **When a trial ends**, the client moves to the Free plan within about a minute, without an end date. Features that came only with
  the trial go. Nothing is deleted: members, surveys and answers stay, and surveys that are live stay live. What is over a limit of
  Free only stops new things, such as adding a member; once Free's completes of the month are used, respondents see surveys as
  closed until the next month.
- A client who pays through Stripe by then keeps the plan they pay for.
- This is the rule "Move to Free when a trial ends" under **Automation** in the SampCode Console. It is there and on from the start.
  You can change it or switch it off, but not delete it. SampCode does not add it where a rule for ended trials exists already. It
  needs the setting `PLATFORM_AUTOMATION=on`, which is the default.
- Do not use the ready-made rule "New organizations start a 14-day trial" together with this: it would add 14 days to these trials.

## Plans, features and prices

The Master Console changes SampCode's own plans; the Super admin page changes the same ones. Nothing has to be switched on for it.

- A change of features or limits counts at once for every client on the plan. A new price counts for clients who subscribe later.
- A new plan starts hidden. Switch on "public" to show it. A plan that is hidden or not active cannot be chosen by clients; whoever has
  it keeps it.
- **With Stripe on**, a new price is made in Stripe first. If Stripe refuses, nothing is saved and the reason is shown. A restricted
  Stripe key needs permission to write prices and products.
- When you switch Stripe on, save the price of each plan once. Until then it shows "Contact sales".
- The feature "Settings" includes the page Plan & billing. Without it a client cannot change plan themselves.

## One Sampledge account

Why it is built this way: [ADR 0107](../adr/0107-platform-oidc.md). The identity server and the clients in it are set up from the Master
Console, which can connect SampCode by itself. The same settings are in the SampCode Console under **Client sign-in**.

1. The identity server needs SampCode's addresses: return address `https://<studio address>/api/auth/oidc/callback`, sign-in from the
   website `https://<studio address>/api/auth/oidc/start`, back-channel logout
   `https://<studio address>/api/auth/oidc/backchannel-logout`, and after signing out `https://<studio address>/login`. They follow from
   `STUDIO_URL`, which must be the address people really use.
2. Switch sign-in on and check the connection. The sign-in page then shows the button beside SampCode's own sign-in.
3. Once the Sampledge website is live, set `SAMPLEDGE_WEBSITE_URL` in `environment/api.env`. "Create an account" then leads there.

People with a SampCode account link it once: with their SampCode password when they first arrive, or under **My account**. Their password
keeps working. Nobody gets an account by signing in; registration is on the Sampledge website.

Super admins and the operating organization always use SampCode's own sign-in.

## Switches for the whole application

The Master Console can close SampCode, or a part of it, for everybody. Nothing is off until somebody uses a switch, and a change
works within seconds. Why it is built this way: [ADR 0109](../adr/0109-switches-for-the-whole-application.md).

| Switch                              | What happens                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Application off                     | Nobody can use SampCode: everybody is signed out, and the website, surveys and API keys answer with the message. Emails, webhooks and jobs wait |
| Maintenance on                      | Members see the message and cannot work or sign in. The website and surveys for respondents stay open, and jobs go on                           |
| Login off                           | Nobody new can sign in. Who is signed in goes on                                                                                                |
| Sign-up off                         | Nobody can create an organization on the sign-in page. Before the first use, `ALLOW_SIGNUP` decides                                             |
| Client access off, Admin access off | Members of clients, or only their administrators, are signed out and refused. Your own organization is not affected                             |
| Notifications off                   | No emails about surveys, automation and support tickets. Invitations, password links and the bell go on                                         |
| A feature off                       | Closed for every client at once. Plans and clients are not changed, so it comes back as it was                                                  |

The SampCode Console and the Master Console work in every state. If the Master Console cannot be reached, use the server:

```sh
node apps/api/dist/cli/set-switch.js                  # shows every switch
node apps/api/dist/cli/set-switch.js application on
```

## What stays in the SampCode Console

Keys of integrations, generated passwords, and a member's own feature switches. No key or password passes through the
Master Console, except the mail password and the OIDC client secret, which SampCode stores encrypted and never sends back.
