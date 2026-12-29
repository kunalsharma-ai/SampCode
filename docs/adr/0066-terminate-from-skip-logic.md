# 0066. Terminate from a question's skip logic

Date: 2026-12-28 · Status: Accepted

## Context

Kunal asked (2026-12-28) to define "terminate if the respondent selects any of these options" right under a
question's skip logic while drafting, instead of writing a condition in Survey settings > Terminations.
Terminations already existed (`def.terminations`: id, condition, status `terminate` or `quality_fail`,
label), checked after every page by the server runtime, the CAPI and phone apps, Preview, QA lab test cases,
the debugger, random data and replay, and counted as terminates in fieldwork stats and exports.

## Decision

- The skip logic box in the Logic & validation panel (single and multiple choice) gets a
  "+ Terminate if selected" link, and its "Then" list (formerly "Skip to") gets an "End the interview" group:
  "Terminate (screen out)" and "End as quality fail".
- Adding one writes a normal survey termination: `{ id: TERM_<Q>, condition: "selected(<Q>, codes)", status,
label: "Terminated at <Q>" }` (`addTerminateRule` in `@zapx/logic-engine` `skip-logic.ts`). Ids are kept
  unique (`TERM_Q1_2`, …). The same codes and status are not added twice.
- Rules are found again by their exact condition (`terminateRulesFrom`) and shown on the question as
  "If the answer is …, terminate (TERM_Q1)" with a Remove button (`removeTerminateRule`). They are also
  listed, and can be edited, in Survey settings > Terminations.

## Consequences

- No engine, runtime, CAPI, export or fieldwork change: everything that handles terminations already
  handles these. SampCode XML keeps them as `<termination>` elements.
- Like every termination, it fires when the respondent presses Next on the page. Questions after the source
  question on the same page are still asked first; the form says so and suggests a page break.
- A termination edited by hand in Survey settings into another condition stops showing on the question (it
  stays a normal termination).
