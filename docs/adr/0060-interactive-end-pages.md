# 0060. Interactive end pages with a Sampledge fallback redirect

Date: 2026-12-26 · Status: Accepted

## Context

Kunal asked (2026-12-26) for an interactive end page for every survey outcome (complete, terminate, over
quota and the IP/security outcomes), and for respondents to go to www.sampledge.com automatically after 5
seconds when no end link (redirect URL) is set for the vendor.

Until now the runtime showed the outcome message as plain text, waited 800 ms and redirected when the server
sent a `redirectUrl`. When no end link resolved (no vendor link at any level and, for open links, no redirect
address), the respondent stayed on the plain message.

## Decision

- **Fallback redirect.** `outcomeState` sends `redirectUrl = DEFAULT_END_REDIRECT_URL`
  (`https://www.sampledge.com`, `@zapx/redirect-core`) for live respondents whose status has no end link.
  Test responses still get no redirect. The redirect log keeps `url: null` for these, because no vendor link
  was used.
- **End page data.** Every finished state carries `end`: the heading for the status, `delaySeconds` (5 for
  the Sampledge fallback, 3 before a vendor or open-link end link, 0 with no redirect), `fallback`, and the
  countdown and button labels. The texts are system messages (`endTitle*`, `endRedirecting`, `endContinue`,
  `endStay`, `endPaused`), so they are translatable like every other `ui.*` text.
- **`SurveyEndPage`** in `@zapx/survey-renderer`: an animated icon per status in a status colour (green
  complete with confetti, amber terminate, violet over quota, red security reject and duplicate, slate quality
  fail and expired, orange technical error), a status chip, the heading and message, a countdown ring with
  "Taking you to {site} in {n} s", "Continue now" and "Stay on this page" (pauses the redirect). Only the
  host of the redirect is shown, never the query string with the UID. Security reasons are never shown.
  Animations are off for people who ask for reduced motion.
- Used by the web runtime and the studio preview (no redirect there; a note explains what live respondents
  get).

## Consequences

- Vendor redirects now leave after 3 seconds instead of 0.8, so respondents can read the end page.
- Respondents of links with no end link no longer stay on a dead end.
- The fallback address is a constant; a per-organization setting can replace it later.
