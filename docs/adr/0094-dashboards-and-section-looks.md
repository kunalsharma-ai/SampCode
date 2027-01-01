# 0094: At-a-glance, survey and company dashboards; section looks (round 2 redesign)

Date: 2026-12-31 · Status: accepted

## Context

Kunal's round 2 brief asked for a dashboard that shows the whole status at a glance, a dashboard when a survey
opens, a clickable dashboard per client or vendor company, a distinct look for every section, zero overlaps,
and less lag. Rules kept: visual change only, no feature removed, real data only, no new libraries.

## Decision

- `GET /api/dashboard` gains `glance`: live surveys' progress to target, what needs attention (completes waiting
  for review, live surveys with no answers, surveys at 90 % of target, on hold, never launched), companies,
  automation rules, phone call cases and calls, completes this month, this week against last week, and a
  timeline from the audit log (whitelisted survey and company actions only). Organization-wide parts are null
  for viewers and for programmers whose permissions do not open that page (ADR 0072).
- `GET /api/dashboard/surveys/:id` (option Surveys) and `GET /api/dashboard/companies/:id` (option Companies,
  admins and programmers): trend, answers per question, vendors, countries, invitations, activity; company
  profile (no end links, secrets or security settings), its surveys as client and as vendor.
- Studio: "At a glance" card (dashboard Customize can hide it), an Overview tab that a published survey opens on,
  and `/companies/[id]` reached by clicking a company name. `premium.css` adds rounder surfaces, section headers
  with their own colour, pattern, mark and one plain line, motion that respects reduced-motion, and the audit's
  overlap fixes. The SampCode mark loader shows only while a survey page loads; elsewhere skeletons.
- Performance: 18 survey tabs are loaded with `next/dynamic` when first opened.

## Consequences

Every number on the new screens is counted from stored data; test answers are never counted.
Tests: apps/api/test/dashboard.test.ts.

## Addendum (2026-12-31, later): showcase looks

Kunal asked for a bolder, animated, never-seen-before look on the published survey page, the At a glance card and the
company pages, with the client and vendor pages looking completely different. All of it is CSS in
`apps/studio/app/showcase.css` (loaded after premium.css) plus two class hooks: `.au-cd kind-<client|vendor|both>` on the
company dashboard and a "Survey dashboard" heading on the Overview banner instead of repeating the survey name.

- Survey page "Pulse deck": dark lit stage with an orbiting colour edge, link bar as a boarding pass, coloured fieldwork
  tiles, journey-track steps, glowing tab dock.
- Dashboard "Pulse board": gradient header band with a heartbeat line, tinted pods, striped moving bars; workspace tile
  arrows sit in their own grid column (they touched long titles before).
- Client "Spotlight" (warm, round, ring of light, 3D tilt cards) vs vendor "Supply line" (dark control-panel hero, scan
  grid, square-cut cards, segmented meters, survey pipeline).
- Motion only animates pseudo-elements, colours and background positions on containers (never transform/filter on
  anything that can hold a pop-up) and stops under reduced motion or the theme's motion "off".

## Addendum: research command centre (dashboard master prompt)

The default dashboard is now a command centre (`components/neon/DashCommand.tsx`, `app/command.css`): slim header
(greeting, date, live and attention signals, New survey, Customize), a compact quick-action bar (AI action only when
AI is configured), a performance band (6 real numbers with count-up, status mix bar), survey activity with a
7/14/30-day switch (client-side slice of the existing 30-day trend), needs attention, recent surveys and a timeline.
Every older card stays in `DASHBOARD_CARDS` with `hidden: true` and comes back under Customize; `clean()` now keeps
`hidden: false` for a default-off card. Shell: calmer menu (no tinted icon tiles, glowing active bar), floating top bar
(survey sticky tabs moved to 84 px). App-wide motion: press scale on buttons, focus glow, row hover, pop-up arrival,
per-section panel edges and a light line under section headers.

## Addendum: Night Ops (2027-01-01)

