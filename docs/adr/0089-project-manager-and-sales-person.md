# ADR 0089: Project manager and sales person on client companies, used in Reports

- Status: Accepted (how a sales person is set: amended by ADR 0091, sales person is a choice in the role list)
- Date: 2026-12-31

## Context

The Reports section (ADR 0073) copied the filters of the tool Kunal used before, including Project manager and
Sales person, but SampCode had no such data, so both filters were shown disabled. Kunal (2026-12-31): "add column
to define project manager into respective client contact form so that it can chose into report section dropdown.
For sales person, need to define in to user and permission with page permission as well."

## Decision

- **Project manager** is a text field on client companies (Companies page, `Company.projectManager`). The form
  suggests the names of the organization's admins and programmers, but any name can be typed, because the project
  manager may sit outside SampCode. Reports offer every name saved on a client the member can see; the filter
  matches without case.
- **Sales person** is a flag on a member (`User.salesPerson`), set on Users & permissions with a "Sales person"
  tick under the member's role and on the add-member form. It is a flag, not a new role: a sales person signs in
  as an admin or programmer and what they may open is the usual per-option permission grid (ADR 0072). A
  "Sales person pages" button fills the grid with dashboard, surveys and analysis (Access), Companies (Access and
  Edit), invoices and Reports; ticking "Sales person" on a new programmer starts the grid there. Viewers and
  interviewers cannot be sales people; changing a sales person's role to either clears the flag.
- Client companies get a **Sales person** list (`Company.salesPersonId`) of the members marked as sales person
  (`GET /api/companies/people`, admins and programmers). The API refuses anyone else. A member unmarked later stays
  on the clients that already name them until the client is changed, and stays in the Reports filter for them.
- Reports: filters `projectManagers` (names) and `salesPeople` (member ids) on the Overall and Client reports, and
  optional columns Project Manager and Sales Person on the Overall, Client, Conversion and Clicks reports. Both are
  read from the project's client company. Projects with only a typed client name have neither.
- Audit: changing only the flag is recorded as `user.sales_person_update`; the flag is also in `user.create` and in
  the before/after of `user.update`.

## Consequences

- One project manager and one sales person per client; every project of that client reports under them. Per-project
  values would need fields on the project.
- A sales person sees every client's numbers that their grid and survey access allow; Reports are not limited to
  their own clients.
