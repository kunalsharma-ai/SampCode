# 0098 Countries of a survey as one short table, above the vendors

Date: 2027-01-01. Status: accepted (Kunal: countries added to a survey did not show below India on the vendor card,
and the Countries part was confusing; it must be easy, and added countries must show above).

## Context

A vendor card listed the countries of the vendor's offer. The offer is asked when the vendor is added (ADR 0086), so
a country added to the survey later was missing from the card, and while the offer had one line, respondents from the
later country were counted in it. The Countries panel (ADR 0061) showed a large block per country below the vendors.

## Decision

- **Countries come first** in Vendors & redirects, one line each: completes wanted, done, vendors, remove. A country is
  added by typing its name and pressing Enter. The vendors of a line unfold to tick who sends there and to set end links
  for that country. One link or a link per country is folded below the table.
- **Vendor cards list every survey country the vendor sends to**, with its own counts, also without a line in the offer.
  `GET /api/surveys/:id/vendor-stats` adds `target` (the country's target) and `fallbackCpi` per country. "Set CPI"
  opens the offer, filled in from the vendor's first line and the country's target; a CPI can be used for all countries.
- An all-countries line in an offer still stands for every country, as before.

## Consequences

- Cost and invoices are unchanged: an offer with a single line still prices every country until the others get a line.
- Countries are stored as in ADR 0061. Changes show at once and are saved one after another.
