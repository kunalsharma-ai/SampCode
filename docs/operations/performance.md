# Performance (2026-12-31 audit)

How SampCode was measured, what was slow, what changed, and how to check it again. Numbers are from one
cloud container (no GPU), so compare runs on the same machine rather than with these figures.

## Test data

A realistic large organization: 40 projects, 120 surveys (60 published), one live survey with 300 questions
on 60 pages (single, multi, numeric, open and grid questions) and 40,000 responses with all answers,
300 responses on each other published survey (57,700 responses, about 380 MB in MongoDB), and a 300-question
draft for the JSON and Programmer (XML) editors.

## Method

- **API**: median of three calls per endpoint, warm database, against the API directly.
- **Pages**: Playwright with Chromium, browser cache cleared before each page, two profiles: a normal laptop,
  and a slower one (4x CPU slowdown, 20 Mbit/s, 40 ms latency). Recorded per page: time until the network
  is quiet ("ready"), LCP, CLS, JavaScript downloaded (gzip), API calls and duplicate calls.
- **Editors**: 44 keys typed at the end of the 300-question JSON and XML texts; Event Timing gives the
  key-press duration and the script time per key. A plain search box gives the baseline.

## Findings and fixes

| Problem found                                                                                                                                                                      | Fix                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fieldwork strip (every tab of a live survey, every minute): 1.8 s, up to 3.5 s. Every response row read through Prisma, plus a quadratic list copy in `quality-core` `fieldwork()` | One grouped MongoDB pass feeding the same pure `fieldwork()`; copy removed                                                                                                                                   |
| Analysis variables: 2.3 s, read every answer of every complete only to list variables                                                                                              | Answers read only when the survey has calculated variables                                                                                                                                                   |
| Vendor stats: 1.3 s, 20,000 rows sorted in memory                                                                                                                                  | Lengths grouped in MongoDB, index order                                                                                                                                                                      |
| Dashboard: 0.5 to 0.9 s, nine counts each reading every response of the organization                                                                                               | One grouped pass                                                                                                                                                                                             |
| Survey lists sorted by last modified or responses: every survey and every count read for one page                                                                                  | Light list sorted, only the shown page read, counts from an index                                                                                                                                            |
| Prisma `groupBy` sends `$expr` matches that MongoDB can't answer from an index                                                                                                     | Hot counts use `aggregateRaw` with a plain `$match` (always with `tenantId`) and the index `Response(surveyId, isTest, status, startedAt, tenantId)`; newest-first lists use `Response(surveyId, startedAt)` |
| Create survey imported the JSON tab's checker from `JsonEditor`, which put CodeMirror on every page                                                                                | Checker moved to `lib/surveyJson.ts`                                                                                                                                                                         |
| Survey page downloaded every tab's code (editors, analysis, design, fieldwork)                                                                                                     | Tab contents load with `next/dynamic`, fetched on tab hover or focus, at once for a `?tab=` link, and on idle for the other tabs                                                                             |
| XML tab: the whole survey was read and checked on every key (about 35 ms per key at 300 questions, 100 ms on a slower laptop); the gutter linter checked it again                  | Check runs after a 250 ms pause and is shared with the linter; Apply always checks the current text                                                                                                          |
| Code editor copied the whole document twice per key                                                                                                                                | Once                                                                                                                                                                                                         |
| Same GET sent two or three times as a page opens (links, countries, phone state)                                                                                                   | `lib/api.ts` shares a GET while it is in flight (no caching; any change clears it)                                                                                                                           |
| Layout jumps: breadcrumbs appeared after the member loaded (20 px on every page); dashboard start panel and next steps, report filters and analysis grew after loading             | Breadcrumbs shown at once; same-size placeholders                                                                                                                                                            |
| Notification bell and vendor cards polled in hidden browser tabs                                                                                                                   | Paused while hidden                                                                                                                                                                                          |

## Results

API (40,000-response survey), before → after: fieldwork 1,807 → 228 ms; analysis variables 2,282 → 309 ms;
vendor stats 1,318 → 104 ms; dashboard 514 → 190 ms; All surveys (last modified) 244 → 37 ms, by
responses 382 → 79 ms; responses list 418 → 35 ms; survey detail 124 → 59 ms.

Pages: JavaScript per page 422-445 KB → 281-304 KB (gzip); survey page 639 KB → 431-502 KB (by tab).
Big live survey ready in 1.3-1.7 s instead of 2.7-4.6 s (normal laptop) and 2.3-3.3 s instead of 3.8-5.3 s
(slow laptop). CLS: dashboard 0.18 → 0.003, Reports 0.146 → 0.001, Support 0.150 → 0.001,
analysis tab 0.142 → 0.001. XML editor script time per key on the slow laptop: worst 90-100 ms → 50 ms.

## Still open

- Analysis frequencies of every question on 28,000 completes read all answers (about 0.2-0.8 s); a
  projection of only the chosen questions' answers would need raw queries.
- Users & permissions: CLS 0.07 while the member list loads (under the 0.1 target).
- Quality tab: CLS 0.045 while the review queue loads.
- The JSON tab still checks the whole text when typing pauses (CodeMirror linter, 400 ms delay).
- Headless Chromium has no GPU, so INP figures here include slow software painting; real browsers paint faster.
