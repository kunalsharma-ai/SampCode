# 0069. Only vendors with complete details can be added to a survey

Date: 2026-12-30 · Status: Accepted

## Context

On a survey's Vendors & redirects tab, "+ Add vendor" opened the vendor editor filled from the Companies
page, and every vendor of the list was offered, even one saved with a name and vendor ID only. Kunal asked
(2026-12-30) that a vendor's details be collected once, when it is registered under Companies; that adding
it to a survey only shows those details; that a vendor whose details are incomplete is not offered; and
that each added vendor gets its own unique survey link, shown after adding.

## Decision

- **What complete means** (`vendorCompanyGaps` in `packages/survey-schema/src/contact.ts`, shared by the
  studio and the API): every field the Companies form requires (company name, contact person, email,
  country, phone valid for that country), any optional field that is filled must be valid (website,
  respondent ID variable), a valid vendor ID, and the **Complete, Terminate, Quota full and Security reject**
  end links (`VENDOR_REQUIRED_LINKS`). The other outcomes fall back to these (quality fail, partial and
  technical error to Terminate, duplicate to Security reject), so they stay optional.
- **Registration.** The Companies form now requires those four end links when Vendor is ticked. Vendors
  saved before this rule (or through the API, which still accepts a name and vendor ID for integrations)
  show an "Incomplete" tag in the list, with what is missing on hover. `/companies?edit=<id>` opens one.
- **Adding to a survey.** The picker offers only complete vendors that the survey does not have yet.
  Incomplete ones are named under it with what they lack and a link to complete them. Choosing a vendor
  shows its registered details read-only; "+ Add <vendor> to this survey" adds it as registered (no
  editor). The Countries panel's company list follows the same rule. `POST /api/projects/:id/vendors` with a
  `companyId` answers 422 naming the missing details when the company is incomplete. Built-in presets
  (Sampledge, SampTrek) are unchanged.
- **Unique link.** Right after adding, the tab shows the vendor's live and test link; each vendor row has
  a "Survey link" button for it later. Links were already unique per vendor: the survey id plus the vendor
  ID (`vid=`), which is unique within the survey and never reused after a delete (ADR 0067), ending with the
  vendor's respondent id variable.

## Consequences

- An organization whose vendors were saved with only a name and vendor ID must complete them on the
  Companies page before adding them to new surveys. Vendors already on surveys are not affected.
- Because a vendor now always carries its own Terminate link, the survey's redirect defaults only fill
  outcomes the vendor leaves empty.
