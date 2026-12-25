# 0055. Surveys filed by client, not by project folder

Date: 2026-12-25 · Status: Accepted

## Context

GitHub issue #141 (2026-12-25): the New project card at the end of All surveys should go. Surveys should not be
managed folder-wise by project but by client: a new survey picks its client from the existing client list without
a project folder, a Client filter on top shows the surveys of one client, and the list pages by page number.

## Decision

- **No project folder in the UI.** All surveys has no New project button, form or "projects without a survey" line;
  each row shows its client (or "No client") instead of a project link. The Create survey dialog asks for the
  **Client** (required: a client from the Companies list, or "No client"; with no clients yet it defaults to
  "No client") and an optional category, not a project.
- **The project stays behind the survey.** Vendors, redirect defaults and member access hang off `Project`, so
  `POST /api/surveys` (`name`, optional `clientId`, `category`, and the same start fields as
  `POST /api/projects/:id/surveys`) makes one project per survey, named after it and carrying the client and
  category, then the survey. If the survey cannot be made the empty project is deleted again. Project pages
  (`/projects/<id>`) stay reachable from the survey for vendors and settings. Existing surveys and projects are
  kept as they are; their rows show the project's client.
- **Client filter.** `GET /api/surveys?clientId=<company id>` (or `none` for surveys whose project has no client).
  The filter lists the organization's clients (`GET /api/companies?kind=CLIENT`); `/surveys?client=<id>` opens it
  pre-filtered.
- **Page numbers.** Under the list: Previous, numbered pages (first, last and the pages around the current one,
  with gaps), Next. 20 surveys per page as before.

## Consequences

- One survey per project from now on; `POST /api/projects/:id/surveys` still works for API callers and older data.
- Kunal (2026-12-25): the dashboard's Projects list and New project form go too. The studio has no project list or
  New project form; a project is opened from its survey (vendors, settings). `POST /api/projects` stays for API callers.
