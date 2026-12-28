/**
 * Survey status names and colours, one place for every page (Kunal, 2026-12-28: "button condition colour as per
 * survey status"). The team calls PAUSED "Hold". Each status has its own colour everywhere it shows:
 * Live = green, Hold = amber, Draft = blue, Closed = red (see `.badge.<status>` and `.status-<status>` in globals.css).
 */
export const SURVEY_STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'Hold', CLOSED: 'Closed' };

/** "Live", "Hold", "Draft", "Closed" (unknown values pass through in lower case). */
export const surveyStatusLabel = (s: string): string => SURVEY_STATUS_LABEL[s] ?? s.toLowerCase();

/** CSS modifier for a status: `live`, `paused`, `draft`, `closed`. */
export const surveyStatusClass = (s: string): string => s.toLowerCase();
