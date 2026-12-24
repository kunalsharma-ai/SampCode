# 0053. One company list (client, vendor or both) and client survey title and footer

Date: 2026-12-24 · Status: Accepted

## Context

GitHub issues #134 and #135 (2026-12-24):

- #134: every field of the Companies form needs validation (email, numeric phone…), the country is a list, the
  separate Clients and Vendors tabs become one list where each company is ticked as client, vendor or both
  (ticking vendor asks for the redirect links), and each row shows its type as a tag.
- #135: every published survey has a title and a footer. The defaults are asked when a client is added, shown
  (and editable) when a survey is created; the footer can be changed or removed, the title is mandatory.

## Decision

- **Company kind `BOTH`.** `CompanyKind` gains `BOTH` (ADR 0050 had CLIENT and VENDOR). `GET /api/companies?kind=CLIENT`
  lists CLIENT and BOTH, `?kind=VENDOR` lists VENDOR and BOTH; projects accept a BOTH company as client and as
  vendor. Names are unique across the whole list; vendor IDs across vendors. `PUT /api/companies/:id` may change
  `kind`; vendor fields (code, uidParam, links) are cleared when a company stops being a vendor, client fields
  (survey title and footer) when it stops being a client.
- **Validation.** Shared checks in `packages/survey-schema/src/contact.ts`: website, vendor ID, respondent id
  variable and redirect links join the name/contact/email/country/phone checks. The form requires name, contact,
  email, country and phone for every company (vendors too) and the vendor ID for vendors; the API still needs only
  the name (and vendor ID) so integrations that know little keep working, but checks the format of all it gets.
- **Survey title and footer.** `Company.surveyTitle` and `surveyFooter` (clients). New survey: theme `headerText`
  = typed `title` → title of a copied design → client default → survey name; `footerText` = typed `footer` ('' =
  none) → copied design → client default. `GET /api/projects/:projectId/survey-defaults` gives the Create survey
  dialog the client's defaults. Publishing fills an empty `headerText` with the survey name, so every published
  survey has a title; the Design tab marks it required.

## Consequences

- Existing companies keep their kind. Existing surveys without a title get the survey name on their next publish.
- The project page "Add a client/vendor" links open the new-company form ticked as client or vendor.
