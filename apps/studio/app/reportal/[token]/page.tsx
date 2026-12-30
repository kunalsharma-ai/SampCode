'use client';
/**
 * Issue #145: the reportal page of a survey (/reportal/<token>), outside the studio shell so clients can open it.
 * A public link shows the report to anyone; a members-only link asks for sign-in and then shows it to members who
 * can see the survey.
 */
import Link from 'next/link';
import { use, useEffect, useState } from 'react';

interface Report {
  generatedAt: string;
  survey: {
    name: string;
    title: string;
    client: string | null;
    status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
    archived: boolean;
    published: boolean;
    liveVersion: number | null;
    firstPublishedAt: string | null;
    lastPublishedAt: string | null;
  };
  target: number | null;
  progress: number | null;
  counts: {
    started: number;
    completes: number;
    terminates: number;
    quotaFull: number;
    qualityFail: number;
    inProgress: number;
    other: number;
  };
  completionRate: number | null;
  incidenceRate: number | null;
  medianSeconds: number | null;
  lastResponseAt: string | null;
  daily: Array<{ date: string; starts: number; completes: number }>;
  vendors: Array<{ name: string; starts: number; completes: number; terminates: number; quotaFull: number }>;
}

type State = { kind: 'loading' } | { kind: 'report'; report: Report } | { kind: 'sign-in' } | { kind: 'missing'; message: string };

