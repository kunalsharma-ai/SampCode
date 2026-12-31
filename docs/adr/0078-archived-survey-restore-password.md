# 0078. Archived surveys are restored or deleted by an admin, with the admin's own password

Date: 2026-12-30 · Status: Accepted

(Numbers 0076 and 0077 are used by records of other changes made the same day.)

## Context

Kunal (2026-12-30): archived surveys belong in a sub-section of Settings (done in PR #202: Settings >
Archived surveys, no Archived tab on All surveys), and a user retrieves an archived survey from there
"after submitting the admin user password". Only a survey that was never published in any market can be
removed completely. Until now any member with "Delete and archive surveys" could restore with one click.

## Decision

- `POST /api/surveys/:id/restore` and `DELETE /api/surveys/:id/permanent` are for **admins only** (403
  for other roles) and need `currentPassword`, the signed-in admin's own current password, in the JSON
  body. Missing: 400 `PASSWORD_CONFIRM_REQUIRED`; wrong: 400 `PASSWORD_CONFIRM_WRONG` (400, not 401, so
  the studio doesn't read it as an expired session). API keys can't confirm (403
  `PASSWORD_CONFIRM_SESSION_ONLY`). Same helper as ADR 0076 (`apps/api/src/auth/confirm-password.ts`).
  The password is never stored, logged or audited; `survey.restore` and `survey.delete_permanent`
  operation log entries stay as before.
- The permanent delete rule is unchanged: archived, never published or launched, no real responses.
- Settings > Archived surveys shows Restore and Delete permanently to admins only; both open a dialog
  that asks for the admin's password (a wrong one keeps the dialog open). Others see "Only an admin can
  restore or delete archived surveys".
- An archived survey opened directly no longer has a one-click "Restore from archive" in Share & manage;
  it links to Settings > Archived surveys instead.
- Archiving itself is unchanged: Draft or Closed only, after a confirmation, from the All surveys row,
  Share & manage, or Draft tools in QA lab.

## Consequences

- API clients that restored with an API key or as a non-admin must now use an admin session.
- If ADR 0076's PR merges first, `confirm-password.ts` and `PasswordConfirmDialog.tsx` are identical in
  both, so the merge is clean.

## Addendum 2026-12-31: archived surveys open only after restore

Kunal: "if user requested to view any specific archive survey then they need to restore the survey then it will
restore into all survey list."

- Every API call for an archived survey answers 409 with `code: SURVEY_ARCHIVED` and a message pointing to
  Settings > Archived surveys (`SurveysService.getSurvey` and each module's survey lookup call
  `assertNotArchived`, `apps/api/src/surveys/archived.ts`). Only archive, restore and permanent delete still
  reach it. The public and member reportal links of an archived survey stop working too (410 / 409).
- Search (`/api/dashboard/search`), a project's survey list, the automation survey picker, Fieldwork calls and
  the phone/CAPI interviewer lists leave archived surveys out. Counts and business reports still include them.
- Studio: names on Settings > Archived surveys are plain text, with a note that a survey must be restored to
  be viewed; opening `/surveys/<id>` of an archived survey shows "This survey is archived" with a link to
  Settings > Archived surveys (also right after archiving it from Share & manage).
- Restore is unchanged: it puts the survey back in All surveys with the status it had (Draft or Closed).
