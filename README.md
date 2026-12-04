<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/brand/sampcode-logo-dark.png" />
  <img src="docs/brand/sampcode-logo-light.png" alt="SampCode: Write. Run. Ship. By Sampledge" width="360" />
</picture>

# SampCode by Sampledge

AI-native survey programming, QA, hosting and fieldwork platform. **Write. Run. Ship.**

SampCode was called ZAPX until November 2026. The product name, logo and icons changed; internal
identifiers (package names such as `@zapx/*`, the database name, environment variables such as
`ZAPX_API_URL`, the `X-Zapx-*` and `X-ZAPX-Client` headers, API key prefixes and the mobile bundle id
`com.sampledge.zapx`) keep the old name on purpose so nothing breaks for existing installations and
partners. Brand assets and usage: [docs/brand/](docs/brand/README.md).

**Milestone 1 (Foundation)** is a working vertical slice that proves the core architecture end to
end: a programmer builds a survey, passes an automatic logic check, publishes it, and respondents take
it through vendor links with redirects, quotas and data export.

**Milestone 2 (AI programming and QA)** adds the AI Survey Architect, questionnaire file import,
reviewable change sets, and the QA Laboratory.

**Milestone 3 (experience, languages, devices)** adds the Experience Studio (themes), the Global
Language Studio (translations with AI assistance and human review) and device rules.

**Milestone 4 (foundation hardening)** adds the separable Redirect & Vendor Integration module
(eight outcomes, vendor/country/project/organization rules, signed callbacks with retries, redirect
and delivery logs, an authenticated vendor API), a PROJEXA adapter built on PROJEXA's documented
contract (not yet tested against a live PROJEXA), the AI gateway (per-task models, permissions,
limits, cost tracking, redaction), soft delete, Docker images and a full `docker compose` stack,
and the governance set: ESLint, Prettier, ADRs, CodeQL, Dependabot and a dependency audit in CI.

**Milestone 5 (data quality and face-to-face interviewing)** adds quality scoring of every complete
with reasons, a review queue where people accept or reject flagged completes (releasing quotas and
telling vendors), optional in-survey quality rejects, a fieldwork dashboard, team management with an
interviewer role, and the offline CAPI interviewer app with server-checked sync.

**Milestone 6 (enterprise access and API)** adds project-level access (members who only see assigned
projects), role changes that apply at once, organization API keys, signed outbound webhooks, an audit
log viewer with CSV export, and tenant isolation on respondent data for the studio's reads
(PostgreSQL row-level security at the time; since the move to MongoDB, `forTenant`).

**Milestone 7 (background jobs and files)** moves long work off the browser request: background
exports with expiring download links, QA runs of up to 10,000 synthetic respondents, and AI drafts
as jobs with progress. Jobs are queued in the database and can run in a separate worker process
(`docker compose` runs one); old files, jobs and webhook deliveries are cleaned up automatically.

**Milestone 8 (identity and plans)** adds single sign-on with OpenID Connect (Entra ID, Okta, Google
Workspace and others), SCIM 2.0 user provisioning, disabling members, and plans that limit team
members, interviewers, live surveys and monthly completes, with a usage page.

**Milestone 9 (phone interviewing)** adds CATI: upload a call list, and assigned interviewers work a
shared queue from Calls (callbacks first, retries for no answer and busy, maximum attempts), run
the interview in the same runtime, and record each call's outcome. Phone numbers are encrypted.

**Milestone 10 (analysis)** adds an Analysis tab: frequencies and crosstabs on live data with
significance letters (column proportions and means at 90/95/99%), filters by status, mode, date and
quality review, and saved reports that anyone on the team can rerun or download as Excel.

**Milestone 11 (rich media and question types)** adds rating scales and NPS, ranking, constant sum
and sliders; images, video and audio on questions and pictures as answers (uploaded, served by
SampCode, cached offline in the interviewer app); play-to-the-end for ads; and read aloud.

**Milestone 12 (fraud detection and face-to-face capture)** adds fraud signals to the quality score
(automated browsers, a honeypot field, pages answered without input, pasted answers, the same device
as another complete, the wrong country, and an organization-wide block list), photo questions, and
for CAPI the interview location, consented recordings and a check for overlapping interviews. All
evidence appears in the review queue; photos and recordings are private and audited.

