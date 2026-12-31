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

## Consequences

- One central theme system: every colour still comes from the theme engine's tokens; no page has its own palette.
- Motion respects the Animation setting (system/full/subtle/off) and the operating system's reduce-motion.
- The quantum e2e and unit tests now expect Midnight Aurora as the default theme.
