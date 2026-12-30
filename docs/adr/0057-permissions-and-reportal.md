# 0057. Permission checkboxes for users, and a reportal link per survey

Date: 2026-12-25 · Status: Accepted (the permission checkboxes are replaced by the per-option grid of [ADR 0072](0072-per-option-permissions-and-access-period.md))

## Context

GitHub issue #145 (2026-12-25):

1. A page to create a user with the permissions they need (edit, add new survey, delete…), each as a checkbox.
2. A reportal link for every survey that defined users, or anyone with a public link, can open to follow the
   survey's status: title, completion report and other details.

## Decision

- **Users & permissions page.** Settings > Users & permissions (`/settings/users`, also in the sidebar for
  administrators) holds the team list (moved from Settings > Organization) with roles, survey access and, for
  programmers, six permission checkboxes: add new surveys (`survey.create`), edit surveys (`survey.edit`),
  publish and change status (`survey.publish`), delete and archive (`survey.delete`), download data
  (`data.export`), share reportal links (`reportal.manage`).
- **Storage.** `User.permissions` (JSON list of keys); `null` = everything the role allows, which is what every
  existing member keeps. Every box ticked is stored as `null`. Administrators always have all permissions and
  viewers none (read only); only programmers are limited. Changing a programmer to another role clears the list.
- **Enforcement on the server.** The auth guard maps the request's method and route pattern to a permission
  (`apps/api/src/auth/permissions.ts`: creating, publishing/status, archive/restore/delete, response downloads and
  export jobs, reportal settings, and every other change under a survey, project or vendor = edit; reads and
  analysis are not governed) and refuses with 403 `PERMISSION_DENIED`. API keys carry their creator's permissions.
  `GET /api/auth/me` returns the effective list; the studio hides actions that are not granted and shows a survey
  read only without `survey.edit`.
- **Reportal link.** `Survey.reportalToken` (random, unique, null = off) and `reportalMode` (`PUBLIC` or `MEMBERS`).
  `GET/PUT /api/surveys/:id/reportal` read and set it (switch on/off, mode, "new link" retires the old one).
  `GET /api/public/reportal/:token` answers public links and gives 401 `REPORTAL_SIGN_IN` for members-only ones;
  `GET /api/reportal/:token` answers signed-in members who can see the survey (survey access, so a viewer with
  assigned survey access is a "defined user"). The report: title shown to respondents, client, status, live
  version and publish dates, completes against the target, starts, outcomes, completion and incidence rate,
  median interview length, last response, the last 14 days and figures per vendor; test responses are left out.
- **Studio.** Share & manage has a Reportal link card; `/reportal/<token>` is a page outside the studio shell
  that refreshes every minute and sends members-only visitors to sign in and back.

## Consequences

- Members keep what they could do before until an administrator unticks a box.
- A reportal link is a bearer link: anyone who has a public one sees the report until it is switched off or
  replaced.
