'use client';
/**
 * Pinned fieldwork strip: the key Fieldwork numbers (starts, completes, incidence, median length,
 * average quality, awaiting review) in one compact row under the survey top bar, on every tab,
 * once the survey has been published (Kunal, 2026-12-28). Live interviews only, like the full
 * Fieldwork panel in Quality & fieldwork, which keeps the per-vendor table and drop-off detail.
 * Details opens that full Fieldwork card right below the strip; pressing it again hides the card (Kunal, 2026-12-30).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { FieldworkPanel } from '@/components/Quality';
import { FIELDWORK_LOADED_EVENT, loi, pct, type Fieldwork } from '@/lib/fieldwork';

/** How often the strip reloads by itself while the browser tab is visible. */
export const FIELDWORK_STRIP_REFRESH_MS = 60_000;

const DETAILS_ID = 'sc-fwstrip-details';

export function FieldworkStrip({ surveyId, open, onToggle }: { surveyId: string; open: boolean; onToggle: () => void }) {
  const [f, setF] = useState<Fieldwork | null>(null);
  const [at, setAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      setF(await api<Fieldwork>(`/surveys/${surveyId}/fieldwork`));
      setAt(new Date());
      setFailed(false);
    } catch {
      // Fieldwork can be switched off for the organisation, or the user may lack access: keep quiet.
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [surveyId]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, FIELDWORK_STRIP_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    // The full Fieldwork panel shares its fresh numbers, so both always agree.
    const onPanel = (e: Event) => {
      const d = (e as CustomEvent<{ surveyId: string; data: Fieldwork }>).detail;
      if (d?.surveyId === surveyId) {
        setF(d.data);
        setAt(new Date());
        setFailed(false);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener(FIELDWORK_LOADED_EVENT, onPanel);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener(FIELDWORK_LOADED_EVENT, onPanel);
    };
  }, [load, surveyId]);

  if (failed && !f) return null;
  const t = f?.total;
  const stats: Array<{ label: string; value: string | number; hint: string; warn?: boolean }> = t
    ? [
        { label: 'Starts', value: t.starts, hint: 'Live interviews started' },
        { label: 'Completes', value: t.counts.complete ?? 0, hint: 'Live interviews completed' },
        { label: 'Incidence', value: pct(t.incidence), hint: 'Completes ÷ (completes + screen-outs)' },
        { label: 'Median length', value: loi(t.medianLoiSeconds), hint: 'Median interview length of completes' },
        { label: 'Avg quality', value: t.averageQualityScore ?? '—', hint: 'Average quality score of completes, 0–100' },
        {
          label: 'Awaiting review',
          value: t.pendingReview,
          hint: 'Flagged completes waiting in the review queue',
          warn: t.pendingReview > 0,
        },
      ]
    : [];

  return (
    <>
      <section className="sc-fwstrip" data-testid="fieldwork-strip" aria-label="Fieldwork summary" aria-busy={loading}>
        <span className="sc-fwstrip-title">
          <Activity size={14} aria-hidden="true" />
          Fieldwork
          <span className="sc-fwstrip-note" title="Test links are excluded">
            live only
          </span>
        </span>
        <dl className="sc-fwstrip-stats">
          {t ? (
            stats.map((s) => (
              <div key={s.label} className={`sc-fwstrip-stat${s.warn ? ' sc-fwstrip-warn' : ''}`} title={s.hint}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))
          ) : (
            <div className="sc-fwstrip-stat">
              <dt>Loading</dt>
              <dd>…</dd>
            </div>
          )}
        </dl>
        <span className="sc-fwstrip-actions">
          {at ? (
            <span className="sc-fwstrip-time" title={`Refreshes by itself every ${FIELDWORK_STRIP_REFRESH_MS / 1000} seconds`}>
              {at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          ) : null}
          <button
            type="button"
            className="sc-fwstrip-icon"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh fieldwork numbers"
            title="Refresh now"
          >
            <RefreshCw size={14} aria-hidden="true" className={loading ? 'sc-spin' : undefined} />
          </button>
          <button
            type="button"
            className="sc-fwstrip-open"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={open ? DETAILS_ID : undefined}
            title={open ? 'Hide the Fieldwork card' : 'Show the full Fieldwork card below'}
            data-testid="fieldwork-strip-open"
          >
            Details
            {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </button>
        </span>
      </section>
      {open ? <FieldworkPanel surveyId={surveyId} id={DETAILS_ID} /> : null}
    </>
  );
}
