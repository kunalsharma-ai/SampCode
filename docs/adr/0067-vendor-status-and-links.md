# 0067. Vendor status (Active, Hold, Closed) and vendor link placeholder

Date: 2026-12-29 · Status: Accepted

(Number 0066 is used by the "Terminate if selected" skip logic record.)

## Context

On a survey's Vendors & redirects tab a vendor could be added, edited or deleted, but not paused. Kunal
asked (2026-12-29) to manage a vendor afterwards: hold a specific vendor's ongoing sample from our side so
it stops entering the survey, with a status such as Hold. He also asked to check that every vendor link is
its own and ends with `uid=XXXX`, where `XXXX` is replaced by the vendor's variable that carries its
panellist id.

## Decision

- **Status per vendor.** `Vendor.status` is `ACTIVE`, `HOLD` or `CLOSED` (null = `ACTIVE`, for vendors made
  before the field existed), with `statusChangedAt`. `PUT /api/vendors/:id/status {status}` changes it
  (admins and programmers, audited as `vendor.status`). Deleting a vendor stays separate: delete ends its
  links for good, Closed can be reopened.
- **Entry.** A new respondent arriving with the vendor's `vid=` while it is on Hold or Closed is turned away
  as `quota_full` (reason `vendor_hold` / `vendor_closed`): the vendor's over quota end link when one is
  set, otherwise the end page with "This survey is not taking new respondents from your panel right now."
  Nothing is recorded as a response. Quota full is the market research convention for "not now", and
  panels already handle it.
- **In-progress respondents finish.** The check sits after the resume check, so a respondent who already
  started (same vendor and uid) continues and can complete. Test links (`test=<key>`) are never refused,
  so the survey can still be checked through a held vendor's link.
- **Studio.** Each vendor row on Vendors & redirects has a Status list (Active / Hold / Closed) with a
  coloured dot; Hold and Closed ask first. Share & manage > Vendor links and the Countries panel show a
  badge on held or closed vendors.
- **Links.** Vendor links were already distinct (the vendor ID `vid=` is unique per survey and never
  reused, even after delete) and end with the respondent id variable (`uid=`, or the vendor's own name for
  it). New optional `Vendor.uidMacro`, "Panel's respondent id placeholder" in the vendor editor (e.g.
  `[%RID%]`, `#PID#`, `{{panelist_id}}`): when set the live link ends `&uid=[%RID%]` so the panel sees
  where its id goes. The test link keeps an empty `uid=` so each test visit is a new tester. An entry whose
  id is exactly the placeholder (the panel did not replace it) is refused as `security_reject`
  (`uid_placeholder_not_replaced`), since all such respondents would share one id.

## Consequences

- Holding a vendor needs no change on the vendor's side and is undone with one click.
- A vendor's over quota link is used for held entrants; vendors who want a distinct status word for this
  can be told to read the `quota_full` outcome as "paused".
- The placeholder is per survey vendor only; the Companies page does not store it yet.
- Tests: apps/api/test/vendor-status.test.ts.
