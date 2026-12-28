'use client';

import { SURVEY_STATUS_LABEL } from '@/lib/surveyStatus';

/**
 * Status switcher in the survey top bar (Kunal, 2026-12-28: "option to change survey status as draft, live, hold etc on
 * top bar card, so that user need not come outside"). One button per status in its colour; the current one is filled.
 *
 * - Draft: only before the first publish. A published survey can't go back to Draft (its links and data exist), so
 *   the Draft button is then disabled and Hold is the way to stop new respondents.
 * - Live: on a draft this publishes (same flow as Publish, including the online / phone choice); otherwise it reopens.
 * - Hold / Closed: only once the survey has been published.
 */
export type SwitchStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED';
const ORDER: SwitchStatus[] = ['DRAFT', 'LIVE', 'PAUSED', 'CLOSED'];

export function SurveyStatusSwitch({
  status,
  published,
  canPublish,
  publishable,
  busy,
  onChange,
}: {
  status: string;
  /** The survey has a live (published) version. */
  published: boolean;
  /** The member may publish and change the status. */
  canPublish: boolean;
  /** The draft passes the logic check, so it can be published. */
  publishable: boolean;
  busy: boolean;
  onChange: (to: Exclude<SwitchStatus, 'DRAFT'>) => void;
}) {
  const why = (s: SwitchStatus): string | null => {
    if (s === status) return `The survey is ${SURVEY_STATUS_LABEL[s]} now`;
    if (!canPublish) return 'Only members who can publish change the status';
    if (s === 'DRAFT') return 'A published survey can’t go back to Draft. Use Hold to stop new respondents.';
    if (!published && s !== 'LIVE') return 'Publish the survey (Live) first';
    if (!published && !publishable) return 'Fix the errors in the logic check first (QA lab tab)';
    return null;
  };
  const tip: Record<SwitchStatus, string> = {
    DRAFT: 'Draft: not published yet',
    LIVE: published ? 'Go live: new respondents can start' : 'Go live: publish the survey',
    PAUSED: 'Hold: new respondents go to the quota-full redirect; people in progress can finish',
    CLOSED: 'Close: the survey stops for new respondents',
  };
  return (
    <span className="nx-status-switch" role="group" aria-label="Survey status" data-testid="status-switch">
      {ORDER.map((s) => {
        const blocked = why(s);
        const current = s === status;
        return (
          <button
            key={s}
            type="button"
            className={`status-btn status-${s.toLowerCase()}`}
            aria-pressed={current}
            disabled={busy || !!blocked}
            title={current ? blocked! : (blocked ?? tip[s])}
            onClick={() => s !== 'DRAFT' && onChange(s)}
          >
            {SURVEY_STATUS_LABEL[s]}
          </button>
        );
      })}
    </span>
  );
}
