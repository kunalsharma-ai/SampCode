# 0052. Question bank star, page title section, page breaks, SPSS and 3-sheet Excel exports

Date: 2026-12-17 · Status: Accepted

## Context

Kunal asked (2026-12-17) for four builder and data changes:

1. Instead of a fixed "Save to question bank" button, a star (bookmark) on the question; starring it opens a
   pop-up to save it into the bank.
2. A fixed section on every page with a title, a description and an optional image (company logo, product
   picture), shown above the page's questions.
3. When questions sit on one page, a way to put a page break after a question (the next questions move to a new
   page), and to remove a page break so the pages merge again.
4. Data export as an SPSS `.sav` file, and an Excel export with three sheets: answers as labels, answers as codes,
   and the codebook.

## Decision

- **Star.** `BankStar` (studio `QuestionBank.tsx`) replaces the save buttons on questions and pages (pages save
  as a block, as before). Clicking opens a modal with the same fields (title, category, tags). The star is filled
  while the pop-up is open and after a save; saved stars are remembered per browser in localStorage
  (`sampcode-bank-starred`, keys `q:<survey>:<question id>` / `p:<survey>:<page id>`). Nothing changes in the
  library API.
- **Page title section.** The page schema gains `description` (≤ 5000 characters) and `image` (an image media
  reference, like the welcome image). Both are translatable (`page.<id>.description`, `page.<id>.image.alt`),
  piped (`{{Q1}}`, like the page title, which is now piped too), copied into loop passes, written to SampCode XML
  as page attributes (`description`, `imageId`, `imageAlt`, `imageCaption`) and counted in `mediaIdsOf`, so the
  public media endpoint serves the image. `PageIntro` in `@zapx/survey-renderer` draws image, title and
  description in the web runtime, the CAPI app and the studio preview. The page form shows the section always.
- **Page breaks.** `insertPageBreak(def, page, question)` and `removePageBreak(def, page)` in
  `@zapx/logic-engine` (`page-break.ts`). A break moves the later questions to a new page (free id `P<n>`) with
  the same display condition and the same loop/block membership. Removing a break joins the page to the page
  before; its display condition moves onto each moved question (`(page cond) and (question cond)`), its title
  section is kept only if the page before has none, randomized blocks left with fewer than 2 pages are removed,
  and joining pages that are not in the same loop or block is refused with a message. Studio: "Page break after
  this question" on the question, "page break here" between the questions of an opened outline page, a "Page
  break · Remove" divider between pages in the outline, and "Join with page N" on the page form.
- **Exports.** Export columns carry value labels (`values`) and an SPSS measurement level. Excel sheets:
  "Data (labels)", "Data (codes)", "Codebook" (variable, description, then one row per code and label, for every
  version's questions, not only the latest). `format=sav` (direct download, background jobs and RDG) writes an
  uncompressed SPSS system file (`apps/api/src/exports/sav.ts`): UTF-8 encoding record, long variable names
  (names made SPSS-safe and unique), variable labels, value labels and measurement levels. Columns are numeric when
  every value is a number, else strings up to 255 bytes (longer open answers are cut in the `.sav` only; Excel and
  CSV keep them whole). Checked with PSPP and pyreadstat.

## Consequences

- Older CAPI app builds ignore `description` and `image` (the schema is not strict on pages), so they show only
  the title until updated.
- The Excel layout changed: tools that read the old "Responses" sheet must read "Data (codes)" instead.
- Very long open answers (over 255 bytes) are cut in the SPSS file.
