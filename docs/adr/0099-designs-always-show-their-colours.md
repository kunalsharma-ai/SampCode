# 0099. Survey designs always show their own colours

Date: 2027-01-02 · Status: Accepted

## Context

GitHub issues #242 and #263: a light design picked in the Design library (Editorial, Corporate blue, Warm…) showed
a dark background, dark cards and a light blue Next button in the preview, on the test link and live.

Root cause: every survey theme had `colorScheme: "auto"` by default, meaning "respondents whose device is in dark
mode get the built-in dark palette". The renderer wrapped the theme's colours in
`@media not all and (prefers-color-scheme: dark)`, so on any phone or computer set to dark mode (the operating
system setting, not SampCode's own Light/Dark switch) the design was replaced by the built-in dark palette
(`#0f1219` page, `#7c9bff` accent). Only the eight dark library designs set `"light"` ("always these colours"),
which is why dark designs looked right and light ones did not. The design thumbnails are drawn with the design's
own colours, so the thumbnail and the preview disagreed.

## Decision

- `colorScheme` is now `light` (default: every respondent sees exactly the design's colours) or `respondent`
  (opt-in: dark-mode devices get the built-in dark palette). Customize > "Dark mode" offers both, with a note when
  `respondent` is chosen.
- The old value `auto` is read as `light` (zod preprocess in `themeSchema`). Saved surveys and designs keep the
  colours their designer picked, and now show them on every device. No database migration is needed; the value is
  rewritten the next time the survey is saved.
- The studio's Light/Dark switch never touched the survey theme and still does not: the survey preview is
  styled only by the survey design.

## Consequences

- Picking a library design previews, applies, saves and goes live with the same colours as its thumbnail, on
  desktop, tablet and phone, whatever the viewer's dark mode.
- Respondents who relied on the automatic dark palette (by default, not by choice) now see the design's colours.
  A designer who wants the old behaviour chooses "Follow the respondent's dark mode".
- Unit tests: `packages/survey-renderer/src/design-apply.test.ts` (every library design), e2e
  `design-library-colours.spec.ts` (preview in a dark-mode browser).
