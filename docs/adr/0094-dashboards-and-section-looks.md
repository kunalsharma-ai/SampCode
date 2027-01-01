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
