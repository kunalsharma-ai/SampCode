# 0061. Multi-country surveys: common or per-country links, vendors per country

Date: 2026-12-26 · Status: Accepted

## Context

Kunal asked (2026-12-26) for multi-country surveys: adding countries to a survey should not need special
redirect URLs, the user chooses whether the survey has one common URL or a different URL per country, and
after adding a country the user can add, edit or remove vendors from the existing vendor list.

SampCode already read a country from the link (`cc=`), stored it on the response and let vendors and the
survey override redirect links per country (`Vendor.countryRedirects`, `redirectDefaults.countries`, levels
`vendor_country` and `project_country`). There was no list of countries a survey runs in, and no way to say
which vendor sends to which country.

## Decision

- **Data.** `Survey.countries` (JSON, optional): `linkMode` (`COMMON` or `PER_COUNTRY`) and `list` of
  `{code, target, vendorIds}`. ISO 3166-1 alpha-2 codes, checked against the same country list as the
  Companies page. `target` is completes wanted in the country, shown against the real completes (it is not
  a quota). `GET/PUT /api/surveys/:id/countries` (edit roles for PUT); vendors must belong to the survey;
  deleted vendors drop out of the lists when read. Audited as `survey.countries`.
- **No special redirect links.** A vendor's end links work in every country. The studio offers, per vendor and
  country, "Same end links as all countries" or "Different end links for <country>", which writes the
  vendor's existing `countryRedirects[<code>]` (empty rows fall back to the common links).
- **Links.** `COMMON`: one link per vendor as before; the country comes from `cc=` when the vendor adds it,
  otherwise from the edge network's country header (`GEO_COUNTRY_HEADER`), when configured. `PER_COUNTRY`:
  `GET /api/surveys/:id/links` also returns, per country, the survey link (`?cc=XX`), the test link and the
  live and test link of each of the country's vendors, with `cc=XX` right after `vid=` (respondent id last).
- **Entry.** With countries set, a new live respondent whose country is known but not in the list
  (`country_not_in_survey:XX`), or whose vendor does not send to that country (`vendor_not_in_country:XX`), is
  screened out as `terminate`, so the vendor gets its terminate redirect. An unknown country is let in. Test
  links are never turned away, and respondents resuming an interview are not cut off. A survey without
  countries behaves exactly as before.
- **Studio.** A "Countries" panel in the Vendors & redirects tab: link mode, add country (starts with all the
  survey's vendors), target, remove country (asks first), and per country: add a vendor from the survey's
  vendors or from the company list (which adds it to the survey too), "End links", "Edit vendor" (the vendor
  editor) and "Remove" (from that country only). Share & manage › Vendor links groups links by country in
  `PER_COUNTRY` mode and reloads whenever the tab opens.

## Consequences

- Per-country targets are informational; a hard stop per country still needs a quota on a country question.
- Copying a survey (design only) does not copy its countries.
