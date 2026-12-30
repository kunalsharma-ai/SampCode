# 0071. Share & manage and Vendors & redirects open after the first publish

Date: 2026-12-30 · Status: Accepted

## Context

Kunal asked (2026-12-30) that a draft survey does not show the Share & manage and Vendors & redirects tabs
until it is published. A draft's public link turns everyone away anyway, and since ADR 0064 the market,
vendors and link type are chosen in the launch pop-up at the first publish. The two tabs still held a few
things a draft needs: the test link (it works on drafts), the respondent id variable (it adds a variable to
the questionnaire, so it belongs before launch), survey access for programmers, save as template, download
the survey file, copy, archive and delete.

## Decision

- Both tabs join the after-publish tabs (`AFTER_PUBLISH` in `apps/studio/app/surveys/[id]/page.tsx`, the same
  rule as Distribution, Interviewers, Quality & fieldwork, Quotas & data and Analysis). "Published" means the
  survey has a live version, so Hold, Closed and Invoicing keep them. A draft opens on Build (it always did);
  an old link to `?tab=share` or `?tab=vendors` on a draft shows a note that points to QA lab and Publish.
- A **Draft tools** card sits at the top of QA lab while the survey is a draft: test link (copy and open),
  respondent id variable, survey access, template and file, and copy, archive and delete. The template and
  actions sections are shared components (`SurveyTemplateFile`, `SurveyActions`) used by Share & manage too.
- Vendors are added after launch. A vendor added then joins every country of the survey (ADR 0064), so its
  links work at once.
- The survey's own redirect defaults panel was shown only on drafts (since PR #156). With the tab hidden on
  drafts it is no longer shown at all; end links come from the vendor and its company (Companies page).
  Defaults saved before still fill gaps, and the API (`PUT /projects/:id/redirect-defaults`) is unchanged.
- API unchanged. Phone call recording and interviewers are set after publish (Share & manage) or in the launch
  pop-up.

## Consequences

- Draft surveys show a shorter tab row: Build, JSON, Programmer, AI & import, Design, Languages, QA lab.
- e2e specs that set up vendors or opened Share & manage on drafts now publish first, or use Draft tools
  (`milestone1/4/5/6`, `builder-flow`, `phone-app`, `survey-details-in-build`, `surveys-no-folders`).
