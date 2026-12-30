'use client';

import { SURVEY_STATUS_LABEL } from '@/lib/surveyStatus';

/**
 * Status dropdown in the survey top bar (Kunal, 2026-12-28: change the status from the top bar card; 2026-12-29: one
 * dropdown, not a button per status). The dropdown takes the colour of the current status.
 *
 * - Draft: only before the first publish. A published survey can't go back to Draft (its links and data exist), so
 *   Draft is then greyed out and Hold is the way to stop new respondents.
 * - Live: on a draft this publishes (same flow as Publish, including the online / phone choice); otherwise it reopens.
 * - Hold / Closed: only once the survey has been published. Closed asks first (in the page's handler).
 * - Invoicing (Kunal 2026-12-30, ADR 0070): after Closed, when fieldwork is over and the survey is billed. It opens
 *   the Invoice tab; from there the survey can go back to Closed or be reopened.
 */
export type SwitchStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
const ORDER: SwitchStatus[] = ['DRAFT', 'LIVE', 'PAUSED', 'CLOSED', 'INVOICING'];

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
  const blocked = (s: SwitchStatus): boolean => {
    if (s === status) return false;
    if (s === 'DRAFT') return true;
    if (!published && s !== 'LIVE') return true;
    if (!published && !publishable) return true;
    if (s === 'INVOICING' && status !== 'CLOSED') return true;
    return false;
  };
  const tip = !canPublish
    ? 'Only members who can publish change the status'
    : published
      ? status === 'CLOSED' || status === 'INVOICING'
        ? 'Survey status. Invoicing comes after Closed: bill the client in the Invoice tab.'
        : 'Survey status. A published survey can’t go back to Draft: use Hold to stop new respondents. Invoicing opens once it is Closed.'
      : publishable
        ? 'Survey status. Live publishes the survey.'
        : 'Survey status. Fix the errors in the logic check (QA lab tab) before going Live.';
  const known = (ORDER as string[]).includes(status);
  return (
    <span className="nx-status-select-wrap" data-tip={tip}>
      <select
        className={`nx-status-select status-${status.toLowerCase()}`}
        aria-label="Survey status"
        data-testid="status-switch"
        value={status}
        disabled={busy || !canPublish}
        onChange={(e) => {
          const to = e.target.value as SwitchStatus;
          if (to !== status && to !== 'DRAFT') onChange(to);
        }}
      >
        {known ? null : <option value={status}>{status}</option>}
        {ORDER.map((s) => (
          <option key={s} value={s} disabled={blocked(s)}>
            {SURVEY_STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </span>
  );
}
