# 0068. Survey background picture options and a font list

Date: 2026-12-29 · Status: Accepted

## Context

Kunal asked (2026-12-29) for a way, under the survey design, to put a logo or any other picture behind the
survey page, and to change the font from a list. The Design tab already had both in a basic form (ADR 0047):
Customize > Background could be set to "Picture" with a 600 KB upload, and Customize > Text had a select of
nine style families (System, Serif, Rounded…). They were easy to miss: the upload only appeared after
choosing "Picture" in a drop-down, the picture was always stretched over the page with a fixed wash, the font
names were families rather than fonts people know, and switching to another library design dropped the
picture. No web fonts were loaded at all, so a brand font like Roboto or Poppins was not possible.

## Decision

- **Background picture.** Customize > Background always shows a "Background picture" box: upload (PNG, JPEG
  or WebP up to `BACKGROUND_MAX_BYTES`, embedded as a data URL like the logo, so no new storage or API limit
  is needed), "Use my logo as background" (copies the logo, once in the centre, 80 % wash), change and
  remove. Two new theme fields, both optional with defaults so older surveys look the same:
  `backgroundFit` (`cover` fill the page, `contain` whole picture, `repeat` tiles, `center` once at its own
  size; default `cover`) and `backgroundOverlay` (0-90 % page-colour wash over the picture; default 65,
  which equals the old fixed 55-75 % wash). `backgroundImageCss` (survey-renderer) builds the CSS from these
  schema-checked values only. The studio preview lets the picture scroll with the preview box
  (`.zx-preview`), since a fixed background there would be placed against the whole window. A wash under
  30 % adds a readability warning.
- **Fonts.** `THEME_FONTS` grows from 9 to 28 values in three groups (survey-schema `THEME_STYLE_FONTS`,
  `THEME_WEB_SAFE_FONTS`, `THEME_HOSTED_FONTS`; labels and stacks in survey-renderer `SURVEY_FONTS`):
  - style families (unchanged, used by the design library);
  - standard fonts on almost every device: Arial, Helvetica, Verdana, Tahoma, Trebuchet MS, Georgia,
    Times New Roman, Garamond, Courier New (each with close fallbacks);
  - web fonts served by SampCode: Inter, Roboto, Open Sans, Lato, Montserrat, Poppins, Nunito,
    Source Sans 3, Merriweather, Playfair Display (SIL Open Font License, from the pinned `@fontsource`
    packages). `packages/survey-renderer/scripts/copy-fonts.mjs` copies the latin and latin-ext woff2 files
    into `public/survey-fonts/` of the runtime, CAPI and studio apps on every `dev` and `build` (git-ignored,
    about 1.1 MB in all). The theme CSS adds `@font-face` rules for the chosen font only, with
    `font-display: swap`, so respondents download one font from the survey's own site and never contact
    Google or another third party. The pages' CSP (`font-src 'self'`) needs no change.
    The Customize > Text list shows every font in its own letters, with a sample line, and the preview
    updates at once.
- **Design switches keep brand choices.** `applyThemePreset` now also keeps a background picture that is in
  use (with fit and wash) and a named font (standard or web font). A survey with a style font still takes
  the design's own style font, as before. The Library pane says so and has "Background picture" and "Font"
  shortcuts into Customize.
- **Design import.** `fontFor` maps a CSS font-family to the same named font when SampCode offers it
  (Inter stays Inter), else to the closest style family as before.

## Consequences

- Old surveys keep their look: new fields default to the previous behaviour and the nine old font values
  are unchanged. Published versions carry the new fields only when republished.
- Other scripts (Cyrillic, Greek, Arabic, Devanagari, CJK…) are not in the shipped font files; that text
  shows in the font's fallback stack. Adding subsets later means adding files to `fonts.ts`.
- The mobile app does not render survey themes with these fonts; it keeps its own type.
- Pictures stay data URLs inside the theme (600 KB at most), like logos, which keeps the respondent page
  free of outside requests but makes the presentation JSON larger; moving pictures to the media library is
  a possible later step.
