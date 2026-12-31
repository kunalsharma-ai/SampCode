# 0082. Report columns follow the filters

Date: 2026-12-31 · Status: Accepted (extends ADR 0073)

## Context

Kunal (2026-12-31), on the Reports page with Vendor = "Survey link (no vendor)" and Sample options = B2C: in every
report, when a filter at the top changes (vendor, client, project, sample option…), the Columns row should change to
the columns that fit that selection, and Run report should then show matching results. With nothing picked, the
default columns are fine.

## Decision

- **Rules per report and filter.** `FILTER_COLUMNS` in `business-reports.service.ts` lists, for each report, the
  columns a picked filter adds and drops. The rules are sent with `GET /api/business-reports/options`
  (`kinds[].filterColumns`). `vendors:direct` applies when the only vendor picked is "Survey link (no vendor)": those
  rows have no vendor, so vendor ID, VID and payout would always be empty.
- **How rules combine.** The row is rebuilt from the member's usual columns (their last pick with no filter on, else
  the defaults) whenever a filter pick changes. Every picked filter's rule applies; an added column wins over a dropped
  one. Added text columns go after the last text column, numbers at the end, in the report's own column order.
- **Manual changes still work.** Columns can be added or removed by hand after the row followed the filters. A change
  made while filters are on lasts until the filters change; a change made with no filter on becomes the member's usual
  columns (saved in the browser as before). Clearing the filters brings the usual columns back; "Default columns"
  resets the usual columns to the report's defaults.
- **Run report.** The result shows "Settings changed: run the report again" whenever the columns, dates or filters
  differ from the last run (filters were not compared before).
- **No new data.** Rules only use columns the reports already have. No money before invoicing, no project manager or
  sales person (still not tracked, ADR 0073).

| Report     | Filter picked             | Adds                                                                                      | Drops                                            |
| ---------- | ------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Overall    | Client                    | Contact person, Survey name, Survey status, Profit, Incidence                             | Cost per click                                   |
| Overall    | Client's contact person   | Contact person, Survey name                                                               |                                                  |
| Overall    | Vendor                    | Vendor ID, Survey name, Complete…Drop-off, Incidence                                      | Revenue, Revenue per click, Profit per click     |
| Overall    | Vendor = Survey link only | Survey name, Complete…Drop-off, Incidence                                                 | Vendor ID, Payout, Cost/Profit per click         |
| Overall    | Sample options            | Sample option, Survey name, Incidence                                                     |                                                  |
| Overall    | Project                   | Survey name, Survey status, Complete, Terminate, Quota full, Drop-off, Incidence, Avg LOI |                                                  |
| Client     | Client                    | Contact person, Surveys, Complete, Rejection ratio                                        |                                                  |
| Client     | Contact person            | Contact person, Surveys                                                                   |                                                  |
| Client     | Project                   | Surveys, Complete, Terminate, Quota full, Incidence, Avg LOI                              |                                                  |
| Client     | Project category          | Surveys, Complete, Incidence                                                              |                                                  |
| Vendor     | Vendor                    | Surveys, Complete…Drop-off, Rejection ratio, Incidence                                    | Revenue, Revenue per click                       |
| Vendor     | Vendor = Survey link only | Surveys, Complete…Drop-off, Rejection ratio, Incidence                                    | Vendor ID, Payout, Profit, Cost/Profit per click |
| Vendor     | Project                   | Surveys, Complete, Terminate, Quota full, Incidence, Avg LOI                              |                                                  |
| Conversion | Project                   | Survey name, Finished                                                                     |                                                  |
| Conversion | Vendor                    |                                                                                           | Revenue                                          |
| Conversion | Vendor = Survey link only |                                                                                           | VID, Vendor ID, Payout                           |
| Conversion | Response status           | Conversion status, Finished, Quality score                                                |                                                  |
| Conversion | Conversion status         | Conversion status, Finished                                                               |                                                  |
| Conversion | Country                   | Country                                                                                   |                                                  |
| Clicks     | Project                   | Survey name, Started                                                                      |                                                  |
| Clicks     | Vendor / Survey link only | as Conversion                                                                             | as Conversion                                    |
| Clicks     | Response status           | Started, Finished, Quality score                                                          |                                                  |
| Clicks     | Country                   | Country                                                                                   |                                                  |

## Consequences

- The studio keeps a copy of `syncColumns` (BusinessReport.tsx); the two must stay alike. The API copy is unit tested
  (`test/business-reports-columns.test.ts`), the studio one by the reports e2e spec.
- Changing a mapping is a one-line edit of `FILTER_COLUMNS`.
