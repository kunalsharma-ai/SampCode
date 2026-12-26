# 0062. Skip logic as display conditions, and one Logic & validation panel per question

Date: 2026-12-26 · Status: Accepted

## Context

Kunal asked (2026-12-26) where question validation is placed in Studio, how to show answer options based on
an earlier answer, and how to skip a section or question when an answer is chosen. All three could already
be done (validation rules, `optionsFrom` "Dynamic list", display conditions), but they were spread over the
question card: the display condition at the top, the dynamic list under the answer options, and a small
"+ Add validation" link at the very bottom. Skip logic could only be built from the other end, by adding a
"show only if" condition to every later question or page by hand.

## Decision

- **One panel.** Every question card ends with a "Logic & validation" panel holding the display condition,
  skip logic (single and multiple choice), carry forward of answer options (single, multiple choice and
  ranking; the former "Dynamic list") and validation. A "Logic & validation" button in the card header
  scrolls to it.
- **Skip logic writes display conditions.** "If the answer is any of …, skip to <later question | start of a
  page | end of survey>" adds the clause `not selected(Q, codes)` with `and` to the display condition of every
  question and page in between (`@zapx/logic-engine` `skip-logic.ts`). Existing conditions whose top level is
  `or` are bracketed first. Rules are found again by that clause (`skipRulesFrom`) and removed by taking it
  out (`removeSkipRule`), which gives back the original conditions.

## Consequences

- Nothing new runs in the engine, the respondent runtime, the live same-page renderer or the offline CAPI and
  phone apps, so older app builds run skip logic too, and the logic checker, simulator and debugger already
  understand it.
- A skip is visible on each skipped item as its display condition and can be edited there. A clause typed by
  hand in the same form (`not selected(Q1, 2)`) is shown as a skip rule from Q1, which is what it does.
- Questions added later inside a skipped range do not get the clause automatically; adding the skip again
  covers them.
