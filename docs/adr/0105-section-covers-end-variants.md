# ADR 0105: Section covers and end page wording per outcome

- Status: accepted
- Date: 2027-01-02
- Builds on: ADR 0060 (end pages), ADR 0100 (welcome / thank-you pages), ADR 0102 (panel brand engine)

## Context

Kunal asked for each section of a survey to have its own attractive design, and for completion pages to differ
by outcome (complete, screened out, quota full, terminated, partial), branded per panel, without promising
rewards that have not been approved.

## Decision

- **Section cover**: `page.section = { cover, icon?, kicker? }`. With `cover` on, respondents first see a cover
  screen (animated icon disc, the small line, page title, description, page picture, Continue), then the page's
  questions, which keep the section band. A cover is shown once per page in a session, so Back does not show it
  again. The icon is the chosen one, else one from the survey topic (ADR 0102), else a general one. The small
  line defaults to the translatable `ui.sectionKicker` ("Next section"); `ui.sectionStart` is the button. The
  kicker is a translation key (`page.<id>.section.kicker`). Works with and without a panel brand, in the live
  survey and the Design/Build preview. Build: "Open this page with a section cover" in the page title section.
- **End page per outcome**: `experience.endPages` holds the survey's own title and message for complete,
  screened out (terminate), quota full and session expired (partial). Order of precedence for the message: a
  termination rule's message, the survey thank-you text (complete), the survey's own wording, the panel's
  wording (`panelEndCopy`, only where the standard message was not changed), the standard message. Titles
  likewise. Applied in the survey's own language only; translations keep their translated standard messages.
  The panel wording states only true things and never mentions rewards. Design > Brand & topic lists the four
  outcomes with the current wording as placeholders.

## Consequences

Old surveys are unchanged: no page has a cover and surveys without a panel keep the standard messages. A designed
Thank you page (ADR 0100) still replaces the completed message.
