# 0058. Survey welcome page with instructions and a Start button

Date: 2026-12-25 · Status: Accepted

## Context

Kunal asked (2026-12-25) for a survey introduction page: when a respondent opens the survey, a welcome page
with a set of instructions comes first, and the respondent then starts the first question. It should be one
common, survey-level place in the studio.

The survey already had a welcome text (`welcome`) and a welcome image (`welcomeImage`, ADR 0050), drawn by
`SurveyWelcome` above the first page's questions, and every page has a title section (`PageIntro`, ADR 0052).
Neither is a page of its own, and neither has instructions or a Start button.

## Decision

- **Schema.** The definition gains an optional `intro` object: `enabled` (default false), `title` (≤ 300
  characters; the survey title when empty), `instructions` (≤ 10 000 characters, one instruction per line) and
  `startLabel` (≤ 80). `introPageOf(def)` returns it only when enabled. `instructionLines()` splits the
  instructions and drops a typed bullet or number (`- `, `• `, `1. `, `2) `); two or more lines are shown as a
  numbered list, one line as a paragraph.
- **Reuse, not a second welcome.** With the welcome page on, the existing welcome text and image move onto it
  (they are no longer repeated above the first question). With it off, nothing changes.
- **Studio.** Survey settings has a "Welcome page" section under the welcome image: a tick box "Show a welcome
  page with instructions before the first question", then heading, instructions (one per line) and Start button
  text, with an (i) help card (`section.welcomePage`).
- **Respondent screens.** `SurveyIntroPage` in `@zapx/survey-renderer` draws picture, heading, welcome text,
  instructions and the Start button with the theme's CSS variables, so every theme and dark mode apply. It is
  used by the web runtime (live and test links), the studio preview (Design tab; the single-question preview
  leaves it out) and the CAPI app (the interviewer reads it to the respondent).
- **No server round trip for Start.** The interview starts (response created, entry checks, quotas) exactly as
  before. The API sends `survey.intro` with the first page only; the runtime shows the welcome page while the
  respondent is on the first page with no answers there and has not pressed Start. Start resets the page timer
  (speeder checks measure the questions, not the reading time); in CAPI it resets the page clock too. A
  language switch keeps the respondent past the welcome page; a reload on an untouched first page shows it again.
- **Translations.** New text keys `survey.intro.title`, `survey.intro.instructions`, `survey.intro.startLabel`
  and (missing before) `survey.welcomeImage.alt`, plus the system message `ui.start` ("Start survey"), used when
  no button text is typed.
- **XML and changes.** SampCode XML has `<intro enabled title startLabel>instructions</intro>`; the version diff
  lists a changed welcome page as `welcomePage`.

## Consequences

- A respondent who opens the link and leaves on the welcome page counts as a started (dropped) response, as a
  respondent who leaves on the first question did before.
- Older definitions without `intro` behave exactly as before.
