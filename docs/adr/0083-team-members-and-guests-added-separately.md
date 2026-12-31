# 0083. Team members and viewers or interviewers are added in separate forms

Date: 2026-12-31 · Status: Accepted (changes the add form of ADR 0072, ADR 0080 and ADR 0082)

## Context

Kunal (2026-12-31), on Users & permissions: when adding a new team member with permissions, the role should be
admin or programmer only. Viewers and interviewers should be added in another section where page permissions are not
asked for.

Until now one "Add a team member" form offered all four roles and changed its fields with the role: the permissions
grid for programmers, the survey list for viewers (ADR 0080), the access period for viewers and interviewers (ADR 0072).
Interviewers get their surveys through interviewer assignments (ADR 0082, also on each survey and at phone launch).

## Decision

- **Add a team member** offers only administrator and programmer. A programmer gets survey access (all or assigned)
  and the per-option permissions grid; an administrator always has full access, so no grid is shown.
- **Add a viewer or interviewer** is a second form under it: viewer or interviewer, name, email (the sign-in),
  password, access period (from, until, No end date) and a survey list. There is no permissions grid.
  - Viewer: the surveys they may watch on the survey status dashboard (at least one, as in ADR 0080).
  - Interviewer: the surveys they work on (optional; they can still be assigned at phone launch or on the survey).
- **Interviewer surveys** use the interviewer assignments of ADR 0082 (`surveyIds` on `POST/PATCH /api/users`,
  stored as `CapiAssignment`; an earlier target is kept). No API change in this record. Administrators and
  programmers are still refused a survey list (400).
- The member list, role changes (with the admin's password, ADR 0076) and access period rules are unchanged; a role
  changed to viewer or interviewer opens the survey list at once.

## Consequences

- One API endpoint still creates every role; the split is in the studio. API clients can keep sending any role.
- The survey list on the guest form reloads when the form is entered, so surveys made since the page opened show up.
