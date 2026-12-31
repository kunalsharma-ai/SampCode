# 0086. Vendor cards and per-vendor offers (CPI, completes, LOI, IR per country)

Date: 2026-12-31 · Status: Accepted

## Context

On a survey's Vendors & redirects tab the vendors were rows of a small table (name, status list, redirect
mode, Survey link / Edit / Delete). Kunal asked (2026-12-31, with screenshots of another tool as
inspiration) for:

1. One card per vendor with action buttons on top (security checks, the vendor's survey link, deactivate the
   vendor in the middle of fieldwork, move the card) and, below, the vendor's status on the survey, with a
   report showing only that vendor's data.
2. When a vendor is assigned, the survey details the vendor works to: target group, LOI, IR, and the CPI
   offered to the vendor and the completes wanted from each vendor, with the vendor and its contact person
   required. He asked whether to ask these at survey creation or at vendor addition.

## Decision

- **Asked at vendor addition, per vendor and per survey country.** CPI and completes differ by vendor, and
  vendors are added after launch (ADR 0071) into the survey's countries (ADR 0061), so the offer belongs to
  the vendor on the survey. No new survey-level fields: the add form fills in sensible defaults instead
  (the survey's main language; LOI, IR and target group another vendor was offered for that country; the
  country's target completes when no other vendor covers it yet). CPI is never copied.
- **Data.** `Vendor.offers` = `[{country, language, targetGroup, loi, ir, cpi, completes}]`
  (`@zapx/survey-schema` `vendorOfferRowSchema`, country `''` = all countries), `Vendor.contactPerson`,
  `Vendor.offerNotes`, `Vendor.sortOrder`. Shared helpers `offerTarget`, `offerRowFor`, `offerCost`,
  `vendorOfferGaps`.
- **Required.** The studio's Add button stays off until the contact person and every country's CPI and
  completes are filled in. The API stays lenient (integrations and older clients add vendors without an
  offer); for a vendor added from the Companies page it defaults the contact person to the company's
  contact. Built-in presets and the per-country "add from company list" in the Countries panel add a vendor
  without an offer; its card says "No offer yet" with a link to add it.
- **API.** `POST /api/projects/:id/vendors` and `PUT /api/vendors/:id` accept `contactPerson`, `offers`,
  `offerNotes` (omitted on update = kept). `PUT /api/vendors/:id/offer` edits the offer (audited
  `vendor.offer`). `PUT /api/projects/:id/vendors/order {ids}` saves the card order (audited
  `vendor.reorder`); new vendors go last. `GET /api/surveys/:id/vendor-stats` gives every vendor's live
  figures in card order; `GET /api/surveys/:id/vendor-stats/:vendorId` is one vendor's report (figures,
  last 14 days, newest 500 respondents). Both need the Vendors & distribution option (ADR 0072). Test
  responses are left out.
- **Card.** Toolbar: move up/down, edit offer, link settings (the existing vendor editor), security checks
  (selects the vendor in the Security checks card; it moves with that card if the card gets its own tab),
  copy live link, open test link, report, Hold/Resume, Close, Delete, fold. Body: completes against the
  offered completes with a progress bar, starts, terminates, quota full, quality/security, in progress,
  actual IR and median LOI against the offered ones, cost at the offered CPI, then a row per country.
  Figures refresh every 60 seconds. The Status list is replaced by the Hold/Resume and Close buttons
  (same API and confirmations, ADR 0067).
- **Money.** The invoice proposal (ADR 0070) now fills each vendor payout's CPI from the offer: completes
  are priced per country, and the payout line's CPI is the average (cost / completes, rounded to cents).
  Reports still show money only from saved invoices (ADR 0073).

## Consequences

- Vendor progress no longer depends on the survey-wide target alone; each vendor shows its own.
- A payout's average CPI can differ from the exact per-country cost by a few cents when countries have
  different CPIs; the team can correct it on the invoice before saving.
- The cards' "Cost at CPI" is what is owed at the offered prices, not an invoice.
