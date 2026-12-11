# 0046: Permanent survey links and open-link access settings

## Context

Kunal (2026-12-10): after saving a survey "the link disappears", and he had to create another survey to
get a link. The cause was in the design, not a single bug:

- A survey had no link of its own. The runtime accepted only vendor links (`?vid=…&uid=…`) and signed
  test links (`?test=1&uid=…&tsig=…`, bound to one test respondent).
- The studio showed the links only in the pop-up right after publishing. The test link was made fresh
  on demand and remembered only in the browser's `localStorage`, so another browser, a cleared cache or
  a reload gave a different link or none.
- The Copy button used `navigator.clipboard`, which does not exist on a plain `http://` address, so
  copying silently did nothing on such servers.

## Decision

- Every survey has a **permanent public URL** `<runtime>/s/<survey id>` and optionally a **custom URL
  ending** `<runtime>/s/<slug>` (`Survey.slug`, unique, 3-60 lowercase letters, digits, dashes; endings
  that look like survey IDs are refused). The ID-based URL keeps working when a slug is set or changed.
- Every survey has a **permanent test link** `…/s/<id>?test=1&tk=<key>` (since ADR 0048
  `…/s/<id>?test=<key>&uid=`, matching the vendors' live links), where the key is an HMAC of
  the survey ID with the `test-link` signing key. Each visit starts a fresh `TEST-…` respondent. The
  old per-respondent test links still work. A test link with a wrong key is refused.
- `Survey.access` (JSON) holds the **open link** settings: `open` (anyone with the link answers, each
  visitor a new anonymous `P-…` respondent; a `uid` in the address is ignored so nobody can take over
  another person's interview), password (scrypt hash, never returned), `startsAt`/`endsAt` and
  `responseLimit` (these two also apply to vendor links), `onePerDevice` (keyed device hash of
  finished open-link responses), `completeRedirectUrl` (http/https only).
- New surveys start with `open: true`. Existing surveys keep `access` unset, which means closed: their
  behaviour does not change until someone switches the open link on.
- `Survey.archivedAt` hides a survey from the lists and turns every non-test entry away;
  `firstPublishedAt` and `editedAt` feed the survey list.
- The links come from `GET /api/surveys/:id/links` (gated by `surveys.view`, not `distribution`) and are
  shown on every survey page (link bar), in the Share & manage tab, after publishing and on the project
  page. Nothing about links is kept in the browser.

## Consequences

- Saving, editing, republishing, pausing and reopening never change a survey's links.
- A forged or stale test link no longer falls through to a real response.
- Rate limits on `/api/public/s/:id/start` (30 a minute per address) also limit password guessing.
