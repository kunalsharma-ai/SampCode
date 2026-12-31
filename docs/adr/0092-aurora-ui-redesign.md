# ADR 0092: Aurora UI redesign (visual only)

- Status: Accepted
- Date: 2026-12-31
- Amends: ADR 0047 (theme presets), docs/design/quantum-design-system.md

## Context

Kunal (2026-12-31) asked for a complete UI/UX transformation of SampCode: multicolour theme presets with light
and dark modes and a custom accent, a cleaner header and sidebar, a richer dashboard, its own look per section,
an animated SampCode logo, a short cinematic welcome after sign-in, richer sign-in and sign-up pages, 3D-style
graphics and smooth transitions, with no overlapping text on any screen size. He added: **"fix UI only, do not
change any features or process"**.

## Decision

The redesign is a visual layer on the existing Quantum theme engine. No feature, workflow, permission, API
behaviour or data structure changes. It ships as stacked pull requests, one per phase.

- **Phase 2, design system.** Eight signature themes in `@zapx/quantum` (Midnight Aurora, Oceanic Glass,
  Sunset Fusion, Emerald Luxe, Cyber Neon, Royal Purple, Arctic Minimal, Cosmic Dark), each with a light and a
  dark scheme; seven are new presets, Sunset Fusion already existed. Older presets stay, so stored settings keep
  working. Presets may carry a fourth `glow` colour; the engine adds `--q-accent-4`, `--q-mesh-4` and
  `--q-aurora` (a multicolour sweep for decoration only, solid in high contrast). The default theme is now
  Midnight Aurora (members and organizations who chose a theme keep theirs). Contrast is still enforced by the
  engine for every preset (unit tests). `Appearance.intro` (stored only when `false`) is the "welcome
  animation" switch. `apps/studio/app/aurora.css`, loaded last, holds type scale, radii, elevation, backdrop
  light, button/input/table refinements, overlay and page entrance animation and the theme cross-fade. Each area
  has its own decorative colour pair (`data-section` on the shell, `lib/sections.ts`), mixed with the active
  theme and never used behind text. The top bar colour button also offers the eight signature themes.
- **Phase 3, shell and dashboard.** The left menu keeps every entry and its order, now in labelled groups
  (Workspace, Fieldwork & insight, Administration, Help) that fold (remembered per user in this browser; the group
  with the open page never folds). Each entry has an icon tile in its own area colours; the open page gets a tinted
  pill, a glowing edge and a filled tile. The top bar keeps only search, new survey, colours, notifications and
  profile; the colour button is icon-only; the brand shows in the top bar when the menu is hidden or on phones.
  The dashboard opens with a greeting for the time of day, the date and a summary made only of the dashboard's
  real numbers; the welcome banner gets a 3D scene (`components/neon/Scene3D.tsx`, theme-coloured SVG) behind the
  copilot robot and its feature chips wrap so they never overlap; KPI tiles get glass, light and 3D icon blocks.
- **Phase 4, sign-in, brand motion and welcome.** Sign-in, sign-up, forgot and reset password share a new frame:
  animated logo, "Write. Run. Ship." story with what each step means in SampCode, a 3D scene, and a toolbar
  with light/dark, the signature themes and a Help panel (sign-in questions from `lib/supportFaq.ts`). Same
  fields, calls and redirects. Fields show red (icon + reason) or green (tick); wrong credentials turn both red
  with a shake; sign-up shows a strength bar and a "Type it again" repeat check (checked in the browser only;
  the server keeps its rules); success turns the button green before the page changes. `AnimatedMark`
  (inline brand mark with moving parts) and `BrandLoader` (full-screen, for a page that is genuinely waiting).
  It is not mounted as a root `loading.tsx`: that boundary made Next stream each page separately, and a click
  during load could leave a hidden second copy of the page behind. The sign-in form is likewise sent without a Suspense boundary (its `?next=` and `?sso_error=` are read in the browser).
  `WelcomeIntro`: about 5 s after a sign-in (flag in sessionStorage set by the sign-in form), Skip intro /
  Escape / Enter, switch in Application view settings, calm 1.6 s version for reduced motion, never in
  automated browsers (`navigator.webdriver` or headless) so e2e tests are not covered. e2e sign-up steps fill "Type it again".
- **Phase 5, every section.** Page headers, tabs and empty states take each area's colours (left light ribbon,
  3D icon tile, floating orb, lit selected tab, glossy orb above empty messages). Areas get their own treatment
  through `data-section` only: Reports (analysis) a data ribbon on panels and zebra tables, surveys a row edge on
  hover, Companies and Question bank a corner light, Settings/Account/Users calmer panels for clarity, Automation a
  dashed flow line, Fieldwork calls a live pulse. Support Assistance > FAQ opens as a help centre: "How can we
  help?" with a 3D scene and four quick ways in (Start here, Screen guides, Account help, Talk to us) that use the
  existing area filter and chat; content stays in `lib/supportFaq.ts`.

## Consequences

- One central theme system: every colour still comes from the theme engine's tokens; no page has its own palette.
- Motion respects the Animation setting (system/full/subtle/off) and the operating system's reduce-motion.
- The quantum e2e and unit tests now expect Midnight Aurora as the default theme.

## Concept A: ease of use (2026-12-31, later)

Kunal found the site complicated for non-programmers and chose prototype Concept A. Added on top, wording and layout only, nothing removed:

- Light page colours by default (`DEFAULT_APPEARANCE.mode = 'light'`); every theme and Dark stay one click away and the saved choice wins.
- Dashboard: a "What would you like to do today?" hero (greeting inside it) with task tiles that open existing pages; each tile shows only when the person's menu has that page (`menuHrefs`). "Your surveys, and what to do next" lists the latest four surveys with five stages taken only from status, publish state and response count. Both are cards in Customize.
- Survey page: a step bar (Build, Test, Launch, Vendors, Results) above the unchanged tab row. A stage opens its first tab that is shown now; tab visibility rules are untouched, so a stage with no shown tab is disabled and says when it opens.
- Vendor offer: plain-words definitions of CPI, LOI and IR. Integrations: a 1-2-3 "how to connect" strip and a status colour on each card. Menu: "Stuck? We're here." card linking to Support Assistance for roles that have it.
