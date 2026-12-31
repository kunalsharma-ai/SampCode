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
