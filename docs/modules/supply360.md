# Supply360 (ADR 0096)

Every survey that goes live shows up in the Projects section of Supply360 (Samp360 DIY), with its link,
countries, targets, LOI, IR and CPI, the same way SampTrek projects do. Supply360 invites people from the
Sampledge panels, sends them to the survey and gets their outcomes back; SampCode changes nothing there.

## How it works

1. At a survey's first publish, SampCode puts the Supply360 vendor (vendor ID `S360`) on the survey, in every
   country, with an offer per country (completes = country target, LOI/IR from the other vendors, CPI = the
   default CPI of Settings > Supply360).
2. The `survey.published` webhook tells Supply360 at once. Supply360 reads the survey with its API key and makes
   project `SC-<last 8 characters of the survey id>`.
3. Completes reach Supply360 through `response.finished` / `response.review_decided`; status changes through
   `survey.status_changed`. Without the webhook, Supply360 still finds the survey at its next sync.

## Set up (once)

In **SampCode**:

1. **Companies**: add Supply360 as a vendor with the vendor ID `S360` (the one on Supply360's SampCode
   connection) and the four end links Supply360 shows on its SampCode page. Fill in every detail.
2. **Settings > Supply360**: choose that vendor, paste Supply360's webhook address, tick "Send every survey to
   Supply360 when it goes live" and save. Copy the webhook signing secret it shows (shown once).
3. Press **Make key** and copy the key (shown once).

In **Supply360**, Settings, SampCode, Add connection, LIVE: SampCode's address (shown on the page), the key, the
vendor ID, and paste the webhook secret on the connection.

Surveys that were live before: **Send all live surveys**.

## The log

The bottom of Settings > Supply360 lists every survey handed over (newest handoff per survey): Sent (with the
webhook delivery's state: Sending, Retrying, Received by Supply360, Failed), Waiting for sync (no webhook), or
Not sent (with the reason, e.g. the vendor's details are incomplete on the Companies page). A failed handoff
never stops the survey from going live. **Send again** puts Supply360 back on the survey and tells Supply360
once more (only the Supply360 webhook gets it).

## API (administrators, signed in; never an API key)

| Method and path                        | What                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------ |
| `GET /api/supply360`                   | Settings, vendor, webhook, key, handoff log                              |
| `PUT /api/supply360`                   | `{enabled, companyId, webhookUrl?, defaultCpi}`; new webhook secret once |
| `POST /api/supply360/api-key`          | New read-only key for Supply360 (revokes the old one), shown once        |
| `POST /api/supply360/rotate-secret`    | New webhook signing secret, shown once                                   |
| `POST /api/supply360/surveys/:id/send` | Send again                                                               |
| `POST /api/supply360/send-all-live`    | Every Live or On hold survey                                             |

`POST /api/surveys/:id/publish` answers `supply360: {outcome, message}` on a first publish when Supply360 is on.
`GET /api/surveys/:id/links` has `offer` on each vendor link per country.

## Limits

- A survey that also has SampTrek as a vendor arrives in Supply360 from both; remove one.
- Supply360's vendor must not require signed entry links.
- Supply360 reads the newest 500 responses for reconciliation; keep the webhook on for large surveys.
