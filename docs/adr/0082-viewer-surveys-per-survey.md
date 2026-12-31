# 0082: Viewers see only their ticked surveys, and only while Live, On hold or Closed

Date: 2026-12-31 · Status: Accepted · Amends [0080](0080-viewer-survey-status-dashboard.md)

## Context

ADR 0080 stored the surveys picked for a viewer as membership of each survey's project. A project can hold several
surveys, so a viewer also saw every other survey of that project on the status dashboard. Kunal (2026-12-31): a viewer
must see only the surveys an administrator gave them, and only in Live, Hold or Closed status; no other survey may
appear in any list, count or route.

## Decision

- Picks are stored per survey in `SurveyViewer` (surveyId, userId). Project membership gives a viewer member nothing:
  `AccessService.surveys` for a viewer member is "ticked for them AND status LIVE / PAUSED / CLOSED", and
  `projects` / `vendors` match nothing.
- Draft and Invoicing surveys drop out of the viewer's view (and come back if the status changes back).
- Users & permissions still lists every survey to tick (a draft can be shared ahead of launch), but marks Draft
  ("shown once live") and Invoicing ("hidden while invoicing") surveys. The viewer's dashboard has only the Live,
  On hold and Closed filters.
- Team emails and automation alerts reach a viewer only for surveys ticked for them; viewers can no longer be added
  as project members.
- API keys whose creator is a viewer stop working (viewers cannot create keys; this covers keys made before a role
  change).
- Old picks: on the first Users & permissions list or viewer dashboard load, a viewer's project memberships turn into
  per-survey picks only for projects with exactly one survey; projects with several surveys grant nothing (re-tick).
  The memberships are then removed. A member who stops being a viewer loses their picks.

## Consequences

- No viewer sees a survey nobody picked for them, even after surveys are added to the project later.
- Some old viewers whose project held several surveys see an empty dashboard until an admin ticks their surveys again.
