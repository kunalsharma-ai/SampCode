# 0056. Surveys without folders; survey title and footer set per survey

Date: 2026-12-25 · Status: Accepted (amends 0053 and 0055)

## Context

GitHub issues of 2026-12-25:

- #143: every survey has its own title and footer, so they are set when the survey is created (All surveys), not
  as client defaults on the Companies page.
- #144: no survey folders at all. All surveys are listed without folder information; no grouping is needed for a
  common redirect, because every survey has its own end links and tracking; every survey is unique in the list
  and shows its publish information.

## Decision

- **Title and footer per survey (#143).** `Company.surveyTitle` and `surveyFooter` are removed (schema, API, form);
  `GET /api/projects/:id/survey-defaults` is gone. The Create survey dialog has "Title shown to respondents"
  (required, follows the survey name until typed) and "Footer shown to respondents" (optional, empty by default).
  A new survey's theme `headerText` = typed title → copied design → survey name; `footerText` = typed footer →
  copied design → none. Publishing still fills an empty title with the survey name (0053).
- **No folders in the studio (#144).** The dashboard lists the latest surveys (client, status, publish information,
  responses) with a New survey button instead of the project list and New project form; the Projects number
  becomes Surveys. The top-bar search finds surveys only. The survey page has no "Project" breadcrumb.
- **Vendors & redirects tab.** What the project page held (client, category, sample vendors, redirect defaults,
  member access) is the survey's own "Vendors & redirects" tab (`?tab=vendors`). The project record behind each
  survey (0055) keeps holding them, so redirects, callbacks and vendor links work unchanged. `/projects/<id>`
  opens the newest survey's Vendors & redirects tab. Surveys made before 0055 that still share a project say so
  in that tab ("shared with …").
- **A copy is its own survey.** `POST /api/surveys/:id/duplicate` makes a new project record for the copy (same
  client and category, no vendors), unless an API caller names a `projectId`.
- **Publish information.** `GET /api/surveys` rows carry `liveVersion` and `lastPublishedAt` (with `publishedAt`
  = first publish). All surveys and the dashboard show "Version N · date (first date)" or "Not published yet".
- Wording follows: "Survey access", "Survey redirect defaults", redirect preview level "survey".

## Consequences

- Client survey defaults typed before this change are dropped (they were never copied onto surveys after
  creation, so existing surveys keep their titles and footers).
- The project API (`/api/projects…`) stays for integrations and the redirect engine; only the studio stops
  showing projects.
