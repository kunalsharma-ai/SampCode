# ADR 0090: JSON import saves, reloads and opens Build

- Status: Accepted
- Date: 2026-12-31

## Context

Kunal (2026-12-31): "Json import not working properly. After editing json for complete survey no new questions
presentation under build." The JSON tab was a plain text box with an "Apply JSON" button under 30 rows of text.
Edits only reached the survey after Apply; leaving the tab or pressing the top-bar Save without it threw the
edits away without a word, and problems were listed under the box (out of sight) by path, not by line. Any
change to the survey from elsewhere (autosave fixing a page ID, undo) also replaced the typed text. He asked for
an acknowledgment when the import is complete, a reload, Build opened with the new questions, and line numbers
like VS Code or Sublime.

## Decision

- The JSON tab uses the CodeMirror editor of the Programmer tab (`CodeEditor`, language json): line numbers,
  folding, bracket matching, search, and problems marked in the gutter.
- **Save JSON** (toolbar above the editor, and the top-bar Save while the tab has unsaved edits) checks the text,
  saves the draft at once, reads the survey back from the server, and opens Build with a note: "JSON import
  complete, saved as draft vN", pages, questions and the new question IDs with their pages. Every outline page
  opens and the first new question is selected. A downloaded SampCode survey file (definition + design) can be
  pasted as is.
- Problems never save anything and are listed at the top with their **line numbers**
  (`apps/studio/lib/jsonLines.ts`, a small position-tracking JSON reader): syntax errors with line and column in
  plain words (trailing commas, single quotes, unclosed text), schema problems at the line of the value or of the
  object missing it, with the place in words (Page 2 › question 1).
- Typed edits are kept when the survey changes elsewhere, and leaving the tab with unsaved edits asks first
  ("Stay on JSON" / "Discard edits").
- The Programmer tab (Apply XML, Migrate, Load version) and AI & import (Apply) end the same way: saved, reloaded,
  Build with the note. If the user moved to another tab while the import was saving, they stay there.

## Consequences

- An import is saved right away rather than by autosave; undo history is reset by the reload (older drafts stay
  in Programmer > History).
- e2e: `json-import.spec.ts`; specs that pasted JSON press "Save JSON" instead of "Apply JSON".
