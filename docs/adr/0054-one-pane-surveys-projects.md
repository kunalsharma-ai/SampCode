# 0054. One pane for surveys and projects

Date: 2026-12-24 · Status: Accepted

## Context

GitHub issue #133 (2026-12-24): there should be no separate Projects pane showing surveys folder-wise. All surveys
stays as it is, gains the Live / Hold / Draft status handling projects have, and a "Customize" button (top right)
adds optional columns per survey and project: terminations, quota full, incidence rate, project category (B2B, B2C,
healthcare, asked when the project is created) and completes against the total (e.g. 10/100). The default view
stays as it is.

## Decision

- The sidebar has one entry, **All surveys**, active on `/surveys` and `/projects/*`. `/projects` renders the same
  page so links and bookmarks keep working. Project pages (`/projects/<id>`) stay; each row links to its project,
  and projects without a survey are listed under the table. The **New project** form sits under the list (and the
  header has a New project button that jumps to it). The dashboard keeps its project list, now full width.
- **Status from the list.** A published survey has a Live / Hold select (`POST /api/surveys/:id/status`); a draft
  shows "draft" until it is published. Status tabs read Draft, Live, Hold, Closed, Archived.
- **Customize.** Optional columns, off by default and remembered per browser (`localStorage`
  `sampcode-survey-columns`): Client, Project category, Completes / target (target = `Survey.targetCompletes`, the completes needed, asked in the panel that opens after Publish and editable in Share & manage, `PUT /api/surveys/:id/target`; Kunal, 2026-12-24),
  Terminations, Quota full, Incidence rate (completes / (completes + terminations)). `GET /api/surveys` returns
  `client`, `category`, `terminates`, `quotaFull`, `incidenceRate` and `target` for them.
- **Project category.** `Project.category` (B2B, B2C, HEALTHCARE): asked in the New project form and in the Create
  survey dialog's new project, changed on the project page (`PUT /api/projects/:id/category`).
