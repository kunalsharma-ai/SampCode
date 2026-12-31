/**
 * Survey status names and colours, one place for every page (Kunal, 2026-12-28: "button condition colour as per
 * survey status"). The team calls PAUSED "Hold". Each status has its own colour everywhere it shows:
 * Live = green, Hold = amber, Draft = blue, Closed = red, Invoicing = violet (see `.badge.<status>` and `.status-<status>` in globals.css).
 */
export const SURVEY_STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  LIVE: 'Live',
  PAUSED: 'Hold',
  CLOSED: 'Closed',
  // Kunal 2026-12-30 (ADR 0070): after Closed, while the survey is billed. Violet.
  INVOICING: 'Invoicing',
};

/** "Live", "Hold", "Draft", "Closed", "Invoicing" (unknown values pass through in lower case). */
export const surveyStatusLabel = (s: string): string => SURVEY_STATUS_LABEL[s] ?? s.toLowerCase();

/** CSS modifier for a status: `live`, `paused`, `draft`, `closed`, `invoicing`. */
export const surveyStatusClass = (s: string): string => s.toLowerCase();

/**
 * Kunal 2026-12-30: only a Draft or a Closed survey can be archived (the API refuses the others), always after
 * a confirmation. Archived surveys are listed under Settings > Archived surveys, where they can be restored.
 */
export const canArchive = (s: string): boolean => s === 'DRAFT' || s === 'CLOSED';

/** The confirmation shown before a survey is archived. */
export const archiveConfirm = (name: string) => ({
  title: `Archive ${name}?`,
  message:
    'The survey leaves All surveys, cannot be opened, and its link turns everyone away. Its questions and responses are kept: an admin restores it under Settings > Archived surveys to open it again.',
  confirmLabel: 'Archive survey',
});

/** The API's answer for an archived survey (Kunal, 2026-12-31): it opens only after an admin restores it. */
export const SURVEY_ARCHIVED = 'SURVEY_ARCHIVED';

/** True when an API error says the survey is archived. */
export const isArchivedError = (e: unknown): boolean =>
  !!e && typeof e === 'object' && (e as { body?: { code?: unknown } }).body?.code === SURVEY_ARCHIVED;
