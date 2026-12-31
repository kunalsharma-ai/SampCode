# ADR 0091: "Sales person" as a role on Users & permissions

- Status: Accepted
- Date: 2026-12-31
- Amends: ADR 0089 (how a sales person is set), ADR 0076 (what counts as a role change)

## Context

ADR 0089 marked a sales person with a "Sales person" tick under the role, plus a "Sales person pages" button over
the permission grid. Kunal (2026-12-31) could not see where to add a sales person: "add into drop down list and
remove sales person button from below. just make the preselected now in below which is editable if selected as
sales."

## Decision

- The role lists on Users & permissions (the "Add a team member" form and each member's row) offer **sales
  person** next to admin and programmer (and viewer and interviewer on a member's row). The tick is gone.
- Storage and API are unchanged: a sales person is still `role: PROGRAMMER` with `salesPerson: true`. This is the
  least risky way: sign-in, the permission guard, API keys, plan seats, SCIM and every `role` check keep working,
  and members ticked before this change show as "sales person" with no data migration.
- Picking sales person on the add form ticks the sales person pages in the grid below (dashboard, surveys and
  analysis to look at, Companies with Edit, invoices and Reports). Every cell can still change before adding.
- Changing a member to sales person sets their grid to the sales person pages; changing a sales person to
  programmer keeps their grid. "Sales person pages" stays only inside a sales person's own Permissions editor.
- Administrators ticked as sales person before this change show as **admin (sales person)**; that choice is listed
  only for them. Picking "admin" clears the flag.
- Because sales person is now a role, changing `salesPerson` through `PATCH /api/users/:id` needs the admin's
  `currentPassword`, like a role change (ADR 0076). Sending the value a member already has is no change.
- The mobile Team screen offers the same Sales person role (it sends the sales person pages as `access`).
- Audit: a role change that also changes `salesPerson` is `user.update`; a change of only the flag stays
  `user.sales_person_update`.

## Consequences

- Clients of the API that set `salesPerson` alone must now send `currentPassword`.
- A new sales person is always a programmer; an admin cannot be made a sales person from the studio any more.
