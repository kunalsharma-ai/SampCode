# 0049: Test link before publishing, live question lock, quick project status

## Context

Kunal (2026-12-16) reported that after setting up a project and adding questions, opening the survey
showed "This survey is not available", whatever the status. The runtime only ran the published
(live) version, and a survey that was never published has none, so its test link (always shown since
ADR 0046) led nowhere. Setting the project status to Live did not help: project status is a label,
and the survey still had no published version.

He also asked that a live survey's questions are protected (view only, with a pop-up before editing and
a notice when existing questions are changed or deleted), and that the project list only offers quick
status changes Draft → Live and Live ↔ Hold, with every other change made inside the project after a
pop-up.

## Decision

- `InterviewService.start` uses the live version when there is one, otherwise the newest version (the
  draft), but only for a valid test entry. Everyone else gets "This survey is not live yet." Test
  answers are flagged as test as before.
- The survey page locks question editing once the survey has a live version: the Build tab shows a
  view-only question list, and the JSON, Programmer and AI & import tabs are read only, with a banner.
  "Edit questions" opens a confirmation; after it, the full builder is back until the next publish.
  Design, languages, quality review and fieldwork tabs are not locked.
- While unlocked, questions of the live version that the draft changes or deletes are listed in a
  notice, and Publish asks again before publishing those changes. New questions are not listed.
- Project labels RUNNING and PAUSED are shown as "Live" and "Hold". The project list offers a status
  select only for Draft (Draft, Live) and Live or Hold (Live, Hold); other statuses show a badge. The
  project page select asks for confirmation before any change.

## Consequences

- A survey can be tried with its test link as soon as it has questions. A test response may point at a
  draft version whose questions change later; that only affects test data.
- The lock is a studio safeguard: the API still accepts draft saves of a live survey (drafts never
  reach respondents until published).
- Project status stays a label; setting a project Live or Hold does not publish or pause its surveys.

## Update (2026-12-16, later)

Kunal: a project is Live only from the moment a survey is published; until then it shows Draft.
`projectStatus` ignores a team-set Live or Hold while no survey of the project has been published,
`PUT /projects/:id/status` refuses them then (409), and the project list and page do not offer them.
