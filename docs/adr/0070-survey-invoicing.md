# 0070. Survey invoicing: an Invoicing status after Closed and an invoice per survey

Date: 2026-12-30 · Status: Accepted

(Number 0069 is taken by the vendor complete details record on another branch.)

## Context

A survey ended at Closed. After fieldwork the team bills the client for the survey, and so far that happened
outside SampCode. Kunal asked (2026-12-30) for an invoice section for each survey after it is completed, a
status "Invoicing" after Closed, and whatever invoicing set-up options are needed.

## Decision

- **Status.** `SurveyStatus` gets `INVOICING`, after `CLOSED` (order Draft, Live, Hold, Closed, Invoicing).
  `POST /api/surveys/:id/status {status: "INVOICING"}` is only accepted from Closed (409 `SURVEY_NOT_CLOSED`
  otherwise); from Invoicing the survey can go back to Closed or be reopened (Live / Hold). The runtime
  treats Invoicing like Closed: only a Live survey takes respondents. Colour: violet (the theme has no violet
  token, so `survey-status.css` sets one for light and dark). All surveys and the dashboard filter and count it.
  A project shows `INVOICING` when every survey is Closed or Invoicing and at least one is Invoicing.
- **One invoice per survey.** New collection `SurveyInvoice` (unique `surveyId`; invoice number unique per
  organization, default `INV-<year>-<nnnn>`). Fields: status (Draft, Sent, Paid, Cancelled, with sent and
  paid dates), client company from Companies plus a free "bill to" text, PO number, currency (ISO code),
  billing per complete (completes billed x rate) or a fixed fee, extra lines (description, quantity, unit
  price; negative = credit), discount %, tax name and %, issue date, payment terms (due on receipt, net
  15/30/45/60, custom date; the due date follows from the terms), notes, and vendor payouts (vendor,
  completes, cost per complete, paid).
- **Totals are computed, never stored.** `invoiceTotals` in `@zapx/survey-schema` rounds each line to cents
  and gives subtotal, discount, tax, total, vendor cost, unpaid vendor cost and margin. The studio preview,
  the PDF and the Excel file all use it.
- **API.** `GET /api/surveys/:id/invoice` returns the saved invoice, or before the first save a proposal
  filled in from the survey (counted completes without tests, the project's client company, each vendor's
  completes). `PUT` saves it (admins and programmers; audited as `invoice.create` / `invoice.update`). An
  invoice can only be started once the survey is Closed or Invoicing, and saving the first one moves a
  Closed survey to Invoicing. A Paid or Cancelled invoice keeps its amounts: only its status can change
  (409 `INVOICE_LOCKED`). `GET .../invoice.pdf` (client copy, A4, made by a small built-in PDF writer with
  the standard Helvetica font, so no new dependency) and `GET .../invoice.xlsx` (invoice sheet plus a
  Vendor payouts sheet with margin).
- **Studio.** An Invoice tab on the survey, shown while it is Closed or Invoicing. Choosing Invoicing in the
  status list opens it. Buttons: Save, Mark as sent, Mark as paid, Cancel invoice, PDF, Excel.

## Consequences

- Vendor payouts and margin are internal: they are in the Excel file and the studio, not on the client PDF.
- The PDF writer prints Latin-1 text only (other characters become "?"); a client name in another script
  needs the Excel copy or a later font-embedding change.
- No separate finance list across surveys yet: the All surveys "Invoicing" filter is the work list. Invoice
  numbering, tax and currency are typed per invoice; there are no organization-wide invoice settings
  (company bank details, logo, default tax) yet. Notes can hold bank details meanwhile.
- The mobile app, automation rules and the CAPI app know the new status value but have no invoice screens.
