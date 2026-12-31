# 0075. Security checks at survey entry, with organization defaults and per vendor and survey overrides

Date: 2026-12-30 · Status: Accepted

(Numbers 0069 to 0074 are used by records of other changes made the same days.)

## Context

Kunal asked (2026-12-30) for a list of security options in SampCode, as in another tool's Security panel:
Gate Survey, Prescreening, URL Protection, Geolocation, Browser Fingerprinting, Captcha, Duplicate
Detection, Browser Language, Timezone Tracking, TOR Detection and Cookie Validation. They should be set
in the main settings and per vendor; a setting saved for a specific vendor or survey must be kept and
used. The checks apply only once a survey is published, never during draft or test runs.

SampCode already had related pieces, mostly as quality flags at the end of an interview: signed vendor
links (`requireSignedEntry`), a keyed device hash from browser traits, same-device and same-network flags,
a block list of devices and networks, a honeypot and automation flag, IPinfo network reputation (vpn,
proxy, tor, relay, hosting) and an edge-network country header. None of them could turn a respondent away
at entry, and none had organization or vendor defaults.

## Decision

- **Eleven checks, one rule.** `packages/quality-core/src/security.ts` lists the checks and resolves them.
  Each level stores `{checkKey: true|false}`; a missing key means inherit. Most specific wins:
  **vendor on this survey > survey > vendor company > organization > built-in default (off)**.
  Stored in MongoDB: `Tenant.securityDefaults`, `Company.security`, `Survey.security`, `Vendor.security`
  (not in the survey version, so a change applies at once without republishing). Built-in defaults are
  all off, so no live survey changes until someone turns a check on.
- **When.** `EntrySecurity.check` (apps/api/src/security/entry-security.ts) runs in `InterviewService.start`
  for new, real respondents only: after the existing link, status, vendor hold and country checks, before
  the interview is created. Test links (`test=<key>`), previews and resumed interviews never reach it;
  drafts already refuse real respondents.
- **What each check enforces.** A check that needs evidence that is missing lets the respondent in; it
  never refuses on a guess. Refusals end as `security_reject` (or `duplicate` for duplicates and the
  finished cookie) with reason `security_<check>`, use the vendor's end link, and are audited as
  `interview.security_reject` / `interview.duplicate`.

  | Check                  | Enforcement                                                                                                                                        |
  | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Gate survey            | Entry must come from the survey page: browser traits reported, `navigator.webdriver` false. Direct API calls and automated browsers are refused.   |
  | Prescreening           | A device (fingerprint) already terminated, over quota, quality failed or security rejected in this survey cannot retry with another id.            |
  | URL protection         | Vendor links must carry a valid `sig=` (same HMAC as `requireSignedEntry`). Not applicable to the open link.                                       |
  | Geolocation            | Country (edge header, else IPinfo `/{ip}/country`) must be the link's `cc=` or one of the survey's countries.                                      |
  | Browser fingerprinting | Devices and networks on the organization block list are refused at entry (before: only flagged).                                                   |
  | Captcha                | Built-in sum challenge before the first question, HMAC-signed, tied to survey and respondent id, valid 15 minutes.                                 |
  | Duplicate detection    | A device that already completed this survey, through any vendor or the open link, is refused as `duplicate`.                                       |
  | Browser language       | `navigator.languages` (else Accept-Language) must include one of the survey's languages (primary subtag).                                          |
  | Timezone tracking      | Browser time zone is stored on the response (`Response.timeZone`) and must belong to the respondent's country (tz database map).                   |
  | TOR detection          | IPinfo privacy lookup at entry (cached, with the usual timeout); `tor` is refused. Without IPinfo nothing is refused.                              |
  | Cookie validation      | Cookies must be enabled; the respondent page sets `sc_done_<surveyId>` when a real interview ends and a browser with it is refused as `duplicate`. |

- **API.** `GET/PUT /api/organization/security` (admins change it), `GET/PUT /api/companies/:id/security`,
  `GET/PUT /api/surveys/:id/security` (also lists each vendor's layer and effective values) and
  `PUT /api/vendors/:id/security`. Bodies take `true`, `false` or `null` (inherit) per check; unknown keys
  are refused. Every save is audited (`organization.security`, `company.security`, `survey.security`,
  `vendor.security`) with what changed.
- **Studio.** Settings › Security checks (On / Off defaults); Companies: a vendor company's checks under
  its form; survey › Security checks tab: the whole survey's checks and a Vendor overrides list, each
  check Inherit / On / Off, and next to Inherit what applies and where it comes from.

## Consequences

- Existing surveys behave exactly as before until a check is turned on.
- The captcha is a light, self-hosted challenge with no outside service: it stops naive bots, not
  determined ones. A provider such as Cloudflare Turnstile can be added later as an integration (keys in
  Settings › Integrations, per the rule that API keys live in the database).
- TOR detection and IP-based location need IPinfo; the studio says so next to those checks when it is not
  set up.
- **Checks without their setup are disabled (Kunal, 2026-12-30).** A check that needs outside setup
  (`securityUnavailable` in quality-core) is greyed out at every level, with the reason and a link to
  Settings › Integrations, and its On choice is disabled. TOR detection needs IPinfo; Geolocation needs
  IPinfo or the edge country header (GEO_COUNTRY_HEADER); both count as missing when the organization
  blocks outside data processors. The API refuses (422) turning such a check on; a check saved On before
  the setup was removed stays saved (so other changes still save), is shown as "Inactive", and counts as
  off at entry (`resolveSecurity(layers, setup)` gives `on: false, wanted: true, unavailable`). The
  captcha is built in and needs no setup. Time zone and duplicate checks rely on browser traits, which a respondent can change: they are
  deterrents, recorded in the audit log, not proof.
- Gate survey refuses integrations that start interviews through the public API without the survey page;
  leave it off for those vendors.
- Permission grid (ADR 0072): survey and vendor-on-survey checks need Vendors & distribution, a vendor
  company's checks need Companies; the organization defaults are for administrators only.
- Tests: packages/quality-core/src/security.test.ts, apps/api/test/security-checks.test.ts,
  e2e/tests/security-checks.spec.ts.
- **Own survey tab (Kunal, 2026-12-31).** The survey's checks moved out of Vendors & redirects into a
  Security checks tab after Analysis. The checks are set once for the whole survey (all respondents, open
  link and every vendor); below, Vendor overrides lists each vendor with the checks it overrides and where
  its respondents differ from the whole survey, and Override opens that vendor's Inherit / On / Off list.
  Precedence, API and the "Setup needed" greying are unchanged. Like Vendors & redirects, the tab shows
  only after the first publish (checks run only on published surveys and vendors are added after launch),
  stays visible when a live survey is locked, and needs Access to the Vendors & distribution option
  (Edit to save), the same option as `surveys/:id/security`.
