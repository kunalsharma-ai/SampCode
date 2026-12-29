# 0065. Survey footer: plain text or safe HTML with links

Date: 2026-12-28 · Status: Accepted

## Context

The survey footer (Design > Customize > Logo and brand, and the Create survey dialog) was plain text only,
up to 400 characters. Kunal asked (2026-12-28) that authors can also write the footer in HTML when needed,
above all to add links (privacy policy, terms, support email). The footer is shown to every respondent, so
whatever the author types must never run script, load outside content or change the page.

## Decision

- **Same field, two forms.** A footer without tags or character entities is shown exactly as before (plain
  text). A footer with tags is parsed by `parseFooter` (packages/survey-renderer/src/footer.ts) into a small
  tree and rendered as React elements; it is never set as raw HTML. The parser needs no DOM, so server
  rendering, the browser and tests give the same result.
- **Allow-list.** Kept tags: `a`, `b`, `strong`, `i`, `em`, `u`, `s`, `small`, `br`, `p`, `span`. All
  attributes are dropped except `href` on links. Other tags are removed but keep their text; `script`,
  `style`, `iframe`, `svg`, `object`, `template` and similar are removed with their content. Nesting stops
  at 16 levels.
- **Links.** Only `http:`, `https:` and `mailto:` addresses are kept (entities, whitespace and control
  characters are removed before the check, so `java&#x09;script:` fails); `www.` addresses become `https://`.
  A link with any other address shows as plain text and the Design tab warns about it. Every link opens in
  a new tab with `rel="noopener noreferrer"`, so respondents keep their place in the survey.
- **Limit.** The footer limit goes from 400 to 1000 characters (`SURVEY_FOOTER_MAX`, schema, API and both
  fields), since tags and addresses take room.
- **Where.** Live and test links (runtime) and the studio Preview show it through `SurveyFooter`. The CAPI
  and phone apps do not show the survey footer today; they would use the same component if they do.

## Consequences

- Existing plain text footers are unchanged; text such as `a < b` stays text.
- The stored value is what the author typed; safety comes from rendering, so a later change to the
  allow-list applies to old surveys too.
- Help: `section.surveyFooter` in apps/studio/lib/help.ts. Tests: footer.test.ts (parser) and
  e2e/tests/survey-footer-html.spec.ts.