**Milestone 13 (production readiness)** adds file storage in S3 (encrypted with KMS), SAML 2.0
single sign-on next to OpenID Connect, optional billing with Stripe (Checkout, the customer portal,
and signed webhooks that keep the plan in step), the AWS deployment as Terraform with a release
script, trusted viewer address and country behind CloudFront, and a PROJEXA connection check that
has passed end to end against PROJEXA's own code.

**Milestone 14 (edge protection, scaling, backups)** adds AWS WAF in front of the studio, the
respondent runtime and the CAPI app (count mode first, a per-address rate rule always on),
autoscaling of the API and studio, AWS Backup for the database and files, and the go-live checklist
in [docs/operations/go-live.md](docs/operations/go-live.md). (The AWS Terraform from milestones 13 and
14 was removed on 2026-11-09: SampCode now deploys with Docker Compose, see below and ADR 0042.)

**Milestone 15 (weighting)** adds rim weighting (raking) to analysis, with the unweighted base and
the effective base shown next to every weighted table.

**Milestone 16 (VPN and data-centre check)** adds an optional network reputation lookup (IPinfo,
Settings → Integrations → IPinfo) that flags anonymous and data-centre networks in the quality score.

**Milestone 17 (transcripts)** adds on-request transcription of interview recordings (Deepgram,
Settings → Integrations → Deepgram) as a background job; transcripts appear in the review queue.

**Milestone 18 (calling rules)** adds calling hours in each case's time zone and an
organization-wide do-not-call list to CATI.

**Milestone 19 (phone dialer)** adds click-to-call through Twilio (Settings → Integrations → Twilio): the
interviewer's phone rings first, the respondent's number stays hidden, and calls can be recorded.

**Milestone 20 (security hardening)** adds one network guard for every outbound call a customer
configures, account lockout, server-side sign-out and "sign out everywhere", a common-password
check, security headers on every response, and a production settings check that refuses unsafe
configurations.

Every provider in milestones 16 to 19 (and Stripe, S3 and SSO from milestone 13) is off until its
keys are added, and has been tested against local stand-ins only, not the real service.

