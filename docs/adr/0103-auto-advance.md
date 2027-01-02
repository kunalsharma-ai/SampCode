# ADR 0103: Auto-advance after single choice, rating and NPS answers

- Status: accepted
- Date: 2027-01-02
- Builds on: ADR 0102 (panel brand engine, `presentation.experience`)

## Context

Kunal asked for respondents to move on without pressing Continue after picking an answer, but only where that
is safe: the answer must be complete with one action, and the respondent must never lose an answer or skip a
question by accident.

## Decision

- Setting: `presentation.experience.autoAdvance = { enabled, delayMs }` (default off, 700 ms; 0.3 to 1.5 s in the
  Design > Brand & topic pane). Old surveys are unchanged.
- Eligible questions (`autoAdvanceEligible`): single choice shown as a list or cards, and scales (rating, stars,
  emoji, NPS). Never multiple choice, grids, ranking, open text, numeric, dropdown/search (arrow keys change a
  select) or any other type.
- It triggers only when the answer change completes what is on screen (`readyToAutoAdvance`): the whole page, or
  the current step in one-question-at-a-time layouts, holds only eligible questions, all answered. Info blocks
  don't count. Media that must be played first blocks it.
- Moving on calls the host's normal Next path, so validation, skip logic, terminations, quotas and saving work
  exactly as before. A `saving` ref blocks a second save while one is running (Next + timer).
- A change made with arrow keys (moving through a radio group) never starts it; Space, click and tap do.
- While waiting, a polite live region says "Moving on to the next question…" with a Stay here button; a new
  answer restarts the pause, Back or Stay here cancels it. The progress bar animation is off with reduced motion.
- Texts are system messages `ui.autoAdvancing` and `ui.stayHere`, translatable per language.
- Runtime and Design preview only. CAPI (interviewer app) keeps Next.

## Consequences

Going back to an answered question does not move on again unless the answer is changed. Respondents who want to
review can use Stay here or Back.
