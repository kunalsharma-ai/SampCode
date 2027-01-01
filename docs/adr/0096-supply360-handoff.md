# 0096 Every live survey goes to Supply360

Date: 2027-01-01. Status: accepted (Kunal: every SampCode survey should reach Supply360's Projects section when it
goes live, the way SampTrek projects do; Supply360 handles the rest).

## Context

Supply360 (Samp360 DIY, repository `kunalsharma-ai/Supply360new`) imports projects from SampTrek by reading
SampTrek's API. It already has the same kind of connection for SampCode (`apps/api/src/ingestion/sampcode`): with
an organization API key it lists the surveys, and every survey that has the Supply360 vendor (vendor ID `S360`)
becomes project `SC-<last 8 of the survey id>`, with the vendor's live link, countries, targets and quotas. A
signed SampCode webhook (`survey.published` with `firstPublish`, `survey.status_changed`, `response.finished`,
`response.review_decided`) makes it import at once and brings the completes. Its reader was run against this
repository's API and read a live survey correctly.

What was missing was the automatic part: somebody had to add the S360 vendor to each survey by hand, and make
the key and the webhook separately.

## Decision

- **Settings > Supply360** (administrators): choose the Supply360 vendor from the Companies page (it must be
  complete and have a vendor ID), paste Supply360's webhook address, an optional default CPI, and the switch
  "Send every survey to Supply360 when it goes live". Stored in `Tenant.supply360`. Saving the address makes a
  webhook with the four events (shown in Settings > Webhooks too) and shows its signing secret once; Make key
  makes a read-only (VIEWER) API key named "Supply360 (Samp360 DIY)" and shows it once; a new key revokes the old.
  The page lists what to paste into Supply360 (SampCode's address, vendor ID, key, secret).
- **At a survey's first publish** (Draft to Live), before `survey.published` goes out, the Supply360 vendor is put
  on the survey through the same path as "+ Add vendor" (a removed Supply360 comes back with its old record), in
  every survey country, with an offer per country: completes = the country target; target group, language, LOI
  and IR as another vendor was offered in that country; CPI = the default CPI. If Supply360 is already a vendor,
  it is only added to the countries. Supply360, told by the event, finds itself as a vendor when it reads the
  survey.
- **A handoff never stops a publish.** Each one is a `Supply360Handoff` row: SENT (the webhook delivery that told
  Supply360 is linked, its state shows), SYNC (no webhook: Supply360 picks it up at its next sync) or FAILED (why,
  e.g. the vendor's details are incomplete). The publish answer carries `supply360 {outcome, message}` and the
  studio shows it in the publish notice.
- **Send again** repeats one survey (vendor back on it, then `survey.status_changed` with the current status sent
  only to the Supply360 webhook, not to other webhooks, automation or emails). **Send all live surveys** does that
  for every Live or On hold survey, for surveys launched before the switch was on (with a warning about surveys
  that already get sample through SampTrek).
- `GET /api/surveys/:id/links` now has `offer` (language, target group, LOI, IR, CPI, completes) on every
  vendor link per country, so Supply360 can show LOI, IR and CPI (Supply360 change in its own repository).

## Consequences

- Vendors belong to a survey's own project (issues #141/#144), so adding Supply360 to a project adds it to that
  survey only.
- A survey that also has SampTrek as a vendor reaches Supply360 twice (once from each); Supply360 warns in its
  sync. Remove one of the two.
- Supply360 cannot use a link that needs a signature per click: the Supply360 vendor must not require signed
  entry links (the default).
- Nothing is sent outside SampCode unless an administrator turns it on. Supply360 only reads through the key;
  the webhook carries no answers (docs/modules/webhooks.md).
