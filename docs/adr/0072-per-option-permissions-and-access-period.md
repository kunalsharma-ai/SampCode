# 0072. Per-option permissions (Access, Edit, Delete) and an access period for viewers and interviewers

Date: 2026-12-30 · Status: Accepted

## Context

Kunal asked (2026-12-30) that under Users & permissions an administrator can set, for each option of SampCode,
whether a member can access it, edit in it or delete in it, with a single click for full access; that options
can be switched on or off for any user; and that a viewer's or interviewer's access can be given a time period
after which it expires on its own.

Until now (ADR 0057, issue #145) a programmer could be limited by six checkboxes (add, edit, publish and delete
surveys, download data, share reportal links), stored as a key array in `User.permissions` and enforced by
`permissionForRoute` in the auth guard. Viewers were read only, administrators had everything, and nothing ended
a member's access except disabling them.

## Decision

- **Options and actions.** `apps/api/src/auth/permissions.ts` lists 15 options in menu order: Dashboard, Surveys,
  Publish & status, Vendors & distribution, Interviewers & phone, Quality & fieldwork, Analysis & reports, Data
  downloads, Reportal links, Invoices (ADR 0070), Companies, Question bank, Automation, Reports (the combined
  Reports menu, ADR 0073) and API keys. Each has the actions that make
  sense for it out of Access (view), Edit and Delete (Dashboard, Data downloads and Reports: Access only; Publish & status:
  Edit only; Reportal links and Invoices: Access and Edit). Edit and Delete need Access. Organization settings (users, audit
  log, integrations, billing, SSO, webhooks) stay administrators-only by role and are not in the grid.
- **Only ever less than the role.** The grid applies to programmers and viewers. Administrators always have full
  access, so the organization cannot be locked out (to limit an administrator, make them a programmer).
  Viewers stay read only: for them only Access counts, which switches whole options off. Interviewers use the
  CAPI and phone apps only, outside the grid.
- **Storage.** `User.permissions` (Json) holds null for full access (every member before this change), or
  `{option: [actions]}` (an option left out is full). Older rows with the issue #145 key array are read as the
  matching grid (`legacyToGrid`): survey.edit → Surveys Edit, survey.delete → Surveys Delete, survey.publish →
  Publish & status, data.export → Data downloads, reportal.manage → Reportal Edit. Adding a survey is now part of
  Surveys Edit (the old separate "Add new surveys" box folds into it). No data migration is needed. The users API
  accepts `access` (the grid, null = full access) and still accepts the old `permissions` array from older clients,
  and answers `access` instead of the raw value. `GET /auth/me` answers the effective `access` (every option and
  action true or false) plus the old `permissions` keys.
- **Enforcement.** `accessForRoute(method, routePattern)` maps every governed API route to an option and an action
  (reads → Access, DELETE and archive/erase routes → Delete, other writes → Edit; read-only POSTs such as analysis
  tables count as Access; downloads always count as Access of Data downloads). The auth guard refuses a missing
  one with 403 `PERMISSION_DENIED` (`option`, `action`, and a message naming them). API keys carry their
  creator's grid. Routes that match no rule are not limited by the grid.
- **Studio.** Users & permissions shows, per programmer or viewer, a grid with an Access switch, Edit, Delete and
  Full per option, plus "Full access" and "No access" for everything in one click; the same grid is in the
  add-member form. The studio reads `me.access` through `canDo(me, option, action)`: options without Access leave
  the left menu and the survey's tabs (Vendors & redirects, Distribution, Interviewers, Quality & fieldwork,
  Analysis, Invoice) and the Reports menu, tabs without Edit are read only, delete buttons need Delete (Companies, Question bank, Automation,
  API keys, surveys), and a member without Dashboard access starts on All surveys. The old `can(me, key)` helper
  maps the issue #145 keys onto the grid.
- **Access period.** `User.accessStartsAt` and `User.accessExpiresAt` (both optional) can be set for viewers and
  interviewers, as from/until dates (the 7/30/90-day shortcut buttons were removed 2026-12-30 as confusing); the until day counts in full (end of that local day). The
  end must come after the start. Outside the period, password and SSO sign-in are refused, and every request of an
  open session (and every API key the member created) answers 401 `ACCESS_NOT_STARTED` or `ACCESS_EXPIRED`, so it
  ends at once with no scheduled job. Changing the role to administrator or programmer drops the period. The users
  list shows "until …", "starts …" or an "expired" badge.
- **Audit log.** Permission changes are recorded as `user.permissions_update` and access period changes as
  `user.access_period_update`, with the grid and period before and after. New members record their grid and period
  in `user.create`. Administrators cannot change their own grid or period.
- **Enable or disable a member** stays the existing Disable/Enable on each row (sessions and API keys stop at once).

## Consequences

- A member's rights now show as "Full access", "View everything", "No access" or "N of M" cells.
- New API routes that should be governed need a rule in `RULES` of `auth/permissions.ts`; otherwise only the role
  limits them. Keep the option list in step with `apps/studio/lib/permissions.ts`.
- An expired viewer or interviewer still takes a seat until an administrator disables them.
