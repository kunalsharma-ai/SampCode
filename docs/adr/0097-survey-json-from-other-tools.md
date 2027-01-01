# 0097. Survey JSON from other tools

Date: 2027-01-01 · Status: Accepted

## Context

Kunal generated five industry surveys (Manufacturing, Aerospace, Automotive, Pharmaceutical, Construction) with an
AI chat tool and SampCode refused them on import: `type: "text"` (SampCode calls it `open`), and every termination
reported `Invalid input: expected string, received undefined (terminations › condition)`, because the files
describe rules as `conditions: [{ questionId, operator, value }]` with a `message`, while SampCode expects one
`condition` expression string. The files also kept skip logic in a top-level `skipLogic` list, which SampCode
has no field for: zod dropped it silently, so even a fixed file would have lost its branching.

## Decision

- `normalizeForeignSurvey` (`@zapx/survey-schema`, `compat.ts`) runs inside `parseSurveyDefinition`, before the
  ID repair and validation, so the JSON tab, Create survey > Open a SampCode file, AI & import, the API (draft,
  check, create) and the CLI all accept the same shapes.
- It rewrites only shapes with one clear meaning, never over a SampCode field that is present:
  - question type aliases: `text`, `short_text`, `open_ended` → `open`; `textarea`, `long_text`, `paragraph` →
    `open` + `multiline`; `number`/`integer` → `numeric`; `radio`/`dropdown` → `single`; `checkbox` → `multi`;
    `matrix` → `grid`; `rank` → `ranking`; `statement`/`description` → `info`;
  - answer options as plain strings or `{ value, text }` → `{ code, label }`;
  - condition objects `{ questionId, operator, value }` (equals / not_equals / in / contains / greater_than /
    less_than / between / answered… with codes or exact answer labels), lists of them with `logic` and nested
    groups → a SampCode expression. Choice questions use `selected(Q, codes)`, as the Build tab writes it, so
    imported rules show in the question's skip logic and "Terminate if selected" controls. A list that compares
    one question with different answers and no `logic` means "any of them" (it could never be true otherwise).
  - `terminations[]` with `conditions`/`rules`/`when`, `status` words (disqualify, screen_out…), `message`;
  - answer options flagged `disqualify`/`terminate: true` → a termination rule;
  - top-level `skipLogic`/`branching`/`displayLogic` lists and question-level `skipLogic`: `show` and `hide`
    rules are added (with `and`) to the display condition of their target questions or pages; `skip_to` rules
    hide every question between the source question and the target; rules that end the survey become
    terminations.
- Logic that cannot be read (unknown question ID, unknown operator, an answer label that is not an answer, a rule
  without a condition or target) is an import problem with its path, so the JSON tab shows its line. Nothing is
  dropped to make a file pass.
- Every rewrite is listed in `notes` (returned by `parseSurveyDefinition` and `readSurveyFile`); Create survey
  shows them under the file summary.
- Terminations get an optional `message`, shown on the end page instead of the standard "you do not qualify"
  message when that rule ends the interview. It is translatable (`term.<id>.message`) and editable in Build >
  Survey settings > Terminations ("Message to respondent").

## Consequences

- AI-written survey files import with their screening, termination messages and branching working.
- Saved surveys are always in SampCode's own form: the JSON tab shows the converted JSON after Save JSON.
- SampCode survey JSON is unchanged by the step (no notes, same object).
