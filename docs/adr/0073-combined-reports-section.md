# 0073. Reports section: combined reports across all surveys

Date: 2026-12-30 · Status: Accepted

(Numbers 0069 to 0072 are used by records still in review: complete vendors, invoicing, Share & vendors after publish, per-option permissions.)

## Context

Kunal asked (2026-12-30) for a Reports section in the left menu, right after Automation, that combines the
information of every survey run so far. He shared another tool's screens as the requirement reference: a
Reports group with Overall, Conversion, Client, Vendor and Clicks reports, and an Overall report with a date
range, filters (client, client's contact person, vendor, sample options, project manager, sales person,
project), a column picker (client name, vendor name, project ID, project name, clicks, gross clicks,
complete, revenue, payout, cost/revenue/profit per click, conversion ratio, rejection ratio) and a Run report
button. Until now SampCode only had per-survey analysis and the dashboard's totals.

## Decision

- **One engine, five reports.** `GET /api/business-reports/:kind` with `kind` = `overall` (one row per survey
  and sample source), `conversion` (one row per survey: the funnel), `client` (per client company), `vendor`
  (per vendor company) or `clicks` (per day). `GET /api/business-reports/options` lists the filter choices.
  The path is `business-reports` because `/api/reports/:id` already serves the per-survey saved reports.
- **What is counted.** Real interviews only (test links never count), started inside the date range. The
  days are the member's own days: the studio sends its IANA time zone and the API turns `from`/`to` into
  instants (`startOfDay`). Clicks = interviews (one per respondent id); gross clicks = clicks plus entries
  turned away before an interview existed (RedirectEvent without a response: closed vendor, duplicate,
  security). Complete = counted completes (completes rejected in review left out, as in automation and
  analysis). Rejected = quality fail + security reject + duplicate + completes rejected in review. Drop-off =
  in progress + partial. Ratios: conversion = complete / clicks, rejection = rejected / clicks, incidence =
  complete / (complete + terminate), plus drop-off ratio and average length of interview.
- **Money comes only from invoices.** SampCode has no CPI on projects or vendors. Revenue and payout come
  from the survey's invoice (ADR 0070): revenue per complete = the invoice amount before tax (fieldwork line +
  extra lines − discount) / completes billed; payout per complete = that vendor's cost per complete on the
  invoice. Cancelled invoices are left out. The collection is read with a raw `find` on `SurveyInvoice`, so
  this works whether or not invoicing is merged yet (no collection = no money). A survey without an invoice
  shows "—", never 0, and the report says why. Different currencies are not added up.
- **Filters mapped to SampCode data.** Client (project's client company, or the typed client name), client's
  contact person (contact name of the client company), vendor (vendor company, or the vendor name for
  vendors not added from Companies, plus "Survey link" for respondents without a vendor), sample option
  (project category B2B / B2C / Healthcare), project, survey, mode (online / phone / face to face), country
  and survey status. **Project manager and sales person are not tracked in SampCode**, so they are shown
  disabled with an (i) saying so instead of inventing values. Adding them needs two project fields first.
- **Scope and permissions.** Every query starts from `AccessService.surveys(user)` (tenant + assigned
  projects) and every raw aggregation matches `tenantId`. Admins, programmers and viewers can run reports
  (feature `reports`); downloads (`/export.csv`, `/export.xlsx`) need feature `exports` and, for limited
  programmers, the `data.export` permission. CSV cells that start with `= + - @` are prefixed against
  formula injection. The Excel file has the report sheet (header, rows, bold total row, number formats) and
  a Columns sheet explaining each column.
- **Studio.** A Reports group (FileBarChart icon) after Automation opens to the five reports and stays open
  on a report page; `/reports` opens the Overall report. The page (`components/BusinessReport.tsx`) has the
  PageHeader with an (i) card, report pills, a Filters panel with a date preset + dates, multi-pick filters,
  column chips (remove, Add column, Default columns; remembered per report in this browser), Run report,
  KPI tiles, a sortable table with a sticky total row, notes, and Excel/CSV downloads of exactly what is
  shown. Styles live in `app/reports.css`.

## Consequences

- Reports are computed on request from Response and RedirectEvent with indexed matches; a very large
  organization may want cached daily rollups later.
- Revenue, payout and profit appear once surveys are invoiced. If Kunal wants money before invoicing, a CPI
  on the survey (client price) and on each vendor (cost) is the next step.
- Project manager and sales person filters start working once projects record them.