const STATUS: Record<string, string> = { DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'On hold', CLOSED: 'Closed', INVOICING: 'Invoicing' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const minutes = (s: number | null) => (s === null ? '—' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`);

async function getJson(path: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

export default function ReportalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [state, setState] = useState<State>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    const load = async () => {
      const t = encodeURIComponent(token);
      let r = await getJson(`/api/public/reportal/${t}`);
      // Members-only link: try again as the signed-in member.
      if (r.status === 401) {
        r = await getJson(`/api/reportal/${t}`);
        if (r.status === 401) return live && setState({ kind: 'sign-in' });
      }
      if (!live) return;
      if (r.status === 200) setState({ kind: 'report', report: r.body as unknown as Report });
      else setState({ kind: 'missing', message: String(r.body.message ?? 'This report is not available.') });
    };
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [token]);

  return (
    <main className="sc-reportal" data-testid="reportal-page">
      {state.kind === 'loading' ? <p className="muted">Loading the report…</p> : null}
      {state.kind === 'sign-in' ? (
        <section className="panel stack" data-testid="reportal-sign-in">
          <h1>Sign in to see this report</h1>
          <p className="muted">This reportal link is for members of the organization who can see the survey.</p>
          <Link className="btn primary" href={`/login?next=${encodeURIComponent(`/reportal/${token}`)}`}>
            Sign in
          </Link>
        </section>
      ) : null}
      {state.kind === 'missing' ? (
        <section className="panel stack">
          <h1>Report not available</h1>
          <p className="muted">{state.message}</p>
        </section>
      ) : null}
      {state.kind === 'report' ? <ReportView r={state.report} /> : null}
    </main>
  );
}

function ReportView({ r }: { r: Report }) {
  const c = r.counts;
  const peak = Math.max(1, ...r.daily.map((d) => d.starts));
  return (
    <div className="stack">
      <header className="panel stack" style={{ gap: 4 }}>
        <span className="muted small">Survey status report{r.survey.client ? ` · ${r.survey.client}` : ''}</span>
        <h1 style={{ margin: 0 }}>{r.survey.title}</h1>
        {r.survey.title !== r.survey.name ? <span className="muted">{r.survey.name}</span> : null}
        <span className="row small" style={{ gap: 8 }}>
          <span className={`badge ${r.survey.status.toLowerCase()}`} data-testid="reportal-status">
            {STATUS[r.survey.status] ?? r.survey.status}
          </span>
          {r.survey.archived ? <span className="badge">archived</span> : null}
          <span data-testid="reportal-published">
            {r.survey.published
              ? `Version ${r.survey.liveVersion} published ${when(r.survey.lastPublishedAt)} (first ${when(r.survey.firstPublishedAt)})`
              : 'Not published yet'}
          </span>
        </span>
      </header>

      <section className="sc-reportal-kpis" aria-label="Key numbers">
        <Kpi
          label="Completes"
          value={r.target ? `${c.completes} / ${r.target}` : String(c.completes)}
          sub={r.progress !== null ? `${r.progress}% of target` : 'No target set'}
          testId="reportal-completes"
        />
        <Kpi label="Started" value={String(c.started)} sub={`${c.inProgress} in progress`} />
        <Kpi label="Completion rate" value={r.completionRate === null ? '—' : `${r.completionRate}%`} sub="Completes of all starts" />
        <Kpi
          label="Incidence rate"
          value={r.incidenceRate === null ? '—' : `${r.incidenceRate}%`}
          sub="Completes of completes + terminates"
        />
        <Kpi label="Median length" value={minutes(r.medianSeconds)} sub="Of completed interviews" />
        <Kpi label="Last response" value={when(r.lastResponseAt)} sub=" " />
      </section>
      {r.target ? (
        <div
          className="sc-reportal-bar"
          role="progressbar"
          aria-label="Completes against target"
          aria-valuenow={r.progress ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${Math.min(100, r.progress ?? 0)}%` }} />
        </div>
      ) : null}

      <div className="grid2">
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Outcomes</h2>
          <table className="data" data-testid="reportal-outcomes">
            <tbody>
              {(
                [
                  ['Completes', c.completes],
                  ['Terminates', c.terminates],
                  ['Quota full', c.quotaFull],
                  ['Quality and security rejects', c.qualityFail],
                  ['In progress', c.inProgress],
                  ['Other', c.other],
                ] as Array<[string, number]>
              ).map(([label, n]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td className="num">{n}</td>
                  <td className="num muted">{c.started ? `${Math.round((n / c.started) * 100)}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel stack">
          <h2 style={{ margin: 0 }}>Last 14 days</h2>
          <table className="data small" data-testid="reportal-daily">
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Starts</th>
                <th scope="col" className="num">
                  Completes
                </th>
              </tr>
            </thead>
            <tbody>
              {r.daily.map((d) => (
                <tr key={d.date}>
                  <td>
                    {new Date(`${d.date}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}
                  </td>
                  <td>
                    <span className="sc-reportal-spark" style={{ width: `${(d.starts / peak) * 100}%` }} aria-hidden="true" /> {d.starts}
                  </td>
                  <td className="num">{d.completes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="panel stack">
        <h2 style={{ margin: 0 }}>By source</h2>
        {r.vendors.length === 0 ? (
          <p className="muted">No responses yet.</p>
        ) : (
          <table className="data" data-testid="reportal-vendors">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col" className="num">
                  Starts
                </th>
                <th scope="col" className="num">
                  Completes
                </th>
                <th scope="col" className="num">
                  Terminates
                </th>
                <th scope="col" className="num">
                  Quota full
                </th>
              </tr>
            </thead>
            <tbody>
              {r.vendors.map((v) => (
                <tr key={v.name}>
                  <td>{v.name}</td>
                  <td className="num">{v.starts}</td>
                  <td className="num">{v.completes}</td>
                  <td className="num">{v.terminates}</td>
                  <td className="num">{v.quotaFull}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="muted small">Updated {when(r.generatedAt)}. The page refreshes every minute. Test responses are not counted.</p>
    </div>
  );
}

function Kpi({ label, value, sub, testId }: { label: string; value: string; sub: string; testId?: string }) {
  return (
    <div className="panel sc-reportal-kpi" data-testid={testId}>
      <div className="muted small">{label}</div>
      <div className="sc-reportal-value">{value}</div>
      <div className="muted small">{sub}</div>
    </div>
  );
}
