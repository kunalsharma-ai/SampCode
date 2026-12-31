'use client';
/**
 * Live survey status for viewers (Kunal 2026-12-30, ADR 0080). A viewer is an external person (for example a
 * client) who only checks how the surveys picked for them are going: per survey its status and totals (clicks,
 * completes, terminates, over quota, quality terminates, in progress, drop-outs) and the incidence and conversion
 * rates. It reloads by itself every 30 seconds while the page is visible. The API answers counts only: no vendor
 * or client names, links, respondents, reports or money ever reach this page.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, RefreshCw, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { surveyStatusClass, surveyStatusLabel } from '@/lib/surveyStatus';
import { PageHeader } from '@/components/neon/PageHeader';
import { ErrorNote } from '@/components/Shell';

/** How often the dashboard reloads by itself while the browser tab is visible. */
export const VIEWER_REFRESH_MS = 30_000;

interface Counts {
  clicks: number;
  completes: number;
  terminates: number;
  overQuota: number;
  qualityTerminates: number;
  inProgress: number;
  dropOuts: number;
}
interface Row {
  id: string;
  name: string;
  status: string;
  published: boolean;
  firstPublishedAt: string | null;
  target: number | null;
  progress: number | null;
  counts: Counts;
  incidence: number | null;
  conversion: number | null;
  lastActivityAt: string | null;
}
export interface ViewerData {
  generatedAt: string;
  access: { startsAt: string | null; expiresAt: string | null };
  totals: Counts;
  incidence: number | null;
  conversion: number | null;
  surveys: Row[];
}

const n = (v: number) => v.toLocaleString();
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** The count columns, in table order, with the hint shown on hover. */
const COLUMNS: Array<{ key: keyof Counts; label: string; hint: string }> = [
  { key: 'clicks', label: 'Clicks', hint: 'Everyone who opened the survey link, also those turned away at the start' },
  { key: 'completes', label: 'Completes', hint: 'Finished the survey and qualified' },
  { key: 'terminates', label: 'Terminates', hint: 'Screened out by the survey questions' },
  { key: 'overQuota', label: 'Over quota', hint: 'Stopped because their quota group was already full' },
  { key: 'qualityTerminates', label: 'Quality fails', hint: 'Stopped by quality or security checks, or as duplicates' },
  { key: 'inProgress', label: 'In progress', hint: 'Answering right now or not finished yet' },
  { key: 'dropOuts', label: 'Drop-outs', hint: 'Left before finishing' },
];

// ADR 0085: viewers only ever get Live, On hold and Closed surveys.
const STATUS_FILTERS = ['ALL', 'LIVE', 'PAUSED', 'CLOSED'] as const;

