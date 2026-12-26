# 0063. Multiple answer grid (several answers per row)

Date: 2026-12-26 · Status: Accepted

## Context

Kunal pointed out (2026-12-26) that the "Multiple Answer Matrix" question type was wrong. It was built as one
multiple choice question per row, shown together on a page, so respondents saw three separate lists instead
of one table. A multiple answer matrix is a grid of rows and columns where each row takes several answers
(checkboxes), for example "Which of these words describe each brand?".

## Decision

- **`multiple` on the grid question** (`gridQuestionSchema`, optional, off by default). On: every cell is a
  checkbox and a row can take any number of columns. A column marked `exclusive` ("None of these") clears
  the other ticks of its row, and the engine refuses it together with other columns.
- **Answer shape:** `rowId -> column codes` (sorted, de-duplicated), next to the single-choice grid's
  `rowId -> column code`. A required grid needs at least one tick in every row.
- **Logic:** `G.row` is the list of codes, so conditions use `selected(G.row, 2)`. The condition builder
  offers "is any of" / "is none of" for these rows; the static check tries every subset of up to 10 columns.
- **Data:** analysis reports each row as a multiple choice variable (`G_row`); exports have one 0/1 column per
  row and column (`G_row_code`), like multiple choice. Straightlining is not flagged for these grids.
- **Imports:** a Decipher-style checkbox with rows and columns becomes a multiple answer grid (it was imported
  over its rows only); spreadsheet templates take "multiple" in the Notes of a grid row; SampCode XML has the
  `multiple` attribute.
- **Studio:** the grid editor has "Several answers per row"; the library's Multiple Answer Matrix builds one
  grid with `multiple: true` and a "None of these" column.

## Consequences

- Existing surveys are unchanged (no `multiple` means one answer per row). Surveys made with the old
  Multiple Answer Matrix keep their separate multiple choice questions.
- The CAPI app and runtime share the renderer, so they show checkboxes once deployed. An older build that does
  not know `multiple` shows radio buttons; the server accepts its single code as a one-tick row.
