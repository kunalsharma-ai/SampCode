# Access control, API keys and the audit log (Milestone 6)

## Roles and project access

| Role        | Can do                                                    | Projects                                |
| ----------- | --------------------------------------------------------- | --------------------------------------- |
| Admin       | Everything, including team, settings, webhooks, audit log | All                                     |
| Programmer  | Build, publish, review quality, manage own API keys       | All, or only assigned (Settings → Team) |
| Viewer      | Only the survey status dashboard (ADR 0080)               | Only the surveys ticked for them        |
| Interviewer | Only the CAPI app, for surveys assigned to them           | None in the studio                      |

- **Viewers (ADR 0080).** Outside people, such as a client, who only check survey status. Users & permissions
  asks for their email (the sign-in), the surveys they may see (every survey listed with its status) and an access
  period; there is no permissions grid for them. They reach only `GET /api/viewer/surveys` (status and counts per
  survey) and their own account routes; every other route answers 403 `VIEWER_STATUS_ONLY`. Read-only API keys of
  programmers and administrators are not affected.
- **Assigned projects.** Set a programmer to "Assigned projects" in Settings → Team, then
  add them on each project page under Project access. They see nothing else: other projects,
  their surveys, vendors, logs, data and exports answer 404.
- A scoped member who creates a project is added to it automatically.
- Role and access changes apply to the member's next request (no need to sign out).
- Admins cannot remove their own admin role.
- Changing a role is confirmed twice (ADR 0076): a pop-up names the member, the old and the new role, and asks
  for the admin's own current password. The API refuses a role change without it (400
  `PASSWORD_CONFIRM_REQUIRED` / `PASSWORD_CONFIRM_WRONG`) and never accepts one through an API key. The same
  applies to role and super admin changes in the super admin console.

API: `GET/POST /api/projects/:id/members`, `DELETE /api/projects/:id/members/:userId`,
`PATCH /api/users/:id` with `{ role?, projectScope?, currentPassword? }` (`currentPassword` is needed when `role` changes).

## API keys

For scripts and integrations. Create one in Settings → API keys (programmers: the "API keys" link in
the header). The key is shown once:

```
zapx_3f9a0c1b2d4e_Xr8w...32 characters...
```

Use it as a bearer token against the same API the studio uses:

```bash
curl -H "Authorization: Bearer $ZAPX_KEY" https://zapx.example.com/api/projects
curl -H "Authorization: Bearer $ZAPX_KEY" "https://zapx.example.com/api/surveys/$SURVEY/export?format=csv" -o data.csv
```

Rules:

- A key acts as the member who created it and sees the same projects.
- Its role is programmer or viewer; the effective role is the lower of the key's and the creator's
  current role. Admin-only endpoints (team, settings, webhooks, audit log) never accept a key.
- Keys cannot manage keys. They can expire (30 days, 90 days, 1 year or never) and are revoked at once.
- Changes made with a key appear in the audit log under the creator, marked "via API key".
- SampCode stores only a SHA-256 hash of the secret part. A lost key cannot be recovered; create a new one.

API: `GET/POST /api/api-keys`, `DELETE /api/api-keys/:id` (revoke).

## Operation log (audit log)

Settings → Operation log (admins). Called "Audit log" until 2026-12-30; the page is still at
`/settings/audit` and the API and event names are unchanged. Every change in the organization, newest first: projects, surveys,
publishing, vendors, links, exports, QA runs, change sets, quality decisions, CAPI assignments and
syncs, members, project access, API keys, webhooks and settings.

- Filter by action (or a group such as `webhook.*`), entity type, member and time range.
- "Download CSV" exports up to 50,000 matching events (time, member, action, entity, details as
  JSON); spreadsheet formulas in values are neutralized. The export itself is audited.
- Audit events cannot be edited or deleted through SampCode.

## Users & permissions and archived surveys

- Users & permissions (admins) has its own entry in the left menu, directly above Settings
  (`/settings/users`, since 2026-12-30; before that it was a Settings tab).
- An archived survey cannot be opened or viewed until it is restored: every API call for it answers 409
  `SURVEY_ARCHIVED` (except archive, restore and permanent delete), and search leaves it out (ADR 0078 addendum).
- Settings → Archived surveys (`/settings/archived`, everyone but interviewers) lists archived surveys,
  just before Operation log. All surveys has no Archived tab. Only a **Draft or Closed** survey can be
  archived, after a confirmation (`POST /api/surveys/:id/archive` answers 409 for Live or Hold);
  only an **admin** restores one, entering their own current password (ADR 0078):
  `POST /api/surveys/:id/restore` with `{ currentPassword }` (403 for other roles, 400 when missing or wrong).
- A survey that was only ever a draft (never published, so never launched in any market, and no real
  responses) can be **deleted permanently** from that list, after a warning:
  `DELETE /api/surveys/:id/permanent` with `{ currentPassword }`, admins only (archived surveys only; 409 otherwise). The survey and everything
  stored for it, test answers included, are removed; the operation log keeps `survey.delete_permanent`
  with the survey's name.

API: `GET /api/audit?action=&entityType=&entityId=&actorId=&from=&to=&after=&take=`,
`GET /api/audit/actions`, `GET /api/audit/export.csv`, `GET /api/audit/security`.