export function ViewerStatus() {
  const [data, setData] = useState<ViewerData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number]>('ALL');
  const [q, setQ] = useState('');
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      setData(await api<ViewerData>('/viewer/surveys'));
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, VIEWER_REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.surveys ?? []).filter((s) => (status === 'ALL' || s.status === status) && (!term || s.name.toLowerCase().includes(term)));
  }, [data, status, q]);
  const countOf = (st: string) => (data?.surveys ?? []).filter((s) => st === 'ALL' || s.status === st).length;
  const t = data?.totals;

  return (
    <div className="stack sc-viewer" data-testid="viewer-status">
      <PageHeader
        icon={Activity}
        tone={2}
        title="Survey status"
        help="page.viewerStatus"
        actions={
          <span className="row sc-viewer-refresh" style={{ gap: 8 }}>
            <span className="muted small" aria-live="polite" data-testid="viewer-updated">
              {data ? `Updated ${new Date(data.generatedAt).toLocaleTimeString()}` : 'Loading…'}
            </span>
            <button type="button" onClick={() => void load()} disabled={loading} aria-label="Refresh now">
              <RefreshCw size={14} aria-hidden="true" className={loading ? 'spin' : undefined} /> Refresh
            </button>
          </span>
        }
      >
        Live status of the surveys shared with you. Numbers refresh by themselves every 30 seconds.
      </PageHeader>
      <ErrorNote error={error} />
      {data?.access.expiresAt ? (
        <p className="muted small" style={{ margin: 0 }} data-testid="viewer-access-until">
          Your access lasts until {day(data.access.expiresAt)}.
        </p>
      ) : null}

      {t ? (
        <dl className="sc-viewer-kpis" aria-label="Totals of all your surveys" data-testid="viewer-totals">
          {COLUMNS.map((c) => (
            <div key={c.key} className={`sc-viewer-kpi k-${c.key}`} title={c.hint}>
              <dt>{c.label}</dt>
              <dd>{n(t[c.key])}</dd>
            </div>
          ))}
          <div className="sc-viewer-kpi" title="Completes ÷ (completes + terminates)">
            <dt>Incidence</dt>
            <dd>{pct(data.incidence)}</dd>
          </div>
          <div className="sc-viewer-kpi" title="Completes ÷ clicks">
            <dt>Conversion</dt>
            <dd>{pct(data.conversion)}</dd>
          </div>
        </dl>
      ) : null}

      <section className="panel stack" style={{ gap: 10 }}>
        <div className="row sc-viewer-filters" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="row" role="tablist" aria-label="Survey status" style={{ gap: 4, flexWrap: 'wrap' }}>
            {STATUS_FILTERS.filter((s) => s === 'ALL' || countOf(s) > 0).map((s) => (
              <button
                key={s}
                type="button"
                role="tab"
                aria-selected={status === s}
                className={`sc-viewer-tab${status === s ? ' on' : ''}`}
                onClick={() => setStatus(s)}
              >
                {s === 'ALL' ? 'All' : surveyStatusLabel(s)} <span className="muted">{countOf(s)}</span>
              </button>
            ))}
          </div>
          <label className="sc-viewer-search">
            <Search size={14} aria-hidden="true" />
            <input type="search" placeholder="Find a survey" aria-label="Find a survey" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        <div className="sc-team-scroll">
          <table className="data sc-viewer-table" data-testid="viewer-table">
            <thead>
              <tr>
                <th scope="col">Survey</th>
                <th scope="col">Progress</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col" className="num" title={c.hint}>
                    {c.label}
                  </th>
                ))}
                <th scope="col" className="num" title="Completes ÷ (completes + terminates)">
                  Incidence
                </th>
                <th scope="col" className="num" title="Completes ÷ clicks">
                  Conversion
                </th>
                <th scope="col" className="sc-viewer-last">
                  Last activity
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} data-testid={`viewer-row-${s.id}`}>
                  <th scope="row">
                    {s.name}
                    <span className="muted small sc-viewer-sub">
                      <span className={`badge ${surveyStatusClass(s.status)}`} data-testid="viewer-row-status">
                        {surveyStatusLabel(s.status)}
                      </span>{' '}
                      {s.firstPublishedAt ? `Launched ${day(s.firstPublishedAt)}` : 'Not launched yet'}
                    </span>
                  </th>
                  <td className="sc-viewer-progress">
                    {s.target ? (
                      <>
                        <span className="small">
                          {n(s.counts.completes)} / {n(s.target)}
                        </span>
                        <span className="nx-meter" role="progressbar" aria-label={`Progress of ${s.name}`} aria-valuenow={s.progress ?? 0}>
                          <span style={{ width: `${Math.min(100, s.progress ?? 0)}%` }} />
                        </span>
                      </>
                    ) : (
                      <span className="muted small">No target</span>
                    )}
                  </td>
                  {COLUMNS.map((c) => (
                    <td key={c.key} className="num" data-col={c.key}>
                      {n(s.counts[c.key])}
                    </td>
                  ))}
                  <td className="num">{pct(s.incidence)}</td>
                  <td className="num">{pct(s.conversion)}</td>
                  <td className="small sc-viewer-last">{when(s.lastActivityAt)}</td>
                </tr>
              ))}
              {data && rows.length === 0 ? (
                <tr>
                  <td colSpan={COLUMNS.length + 5} className="muted">
                    {data.surveys.length === 0
                      ? 'No surveys are shared with you yet. Ask your SampCode contact to add them.'
                      : 'No survey matches this filter.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Totals only. Test interviews are left out.
        </p>
      </section>
    </div>
  );
}
