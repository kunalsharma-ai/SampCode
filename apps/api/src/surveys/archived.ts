import { ConflictException } from '../http/errors';

/**
 * Kunal 2026-12-31: an archived survey cannot be opened, viewed or changed (Studio, direct URLs, search, API) until an
 * admin restores it under Settings > Archived surveys (ADR 0078); restoring puts it back in All surveys with the status it
 * had. Only the archived list itself, Restore and Delete permanently still reach it.
 */
export const SURVEY_ARCHIVED = 'SURVEY_ARCHIVED';

export const ARCHIVED_MESSAGE =
  'This survey is archived. An admin must restore it under Settings > Archived surveys before it can be opened.';

export const archivedSurveyError = () =>
  new ConflictException({ statusCode: 409, error: 'Conflict', code: SURVEY_ARCHIVED, message: ARCHIVED_MESSAGE });

/** Throws the "restore it first" answer (409, code SURVEY_ARCHIVED) for an archived survey. */
export function assertNotArchived(survey: { archivedAt?: Date | null } | null | undefined): void {
  if (survey?.archivedAt) throw archivedSurveyError();
}
