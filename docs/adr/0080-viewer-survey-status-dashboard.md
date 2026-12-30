# 0080. Viewers are outside people who only see a live survey status dashboard

Date: 2026-12-30 · Status: Accepted (changes the viewer part of ADR 0072)

## Context

Kunal (2026-12-30), on the Add a team member form of Users & permissions with Role = viewer: a viewer is an
external user (for example a client) who only checks survey status. The form should ask for their email and show the
list of all surveys with their status to pick from, plus the access period. The viewer then gets real-time dashboard
information on survey status (total clicks, completes, terminates, over quota and so on), but no detailed report, no
vendor and no other names. The section-wise permission grid (Dashboard, Surveys… with Access, Edit, Delete) must not
be shown for viewers.

Until now (ADR 0072) a viewer was a read-only studio member: they could open every survey, vendor, response table,
analysis and export of the projects they saw, limited only by the grid.

## Decision

- **Form.** For role = viewer the email field reads "Viewer email (they sign in with it)", the permissions grid and its
  Full access / No access buttons are hidden, and a survey list shows every survey (not archived or deleted) with its
  status badge, a search box, "Tick all shown" and "Clear" (`GET /api/users/survey-options`, administrators). The
  studio asks for at least one survey; the access period fields stay (from, until, No end date; no 7/30/90 buttons).
  The member row shows "Survey status only", "N surveys" with "Choose surveys" to change the list, and the period.
- **Storage.** No new fields. Every survey has its own project (ADR 0056), so the picked surveys are stored as
  `ProjectMember` rows of their projects (`surveyIds` on `POST/PATCH /api/users`, replaced as a whole, audited as
  `user.surveys_update`). Viewers always have `projectScope` ASSIGNED and `permissions` null; `isScoped` treats
  every viewer member as scoped even if an older row says ALL. A survey's own Survey access list keeps working.
- **One endpoint.** `GET /api/viewer/surveys` answers, per visible survey: name, status, published, first publish
  date, target and progress, counts (clicks = interviews started + entries turned away before an interview,
  completes, terminates, over quota, quality fails = quality fails + security rejects + duplicates + entries turned
  away, in progress, drop-outs = partial + technical errors), incidence (completes ÷ (completes + terminates)),
  conversion (completes ÷ clicks), last activity, plus totals and the viewer's own access period. Test interviews are
  left out. It never answers vendor, client or project names, per-vendor figures, links, respondents, money or the
  questionnaire.
- **Enforced in the API.** The auth guard refuses a viewer MEMBER (by the member's own role) on every route except
  those marked `viewers: true` (the status endpoint) and the routes every member has for their own account (they list
  interviewers too: me, entitlements, preferences, my account, change password, sign out), with 403
  `VIEWER_STATUS_ONLY`. The reportal member view, analysis, exports, reports, invoices and companies are all refused.
  Read-only API keys (role VIEWER) made by programmers and administrators keep working as before and keep their
  creator's grid. Team emails and automation "project team" mails reach a viewer only for the surveys picked for them.
- **Studio.** A viewer's menu is Survey status and Settings (view settings); the search, notifications, + New and
  the plan card are hidden. Any page other than My account and Application view settings shows them the survey
  status dashboard (`components/ViewerStatus.tsx`): totals, status tabs, search, one row per survey with progress
  against the target; it reloads every 30 seconds while the page is visible and has a Refresh button.

## Consequences

- Existing viewers lose access to studio pages and see only the surveys they are given; an administrator ticks
  their surveys on Users & permissions (an older viewer with "all surveys" starts with none).
- Viewers can no longer create API keys; keys a viewer made before stop at the same routes as the viewer.
- The mobile app has no viewer screen: a viewer who signs in there is refused like on any other studio route.
