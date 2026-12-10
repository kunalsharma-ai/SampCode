# 0047: Survey builder v2: design library, templates by category, design import and survey files

## Context

Kunal's revamp brief (2026-12-10, phase 2) asked for flexible survey building: a template library
across about twenty research categories, many visual design styles (minimal, corporate, premium,
glass, gradient, dark, cards, conversational, one question at a time, full screen, 3D, mobile-first)
that can be switched without touching questions or logic and previewed before applying, the
organization's own designs and templates, import of external designs (HTML/CSS, ZIP, JSON, images)
validated and never executed, export, and more question types and validation settings.

## Decision

- **Designs are presentation only.** The theme schema (`themeSchema`) gains layout, second accent,
  background style/second colour/picture (600 KB), card style, button shape, answer style,
  decoration, page transition, width, text size, header and footer text, logo position, and five
  more font families (all system font stacks, no web fonts). Every value is an enum, a hex colour or
  a size-capped `data:` image, so a theme cannot inject CSS or load anything from another site.
- **Design library** (`packages/survey-schema/src/designs.ts`): 34 presets in 13 style families.
  A unit test keeps every preset at WCAG AA contrast (`themeWarnings`). `applyThemePreset` switches
  design: the preset's look, with the survey's logo, button labels and header/footer kept, and any
  look setting the preset does not set reset to its default.
- **Preview before applying.** The Design tab previews a chosen design (or an imported one) live on
  the survey; only "Apply design" changes the draft.
- **Saved designs** are question bank items of kind `THEME`; saved survey templates (kind `SURVEY`)
  carry their design in `LibraryItem.design`. Both are validated with `themeSchema`.
- **Templates**: 20 built-in templates, one per category (`TEMPLATE_CATEGORIES`), each naming a
  suggested design. A survey created from a template or saved template starts with that design.
  Every template passes the logic check and a 50-respondent simulation (logic-engine test).
- **Design import** (`POST /api/library/designs/import`, editors only, nothing saved): CSS, HTML, ZIP,
  JSON or an image, at most 3 MB. The server reads them as text only: colours (CSS variables, body,
  buttons, cards, gradients), font family (mapped to the closest built-in stack), corner radius,
  frosted glass, and from a ZIP the images named logo/background within the size limits. Scripts,
  event handlers, external style sheets, web fonts and remote images are never run or fetched and are
  listed back as "ignored". ZIPs are checked against their directory sizes (300 entries, 12 MB
  unpacked) before anything is unpacked. The result is validated by `themeSchema`.
- **Survey files**: "Download survey file" writes `{format: 'sampcode-survey', definition,
presentation}`; "Open a SampCode file" in the create dialog reads it (`readSurveyFile`) and creates
  a survey through the existing validated `definition`/`presentation` create fields.
- **Question settings**: custom required message, minimum length, format pattern (regular expression,
  checked when saved, run through `safeRegexTest`), placeholder, date range, searchable dropdown,
  picture/answer cards and emoji rating; six new question library types (searchable dropdown, emoji
  rating, picture cards, multiple choice cards, consent, text with format check).
- The API's JSON body limit is raised from Express's default 100 kB to 6 MB: a draft with a 200 kB
  logo or a 600 kB background, and survey files, did not fit before.

## Consequences

- Existing surveys keep their look: all new theme fields default to the previous behaviour.
- Imported designs are approximations; the person sees what was found and previews it first.
- Respondents' browsers still make no third-party requests for designs.
