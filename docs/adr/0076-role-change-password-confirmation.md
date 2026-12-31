# 0076. Role changes confirmed with the admin's own password

Date: 2026-12-30 · Status: Accepted

## Context

Kunal asked (2026-12-30) for "a double confirmation if any user role gets changed, or ask for the current
user's password to update, to counter errors". Until now the role dropdown on Users & permissions saved the
moment a new role was picked, so a slip of the mouse could make a viewer an admin, or take an admin's rights
away, with no second step. The same was true in the super admin console and the mobile app's Team screen.

Reading used (Kunal can correct it): both at once. The change is shown in a confirmation pop-up and is only
saved after the signed-in person types their own current password.

## Decision

- **Server side, so no client can skip it.** `PATCH /api/users/:id` needs `currentPassword` whenever `role`
  changes to a different role. `PATCH /api/super/users/:id` needs it when `role` or `superAdmin` changes.
  The shared check is `apps/api/src/auth/confirm-password.ts` (`assertCurrentPassword`). It runs before
  anything in the request is saved, so a refused request changes nothing.
- **Answers.** No password: 400 `PASSWORD_CONFIRM_REQUIRED`. Wrong password: 400 `PASSWORD_CONFIRM_WRONG`
  (400, not 401, so the studio does not read it as an expired session). An API key: 403
  `PASSWORD_CONFIRM_SESSION_ONLY` (keys are at most programmers and never reach these routes; this is a
  second line).
- **The password is never kept.** It is not stored, not returned, and not written to the operation log. The
  log entry (`user.update`, `super.member_updated`) keeps the old and the new role as before.
- **Other changes need no password**: survey access, permissions grid, access period, enable/disable,
  mobile access, feature overrides, or sending the role a member already has.
- **Studio.** Picking a new role opens `PasswordConfirmDialog` (components/neon/PasswordConfirmDialog.tsx):
  title "Change <name>'s role?", the member's email, old and new role, what the new role can do, what the
  change removes (per-option permissions, access period), and a password field. A wrong password keeps the
  pop-up open with the error; Cancel or Escape keeps the old role. Used on Users & permissions and on the
  super admin organization page. The mobile app's Team screen asks for the password in a card under the
  role switch.
- **Not covered:** roles set by the identity provider through SCIM, which is a machine connection with its
  own token and no person to type a password.

## Consequences

- Scripts that changed roles through `PATCH /api/users/:id` now need to send `currentPassword`; API keys
  cannot change roles at all (they never could, as keys are not admins).
- Repeated wrong passwords are limited by the route's normal request rate limit; they do not lock the
  admin's sign-in.
- Tests: apps/api/test/role-change-password.test.ts, super-admin.test.ts, e2e/tests/role-change-password.spec.ts.
