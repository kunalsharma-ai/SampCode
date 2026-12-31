# 0081. Change a question's type after it was created

Date: 2026-12-31 · Status: Accepted

## Context

Kunal (2026-12-31): a question added as Single choice by mistake could not become Multiple choice; the type was a
read-only label in the question header, so the only way was to delete the question and type it again. He asked for a
"Change type" control in the header that keeps the question's details, asks before removing anything that does not fit
the new type, updates the outline, badge, Preview and JSON at once, works with Undo/Redo, lists only types that can be
converted safely, and handles published surveys that already have responses.

## Decision

- **Where.** The type badge in the question header is a menu (`aria-label="Change question type"`): the current type,
  then "Change to …" for each type this question can become. Questions with no safe conversion keep the plain badge.
- **Which types** (`typeChangeTargets` in `packages/logic-engine/src/question-type.ts`):
  - answer lists: Single choice, Multiple choice, Ranking, Constant sum (Ranking and Constant sum need 2 to 30 options);
  - Open text and Numeric (Open text only with the plain text format, not email, phone, date or location);
  - Numeric and Rating scale (the numeric range must fit a scale: whole numbers, min -10…10, max 1…20).
    Grids, card sort, MaxDiff, conjoint, hot-spot, media and information elements are not convertible: their answers
    and settings have nothing in common with the other types.
- **What stays.** Variable name, question text, HTML, help text, media, display condition, validations, required (and
  its message), and the answer options with their codes, anchors and pictures.
- **What changes** (`planTypeChange`): settings the new type does not have are removed and listed in a confirm
  pop-up before anything is applied, e.g. exclusive "None of these" leaving multiple choice, minimum/maximum answers,
  searchable dropdown (becomes a multi-select dropdown), rank-top-N, the constant sum total, NPS reporting, text
  limits. Other questions that carry forward options from it lose that link when it stops being a chosen answer list
  (to Constant sum). The library label (`catalogType`) follows the new type.
- **Logic to check.** For changes where the stored answer changes shape (everything except Single ↔ Multiple and
  Numeric ↔ Rating scale), the pop-up lists every display condition, validation, termination, quota, variable and
  recode elsewhere that uses the question, plus any new problem the logic check finds after the change. Nothing is
  rewritten automatically. Single ↔ Multiple needs no review: `selected(Q, 2)` and `Q == 2` mean the same for both.
- **Published surveys.** If the question is in the live (published) version and real (not test) responses exist, the
  type is not changed and a message under the header says to add a new question or copy the survey: one data column
  holding two answer formats breaks exports and analysis. Published without responses: the change is allowed and the
  pop-up says the live version keeps the old type until the next publish.
- **Undo, saving.** The change is one ordinary survey edit, so Undo/Redo and autosave work as for any other edit.

## Consequences

- No schema, API, runtime or CAPI change: the result is a normal question of the new type.
- Logic listed for review is left as it is; the logic check in QA lab still blocks publishing on errors.