Kunal found the command-centre screenshots weak and picked direction A, "Night Ops", from a two-direction prototype.
`app/night.css`: the dashboard page (`.nx-app.nx-night`, set by the shell on `/` only) is a dark control room in every
theme, and the top bar is dark glass with a circling edge of light on every page. Both work by giving those areas the
dark theme's own tokens (and the legacy aliases), so existing components inside stay readable without changes.
The band gains an orbit ring: responses started in the last 7 days in the middle and live field progress
(`glance.field`) as the ring. Same data as before; no feature or process changed. On wide screens the default layout
stacks Needs attention and the timeline beside Survey activity, with the surveys list full width.

## Addendum (2027-01-01): new page layouts and fonts

Kunal, after PR #251: "you did nothing just make light theme to dark". He chose "Build all three" from a layout
prototype. These are layout changes, and every control stays:

- **All surveys, board view (default).** A spotlight shows the live survey on the page that is furthest towards its
  target. Below it are three columns: Live & on hold, Drafts, Closed & invoicing. Each card has the same status
  switch, publish information, copy and open link buttons, Edit, Copy and Archive as the old row. Columns ticked
  under Customize show on the cards. The list (the old table) is a second view. The choice is kept per user in
  localStorage (`lib/viewChoice.ts`).
- **Companies, profiles view (default).** A roster sits on the left, with search. The selected company gets a big
  profile on the right: logo, type, Dashboard, Edit and Remove. Its survey numbers and survey list come from
  `/api/dashboard/companies/:id` and are hidden if that call fails. The add and edit form opens on the right. The
  table is a second view.
- **Survey page, cockpit.** One dark stage holds the name, status, actions, link bar and fieldwork numbers. The tabs
  move into a side rail: names show above 1400 px, icons only (with hover names) from 901 to 1400 px, and one row
  of tabs at 900 px and below.
- **Fonts.** Kunal: "font must not be AI font". The app now uses Bricolage Grotesque for headings and big figures and
  Instrument Sans for text. Both are OFL-1.1 and self-hosted in `public/fonts` (woff2 files taken from the
  @fontsource-variable packages; no runtime dependency).
- The e2e config starts specs with the surveys list view chosen (`e2e/list-view.storage.json`).
  `page-layouts.spec.ts` covers the board, the profiles and the rail.

## Addendum (2027-01-01, evening): one professional look

Kunal: the platform had a different theme on every page, the font still looked machine-made, and the tool will be
sold. He wants one consistent, soft, professional look that a first-time user understands at a glance. He chose
"Yes, apply everywhere" on a three-screen prototype. Features, processes and data are unchanged.

- **One theme.** A new quantum preset `sampcode-pro` (off-white page, white cards, slate text, one calm blue) is the
  default, in light mode. Saved appearances carry `look: 2`; an older saved appearance drops its preset, mode and
  colours once, so every existing user moves to the new look. Every other theme stays selectable.
- **One font.** IBM Plex Sans and IBM Plex Mono (OFL-1.1, self-hosted woff2 from @fontsource; no runtime
  dependency). Bricolage Grotesque and Instrument Sans are removed.
- **One set of styles.** `app/pro.css` loads last: white menu and top bar, plain page headers, soft cards, solid
  primary buttons, one table style (sticky header, aligned numbers, hairline rows). `showcase.css` and `open.css`
  are no longer loaded, and the night tokens only apply to the Night Ops dashboard look. The dashboard looks are
  now Standard (default), Night Ops and Daylight.
- **Tables.** `lib/useTable.ts` and `components/table/TableTools.tsx` give a table a toolbar (search, filters
  built from the real values, a From/To date calendar, Clear, a live count) and headings that sort on click
  (numbers and dates sort as such, empty cells last). They work on the rows the page already has, so they add no
  server work. Used on Companies (table view), Users & permissions, Support tickets, API keys, Export jobs, the
  email delivery log and the super admin lists. All surveys' headings use the server's own sort orders; the
  dashboard's survey list sorts on click.
- **Graphs.** Trend lines are smooth (monotone, so they never dip below zero) and draw in; rings, donut slices and
  bars sweep in; hovering shows dots on the line. It is all CSS that runs once when a chart appears, with no
  library and no timers, and it stops under reduced motion or Motion off.
- **Next step.** The Standard dashboard opens with a "Your next step" card: the most recently edited unfinished
  survey, its five stages and one button to the tab that comes next (same rule as NextSteps). With no open
  survey it offers New survey, or nothing for members who cannot create. The isometric picture is inline SVG.
