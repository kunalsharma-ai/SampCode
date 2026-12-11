# 0048: Matching test and live links, respondent id name per vendor

## Context

Kunal (2026-12-11) asked that, once a survey is published and its vendors are set up, a test link and a
live link are always both shown, and that they share the same survey URL so they are easy to compare:
the test link only adds a test variable, and both end with the variable that carries the respondent id
(the market research standard). He also asked that the name of that last variable can be changed
(`uid=`, `pid=`, `rid=`…) and that the ending is checked.

Before this, the survey's permanent test link was `…/s/<id>?test=1&tk=<key>` (ADR 0046), which looked
nothing like a vendor's live link `…/s/<id>?vid=<code>&uid=`, and every link used `uid`.

## Decision

- `GET /api/surveys/:id/links` returns, for each vendor, `template` (the live link) and
  `testTemplate`: the same link with `&test=<key>` inserted just before the respondent id, e.g.
  `…/s/<id>?vid=PN&uid=` and `…/s/<id>?vid=PN&test=<key>&uid=`. The survey's own test link is now
  `…/s/<id>?test=<key>&uid=`. The key is the survey's permanent test key (ADR 0046).
- A bare `&test` (no key) is not enough: anyone holding a live link could then enter as a tester,
  past quotas, closed status and plan limits. Any `test` value that is not a valid key (or the older
  `test=1` with a valid `tk` or `tsig`) is refused as a security reject, also on vendor links.
- `test=1&tk=<key>` links issued earlier keep working.
- `Vendor.uidParam` (optional, null = `uid`) names the respondent id variable. Live links, test links
  and single issued links end with `&<uidParam>=`; signed entry links are signed with that name. The
  entry reads the id from that parameter (falling back to `uid`). Names SampCode uses itself (`vid`,
  `cc`, `sig`, `exp`, `test`, `tsig`, `tk`, `lang`) and the vendor's return-URL parameter are refused.
- A respondent id typed into a permanent test link is stored as `TEST-<id>`, so a tester can never
  resume or change a real respondent's interview; an empty id starts a fresh `TEST-…` respondent.
- The studio shows each vendor's live link with its test link right under it, on the project page
  ("Test and live links") and in Share > Vendor links, with the ending (`uid=`, `pid=`…) named.

## Consequences

- Test responses never redirect, so a vendor's test link is safe to open with the vendor's redirect
  settings in place.
- Older studio builds ignore `testTemplate` and `idParam`; older servers do not send them, and the
  studio then shows the live link alone.
