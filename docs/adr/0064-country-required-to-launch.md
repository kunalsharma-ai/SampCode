# 0064. A survey launches only with at least one country

Date: 2026-12-28 · Status: Accepted

## Context

Kunal asked (2026-12-28) that no survey can be launched until the user has selected at least one market
(country), and that the launch should prompt for one country with its details. Since ADR 0061 a survey
could have countries, but they were optional: a survey without countries ran everywhere.

## Decision

- **API.** `POST /api/surveys/:id/publish` refuses the first launch of a survey that has no countries:
  422 with `code: COUNTRY_REQUIRED`. The check runs after the logic and translation checks, so those
  errors still come first. Surveys launched before this rule (a live version or `firstPublishedAt`) keep
  running and republishing without countries. The mobile app shows the API's message.
- **A launched survey keeps a market.** `PUT /api/surveys/:id/countries` refuses to empty the list of a
  launched survey that has countries (422); another country has to be added before the last is removed.
- **Prompt.** The Studio launch pop-up (online or phone, `LaunchModeDialog`) shows a "Market" section when
  the survey was never published and has no countries: country (required), completes wanted (optional), the
  vendors that send to it (all of the project's vendors ticked) and common or per-country links. The launch
  button stays disabled until a country is chosen; the country is saved, then the survey is published.
  If the API still answers `COUNTRY_REQUIRED` (for example a survey already in the phone app), the pop-up opens.
- **Vendors added later.** Because every new survey now has countries, a vendor added to a project afterwards
  joins every country of the project's surveys (vendor create and the SampAudience vendor). Without that its
  respondents would be screened out wherever their country is known. It can be taken out of a country in
  Vendors & redirects › Countries.

## Consequences

- Every survey launched from now on has at least one country, so country completes, per-country links and
  country screening work for all of them.
- Tests that publish call `ensureLaunchCountry` (`apps/api/test/support/launch-country.ts`,
  `e2e/tests/confirm-helper.ts`), and `autoLaunchOnline` picks a country in the pop-up.
