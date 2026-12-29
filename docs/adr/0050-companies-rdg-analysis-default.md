# 0050: Companies list, RDG random data, Analysis default view, folded survey settings

Date: 2026-12-16 · Status: Accepted

## Context

Kunal asked (2026-12-16) for six changes after reviewing the studio:

1. Survey settings showed every optional part (terminations, quotas, URL variables, calculated variables,
   recodes, cleaning, loops, blocks) all the time, below the thank-you text. He also wants a logo or image
   with the welcome text.
2. Analysis should only appear once the survey is published, open with a frequencies view that can be
   saved, and offer a crosstab with a chosen cross-break question.
3. The Dashboard view inside Analysis is not wanted.
4. An RDG (random data generator) button to download random data that follows the survey logic.
5. No survey preview / live view on the main dashboard.
6. Clients and vendors set up once on a company page (client details; vendors with redirect end links), and
   projects pick them from that list only.

## Decision

- **Folded settings.** `SurveySettings` keeps title, welcome text, welcome image, thank-you text and the two
  checkboxes visible; every optional part is a `MoreOption` row with a + sign and a count badge, closed by
  default. The editors themselves are unchanged.
- **Welcome image.** `SurveyDefinition.welcomeImage` (a media ref of kind image, uploaded to the survey's media
  library) is shown above the welcome text by the shared `SurveyWelcome` renderer in the runtime and the studio
  preview. It is included in `mediaIdsOf` (publish checks it exists), the XML format and the change diff. The
  header logo stays in the Design tab.
- **Tabs after publish.** Distribution, Interviewers, Quality & fieldwork, Quotas & data and Analysis
  appear only once the survey has a live version (Kunal's follow-up, same day); a deep link to one of them
  on a draft shows a short note. QA lab stays visible in draft (Kunal's second follow-up) so the logic can
  be tested before launch, together with Preview.
- **Analysis.** The tab is hidden until the survey has a live version. `Report.isDefault` (optional boolean,
  one per survey, set with `isDefault: true` on create/update) marks the view the tab opens with; without one
  it opens with frequencies of every question. The Dashboard type is no longer offered in the studio; saved
  dashboard reports open as frequencies of their charts. The API keeps `/analysis/dashboard` for old clients.
- **RDG.** `POST /api/surveys/:id/qa/rdg` (programmers and admins, `qa` feature) runs `simulateSurvey` on the
  draft or live version and returns CSV or Excel in the data export's layout (`ExportService.columns`), rows
  `RDG-00001…`, `test = 1`. Nothing is stored: no responses, no quota counts. A seed reproduces the data. Up to
  5,000 respondents per download; the summary is in the `X-Rdg-Summary` header.
  Update 2026-12-26 (Kunal): the RDG button is hidden while the survey is a never-published draft and appears
  once it has a live version (paused or closed surveys keep it). The API is unchanged.
  Update 2026-12-29 (Kunal): the RDG button moved from the survey top bar to the Responses header of the
  Quotas & data tab, next to the export buttons (that tab only opens once the survey is published).
- **Main dashboard.** The live draft preview card and the "Device preview" shortcut are removed.
- **Companies.** New `Company` model (kind CLIENT or VENDOR, name, vendor ID, contact details, notes, vendor
  redirect end links, status words and respondent id variable), soft deleted, unique name per kind and vendor
  ID per organization. `/api/companies` CRUD (feature `projects`). Projects take `clientId` (the name is copied to
  `Project.client` and kept in step on rename; `PUT /api/projects/:id/client` changes it). Vendors added on a
  project page are chosen from the vendor list (plus the built-in Sampledge and SampTrek entries); the editor
  opens filled from the company and `Vendor.companyId` records the source. The free-text `client` field and
  vendor creation without a company stay in the API for existing integrations.

## Consequences

- Older projects with a typed client keep it; the project page shows it as "(not in the list)" until a
  client from the list is chosen.
- Vendor links are copied into the project, so editing the company later does not change existing projects'
  vendors (deliberate: live links must not change under a running survey).
- RDG data is not in Analysis (it is never stored); it is meant to be checked in Excel.