**Since milestone 20 (all merged into `main`).** The Quantum Design System (#27), the Neon AI
dashboard and sidebar shell (#29), and the blueprint phases: loops, blocks, variables and the question
bank (#30); multilingual tools, URL variables, least-fill and test cases (#31); fieldwork evidence,
supervision, appeals and email distribution (#32); MaxDiff, conjoint, recodes and the AI research
assistant (#33); automation, data residency and retention, cleaning, dashboards and SMS (#34); webcam
eye tracking, experimental (#37). Then the maintainer handbook (#35, #42), security fixes S1–S3 (#36)
and S4–S9 (#45), integrations set up in the CRM (#28 as #38), the neon design on every page (#39), the
super admin console (#41), the Android and iOS app (#40), Node 26 LTS (#44) and neon confirm dialogs
(#46). The handbook's [changelog](docs/handbook/CHANGELOG.md) lists them all.

## What works today

| Area                     | What you can do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                 | Sign up an organization, sign in, add team members as admin, programmer or viewer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Projects                 | Create projects; each holds surveys and sample vendors                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Survey Studio            | Build surveys in a structured editor or as JSON; live logic check; in-browser preview on desktop or mobile width                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Question types           | Single choice, multiple choice (exclusive and anchored options), open text, numeric, single-choice grid, information screens                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Logic                    | Page and question conditions (including same-page "Other, specify"), custom validations, piping `{{Q1}}`, option and row randomization with anchors, terminations, quotas                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Logic check              | Undefined variables, forward references, impossible conditions, unreachable pages, unknown answer codes, duplicate ids and codes, bad ranges, broken piping                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Publishing               | Immutable published versions; every response records the exact version answered                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Vendors and redirects    | Static, dynamic and hybrid redirects per vendor; status words; placeholders; Sampledge platform preset; redirect preview (QA)                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Link security            | Optional HMAC-signed entry links with expiry; duplicate UID protection; signed redirects; dynamic return URLs limited to allowed hosts                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Fieldwork control        | Live, paused and closed status; test links that never count toward quotas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Quotas                   | Atomic counting at completion, so quotas cannot overfill under concurrent traffic                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Data                     | CSV and Excel export (codes, one column per option or grid row, codebook sheet, spreadsheet formula-injection protection)                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Audit                    | Append-only audit trail of logins, edits, publishes, vendor changes, links, exports, QA runs and change-set decisions                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| AI Survey Architect      | Build or edit a survey from a typed or dictated instruction plus an optional brief or questionnaire (Word, PDF, text). The AI's answer is validated by the same schema and logic check as a manual edit, with one automatic repair round, and lists the assumptions a programmer should confirm. Needs the Claude integration                                                                                                                                                                                                                                                                   |
| File import              | The SampCode Excel/CSV template is imported deterministically with a confidence score and issues per row (download it from the studio). Word, PDF and text questionnaires are read by the AI. Files are checked by content, not just extension, and limited in size                                                                                                                                                                                                                                                                                                                             |
| Change sets              | AI output, imports and pasted definitions become proposals with a structured diff, data-impact warning, logic check and a 200-respondent QA preview. A programmer applies or rejects them; applying fails if the draft changed since the proposal was made                                                                                                                                                                                                                                                                                                                                      |
| QA Laboratory            | Simulate up to 2,000 synthetic respondents per run on the draft or live version: outcome mix, coverage of pages, questions, options, branches and outcomes, and defects (never shown, constant conditions, impossible completes, stuck pages) with an example respondent. Runs are deterministic per seed, saved, and never touch responses or quotas                                                                                                                                                                                                                                           |
| Experience Studio        | Theme presets, brand colours, logo, font, corner radius, spacing, progress style, button labels and motion (always off for respondents who ask for reduced motion), with contrast warnings and a live preview at desktop, tablet and phone width. Presentation only: it cannot change questions, codes or logic                                                                                                                                                                                                                                                                                 |
| Languages                | Add any number of languages; translate by hand or with AI (marked "AI, to review"); every text shows missing, outdated, AI or reviewed status, and broken `{{piping}}` is flagged. A language is offered to respondents only when enabled, and publishing is blocked until every enabled language is complete and reviewed. Validation messages, buttons and end messages are translated too                                                                                                                                                                                                    |
| Respondent language      | Chosen from the link (`&lang=fr`), else the browser's language, else the source; respondents can switch mid-survey without losing answers. Answer codes are identical in every language                                                                                                                                                                                                                                                                                                                                                                                                         |
| Devices                  | Each interview records desktop, tablet or phone. Surveys can exclude device types (screened out before a response is created, redirected as terminate). Grids show as cards or a scrolling table on narrow screens. Language and device are in the exports                                                                                                                                                                                                                                                                                                                                      |
| Outcomes                 | Eight outcomes shared with PROJEXA: complete, terminate, quota full, quality fail, security reject, duplicate, partial (abandoned, after 24 h by default) and technical error                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Redirect rules           | Per vendor, per vendor and country, per project, per project and country, and per organization; the most specific wins. Redirect QA by country shows which rule applies                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Callbacks                | Signed server-to-server callbacks per vendor and outcome, queued in an outbox: retried with backoff, dead-lettered, retried by hand from the studio, never sent twice and never for test respondents                                                                                                                                                                                                                                                                                                                                                                                            |
| Logs                     | Redirect log (every outcome redirect and the rule that produced it) and callback delivery log per vendor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Vendor API               | `GET /api/v1/vendor/outcomes` for reconciliation, authenticated with HMAC signatures ([contract](docs/api/openapi.yaml))                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| PROJEXA                  | PROJEXA vendors: respondents return to PROJEXA's `/r/{status}?token=` and outcomes are confirmed with PROJEXA's signed S2S call. `scripts/projexa-check.mjs` runs one respondent through both systems; it passed against PROJEXA's code run locally (2026-11-02). **Not yet run against a deployed PROJEXA**, which does not exist yet                                                                                                                                                                                                                                                          |
| AI governance            | Organization AI settings: on/off per task, requests per minute and day, monthly budget, PII redaction; usage and estimated cost per task and model; circuit breaker; every call audited                                                                                                                                                                                                                                                                                                                                                                                                         |
| Data quality             | Every complete gets a 0–100 score with reasons: hard and relative speeding, straightlining, gibberish or very short open answers, open answers copied from another respondent, several completes from one network (keyed hash, the address is never stored), and survey-specific checks in the logic language (e.g. attention checks). Settings are part of the survey and published with it                                                                                                                                                                                                    |
| Review queue             | Completes below the review threshold wait for a person, with the reasons and the open answers. Accept, or reject: the complete becomes quality fail, its quota place is released, the vendor is told, and the decision is audited. Optional automatic quality fail inside the survey below a second threshold                                                                                                                                                                                                                                                                                   |
| Fieldwork dashboard      | Starts, completes, incidence, median length of interview, average quality and pending reviews, per vendor and per interviewer, and where unfinished interviews stopped. Length of interview, mode, interviewer, score, flags and review state are in the exports                                                                                                                                                                                                                                                                                                                                |
| Team                     | Administrators add team members as admin, programmer, viewer or interviewer (Settings → Team). Interviewers can only use the CAPI app                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| CAPI (face to face)      | Assign interviewers to a survey. The interviewer app (installable, works offline) downloads the live version, runs interviews with the same engine, saves after every page, lets an interview be resumed or ended early, and syncs when online. The server re-checks every interview against its version, counts quotas (interviews arriving after a quota filled are kept as quota full), scores quality and never stores an upload twice                                                                                                                                                      |
| Project access           | Programmers and viewers can be limited to assigned projects (Settings → Team, then Project access on each project). Everything outside their projects is hidden, including data and exports. Role and access changes apply immediately                                                                                                                                                                                                                                                                                                                                                          |
| API keys                 | Create keys for scripts and integrations (shown once, stored hashed, optional expiry, revoke at once). A key acts as its creator with at most programmer rights and sees the same projects; its changes are audited as "via API key" ([guide](docs/modules/access-and-api-keys.md))                                                                                                                                                                                                                                                                                                             |
| Webhooks                 | Signed JSON events to your endpoint: response finished, review decided, survey published, survey status changed. Retries with backoff, delivery log, test event, redeliver, secret rotation. No answers in payloads ([guide](docs/modules/webhooks.md))                                                                                                                                                                                                                                                                                                                                         |
| Audit log viewer         | Settings → Audit log: filter the organization's audit trail by action, entity, member and time; page through it and download CSV                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Background jobs          | Background CSV/Excel exports with progress and a download link kept for 72 hours (direct downloads up to 10,000 rows), QA runs up to 10,000 respondents, and AI drafts that keep running if you leave the page. Runs in the API or a separate worker ([guide](docs/modules/jobs-and-files.md))                                                                                                                                                                                                                                                                                                  |
| Single sign-on           | Settings → Single sign-on: connect an OpenID Connect or SAML 2.0 provider, choose email domains, optionally create new people as viewers/programmers/interviewers on first sign-in, and require SSO (admins keep a password). Tested against test providers, not yet a real one ([guide](docs/modules/sso-scim-plans.md))                                                                                                                                                                                                                                                                       |
| SCIM provisioning        | Your identity provider creates, updates and deactivates members through SCIM 2.0 (users; roles from `roles`). Token shown once, rotate or revoke any time                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Plans and usage          | Settings → Plan: team members, interviewers, live surveys and this month's completes against the plan. Limits are enforced; operators change plans with a command                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Billing (optional)       | With Settings → Integrations → Stripe: admins buy a plan with Stripe Checkout and manage it in the Stripe portal; signed webhooks set the plan (failed payments keep it while Stripe retries, cancellation falls back to free). Tested against a fake Stripe, **not yet with a Stripe account** ([guide](docs/modules/billing.md))                                                                                                                                                                                                                                                              |
| Deployment               | `docker-compose.prod.yml` on one Linux server as the `samp-intel-ai` project: images from `registry.sampledge.com/samp-intel-ai/`, no published port, the `samp-intel-ai` nginx gateway on the external `publicweb` network behind the server's HTTPS proxy, a network per service, settings in `environment/<service>.env`, MongoDB as a replica set with passwords, the API, worker and apps, and a daily `mongodump` backup service. Booted in CI, **not yet run on a real server** ([guide](docs/operations/go-live.md#deploying-with-docker-compose), ADR 0042, ADR 0045)                  |
| File storage             | Local disk or S3 (Settings → Integrations → Amazon S3, SSE-KMS) for exports, media, photos and recordings ([guide](docs/modules/jobs-and-files.md))                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Phone interviews (CATI)  | Upload a call list (CSV); interviewers take the next case from Calls, dial the shown number, run the interview in the runtime and record the outcome. Callbacks, retries, max attempts, reopen, erase numbers; calling hours in each respondent's time zone; an organization-wide do-not-call list (hashed numbers); an optional phone dialer through Twilio (Settings → Integrations → Twilio) that hides numbers from interviewers and can record calls into the interview, tested against a stand-in only ([guide](docs/modules/cati.md))                                                    |
| Analysis and reports     | Analysis tab: frequencies (counts, shares, numeric statistics, open-answer samples) and crosstabs with significance letters; filters; saved reports rerun on the latest data, Excel download. Rim weighting (raking) to target shares, with efficiency and effective base; tests use the effective base ([guide](docs/modules/analytics.md))                                                                                                                                                                                                                                                    |
| Rich media and new types | Rating scale / NPS, ranking (tap to rank), constant sum and sliders; images, video and audio on questions and pictures as answers; play to the end; read aloud with the device voices ([guide](docs/modules/rich-media.md))                                                                                                                                                                                                                                                                                                                                                                     |
| Fraud and capture        | Fraud signals in the quality score; block a rejected complete's device and network for the organization; photo questions (shrunk, metadata removed, private); CAPI location at start and end, recording after the respondent agrees, overlapping-interview check; optional VPN, proxy, Tor and data-centre check through IPinfo (Settings → Integrations → IPinfo), and transcripts of recordings through Deepgram (Settings → Integrations → Deepgram), both tested against stand-ins only; evidence in the review queue ([guide](docs/modules/data-quality.md), [CAPI](docs/modules/capi.md)) |
| Tenant isolation         | The studio's reads of responses, exports, review queue and fieldwork go through a client that adds the organization to every filter and refuses writes for another one, behind the per-query tenant filters ([details](docs/adr/0040-mongodb.md))                                                                                                                                                                                                                                                                                                                                               |
| Deletion                 | Projects, surveys and vendors are soft-deleted: they disappear and their links stop working, history is kept                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Edge protection          | Rate limits in the API on sign-in, sign-up, interviews and the vendor API; a CDN with a WAF can be put in front later (ADR 0042)                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Weighting                | Rim weighting in analysis with unweighted and effective bases (Milestone 15)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| VPN check (optional)     | IPinfo lookup flags anonymous and data-centre networks in the quality score (Milestone 16)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Transcripts (optional)   | Deepgram transcripts of interview recordings, started on request (Milestone 17)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Calling rules            | CATI calling hours per time zone and a do-not-call list (Milestone 18)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Phone dialer (optional)  | Twilio click-to-call with hidden numbers and call recording (Milestone 19)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Account security         | Account lockout, sign out everywhere, common-password check, security headers (Milestone 20)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Passwords                | Change your own password on My account; administrators create one-time reset links; "forgot password" emails a link when email is set up (PR #36)                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Not yet built on `main`: recorded voice-over, AI open-end review, SAML single logout and encrypted assertions (MaxDiff and conjoint came in #33, chart dashboards in #34). See
[docs/architecture.md](docs/architecture.md).

## Repository layout

```
apps/
  api/        Express modular monolith (REST API under /api)
  studio/     Next.js studio for programmers, PMs and admins (port 3000)
  runtime/    Respondent-facing survey runtime, Vite + React (port 5173)
  capi/       Offline interviewer (CAPI) app, Vite + React, installable (port 5174)
packages/
  survey-schema/    Canonical survey definition (Zod) – the single source of truth
  logic-engine/     Expression language, routing, validation, static analysis
  survey-renderer/  Question components shared by runtime and studio preview
  redirect-core/    Redirect & Vendor Integration core (no framework; extractable)
  quality-core/     Data quality checks, score and fieldwork metrics (no framework)
  db/               Prisma schema, MongoDB index setup and seed
e2e/          Playwright acceptance tests through the real UI
docs/         Architecture, ADRs, module docs, API contract, operations, examples
infra/        nginx config, backup and restore scripts
```

## Running locally

Requirements: Node 26 (LTS; `.nvmrc`), pnpm 10, MongoDB 7 or later as a replica set (or Docker).

**In containers** (the `samp-intel-ai` project, ADR 0045): `docker-compose.yml` builds every image
(`registry.sampledge.com/samp-intel-ai/<service>:1.0.0`) and `docker-compose.prod.yml` runs them on the
server. No container publishes a port: the `samp-intel-ai` nginx gateway is reached over the external
`publicweb` network, and settings are in `environment/<service>.env`
([go-live guide](docs/operations/go-live.md#deploying-with-docker-compose)).

**For development:**

```bash
pnpm install
cp .env.example .env
scripts/dev-mongo.sh      # a one-member replica set on localhost:27017; or point DATABASE_URL at your own
pnpm build
pnpm db:migrate      # creates the collections and indexes
pnpm db:seed          # creates admin@zapx.local / zapx-admin-123
```

Then start the three apps (each in its own terminal, or `pnpm dev` for all):

```bash
set -a; . ./.env; set +a
node apps/api/dist/main.js               # API on :4000
pnpm --filter @zapx/studio start         # Studio on :3000
pnpm --filter @zapx/runtime preview      # Respondent runtime on :5173
pnpm --filter @zapx/capi preview         # Interviewer (CAPI) app on :5174
```

Open http://localhost:3000, sign in, create a project, add a vendor (try **+ Sampledge preset**),
create a survey, paste [docs/examples/demo-screener.json](docs/examples/demo-screener.json) into the
JSON tab, publish, and generate a link under **Links & status**. To try face-to-face interviewing,
add a team member with the interviewer role (Settings → Team), assign them under the survey's
**Interviewers** tab, and sign in as them at http://localhost:5174.

To enable AI, sign in as the first organization's administrator, open **Settings → Integrations →
Claude**, paste the API key, enter a model (for example `claude-opus-5-5`; per-task models are
optional), test and turn it on. No restart is needed, and no API key ever goes in `.env` (ADR 0043).
No model id is built into the code. Without a key the AI panel says AI is not configured
and every other feature, including template import and the QA lab, works as normal. Voice dictation
uses the browser's speech recognition (Chrome, Edge, Safari).

## Tests and quality checks

Every check runs on your own machine with one command. GitHub Actions is not required:

```bash
pnpm check              # install, format, lint, build, typecheck, migrations, tests, audit, e2e, Docker images
pnpm check --quick      # format, lint, build, typecheck and unit/API tests only (a few minutes)
pnpm check --no-docker  # everything except the Docker image build
```

It needs a database at `DATABASE_URL` (from `.env`) and, for the last step, Docker; without Docker
the image build is skipped with a note. Run `pnpm check` before merging a pull request.

The same steps are in [.github/workflows/ci.yml](.github/workflows/ci.yml) and run automatically on
pull requests if GitHub Actions is enabled for the repository, together with CodeQL. Nothing depends
on that. See [ADR 0006](docs/adr/0006-engineering-governance.md).

## Survey links and redirects

Vendors send respondents to:

```
https://<runtime-host>/s/<surveyId>?vid=<VENDOR_CODE>&uid=<RESPONDENT_ID>[&cc=US][&rurl=<return url>][&exp=..&sig=..]
```

At the end SampCode redirects according to the vendor's mode:

- **Static** – fixed URL per status, e.g. the Sampledge preset
  `https://platform.sampledge.com/response/status?status=[STATUS]&uid=[UID]` with status words
  `complete`, `terminate`, `overquota`, `security`.
- **Dynamic** – the vendor passes a return URL on the entry link (`rurl` by default). It is only
  used if its host is on the vendor's allowed list. `[STATUS]` is appended if missing.
- **Hybrid** – dynamic when a valid return URL was passed, otherwise static.

Placeholders: `[UID] [VID] [CC] [STATUS] [RID] [param:name]`. Signed entry links use
`sig = HMAC-SHA256(secret, sorted query string without sig)`. Rule precedence, callbacks, signing,
the vendor API and the PROJEXA adapter are documented in
[docs/modules/redirects.md](docs/modules/redirects.md).

## Maintainer handbook

For troubleshooting, maintaining and extending SampCode, start with the
[maintainer handbook](docs/handbook/README.md): architecture, file structure, database, API
reference, configuration, development guide, troubleshooting, deployment, security review and
changelog.
