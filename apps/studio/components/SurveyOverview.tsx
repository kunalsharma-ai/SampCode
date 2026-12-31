'use client';
/**
 * Survey dashboard, the Overview tab (round 2 redesign, Kunal 2026-12-31): opening a published survey shows its
 * whole status first — title, description, status, client; completes against the target, completion rate,
 * incidence, interview length; outcomes; daily starts and completes; question-wise answers; vendors and
 * countries; invitations; the survey's own activity; and buttons to the tabs that act on it. All numbers come
 * from GET /api/surveys/:id/fieldwork and GET /api/dashboard/surveys/:id (real respondents only, tests left out).
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BarChart3, Building2, CalendarDays, ClipboardCheck, Globe2, Mail, Share2, ShieldCheck, Target, Users } from 'lucide-react';
import type { SurveyDefinition } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { TrendChart } from '@/components/neon/Charts';
import { Ring } from '@/components/neon/DashGlance';

interface Fieldwork {
  total: {
    starts: number;
    counts: Record<string, number>;
    incidence: number | null;
    completionRate: number | null;
    medianLoiSeconds: number | null;
    averageQualityScore: number | null;
    pendingReview: number;
  };
  dropOff: Array<{ pageId: string; count: number }>;
}
interface Overview {
  client: { id: string | null; name: string | null } | null;
  trend: Array<{ date: string; starts: number; completes: number }>;
  answered: Record<string, number>;
  vendors: Array<{
    id: string | null;
    name: string | null;
    code: string | null;
    companyId: string | null;
    status: string | null;
    starts: number;
    completes: number;
  }>;
  countries: Array<{ code: string; count: number }>;
  invitations: { queued: number; sent: number; failed: number; skipped: number } | null;
  activity: Array<{ at: string; action: string; who: string | null }>;
}

const fmt = (n: number) => n.toLocaleString();
const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const loi = (s: number | null) => (!s ? '–' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60 ? `${s % 60} s` : ''}`.trim());
const date = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

const OUTCOMES: Array<{ key: string; label: string; color: string }> = [
  { key: 'complete', label: 'Complete', color: 'var(--q-good)' },
  { key: 'in_progress', label: 'In progress', color: 'var(--q-info)' },
  { key: 'terminate', label: 'Screened out', color: 'var(--q-warn)' },
  { key: 'quota_full', label: 'Quota full', color: 'color-mix(in srgb, var(--q-warn) 55%, var(--q-bad))' },
  { key: 'quality_fail', label: 'Quality fail', color: 'var(--q-bad)' },
  { key: 'security_reject', label: 'Security', color: 'color-mix(in srgb, var(--q-bad) 70%, #000)' },
  { key: 'duplicate', label: 'Duplicate', color: 'color-mix(in srgb, var(--q-text-muted) 70%, var(--q-bad))' },
  { key: 'partial', label: 'Partial', color: 'var(--q-text-muted)' },
  { key: 'technical_error', label: 'Error', color: 'color-mix(in srgb, var(--q-text) 40%, transparent)' },
];

const ACTION: Record<string, string> = {
  'survey.publish': 'published a version',
  'survey.status': 'changed the status',
  'survey.target': 'set the completes target',
  'survey.countries': 'changed the countries',
  'survey.qa.run': 'ran a QA test',
  'survey.rename': 'renamed the survey',
  'survey.duplicate': 'copied the survey',
  'survey.security': 'changed the security checks',
  'survey.reportal': 'changed the reportal link',
  'survey.rdg': 'made random test data',
  'survey.export': 'downloaded the data',
  'report.export': 'downloaded a report',
  'distribution.create': 'sent email or SMS invitations',
  'cati.cases_add': 'added phone numbers to call',
  'phone.interviewers_set': 'chose phone interviewers',
  'capi.assign': 'assigned face-to-face interviewers',
};

export interface OverviewTarget {
  id: string;
  name: string;
  description?: string | null;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  createdAt?: string;
  firstPublishedAt?: string | null;
  targetCompletes?: number | null;
}

export function SurveyOverview({
  survey,
  def,
  tabs,
  onGo,
}: {
  survey: OverviewTarget;
  def: SurveyDefinition | null;
  /** Tabs this member can open now; the action buttons only offer these. */
  tabs: string[];
  onGo: (tab: string) => void;
}) {
  const [fw, setFw] = useState<Fieldwork | null>(null);
  const [ov, setOv] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    Promise.all([api<Fieldwork>(`/surveys/${survey.id}/fieldwork`), api<Overview>(`/dashboard/surveys/${survey.id}`)]).then(
      ([f, o]) => {
        if (!on) return;
        setFw(f);
        setOv(o);
      },
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [survey.id]);

  const t = fw?.total;
  const client = ov?.client ?? null;
  const completes = t?.counts.complete ?? 0;
  const target = survey.targetCompletes ?? null;
  const title = def?.title && def.title !== survey.name ? def.title : null;
  const questions = (def?.pages ?? []).flatMap((p) =>
    p.questions.map((q) => ({ id: q.id, page: p.id, text: plain(String((q as { text?: string }).text ?? '')) })),
  );
  const maxAnswered = Math.max(1, t?.starts ?? 0, ...questions.map((q) => ov?.answered[q.id] ?? 0));
  const actions: Array<[string, string, typeof Share2]> = (
    [
      ['share', 'Links & sharing', Share2],
      ['vendors', 'Vendors', Building2],
      ['quality', 'Review quality', ShieldCheck],
      ['results', 'Quotas & data', ClipboardCheck],
      ['analysis', 'Analysis', BarChart3],
    ] as Array<[string, string, typeof Share2]>
  ).filter(([k]) => tabs.includes(k));

  return (
    <div className="au-sd" data-testid="survey-overview">
      <section className="au-sd-hero">
        <div className="au-sd-hero-text">
          {/* The name is already in the top card; this banner names the view instead of repeating it. */}
          <span className="au-sd-eyebrow">
            <span className={`badge ${survey.status.toLowerCase()}`}>{surveyStatusLabel(survey.status)}</span> Survey dashboard
          </span>
          <h2>Everything about this survey at a glance</h2>
          {title ? <p className="au-sd-sub">Respondents see: {title}</p> : null}
          {survey.description ? <p className="au-sd-desc">{survey.description}</p> : null}
          <dl className="au-sd-facts">
            {client?.name ? (
              <div>
                <dt>Client</dt>
                <dd>{client.id ? <Link href={`/companies/${client.id}`}>{client.name}</Link> : client.name}</dd>
              </div>
            ) : null}
            <div>
              <dt>Created</dt>
              <dd>{date(survey.createdAt)}</dd>
            </div>
            <div>
              <dt>First published</dt>
              <dd>{date(survey.firstPublishedAt)}</dd>
            </div>
            <div>
              <dt>Questions</dt>
              <dd>{questions.length}</dd>
            </div>
          </dl>
        </div>
        {actions.length ? (
          <nav className="au-sd-actions" aria-label="Survey actions">
            {actions.map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => onGo(k)} data-testid={`overview-go-${k}`}>
                <Icon size={15} aria-hidden="true" /> {label}
              </button>
            ))}
          </nav>
        ) : null}
      </section>

      {failed ? <p className="issue warning">The survey&apos;s numbers could not be loaded. Reload the page to try again.</p> : null}

      <section className="au-sd-kpis" aria-label="Key numbers">
        <Ring
          value={target ? (completes / target) * 100 : null}
          label="Completes"
          sub={target ? `${fmt(completes)} of ${fmt(target)} needed` : `${fmt(completes)} so far · no target set`}
          tone="a"
          testId="overview-completes"
        />
        <Ring
          value={t?.completionRate ?? null}
          label="Completion rate"
          sub={`of ${fmt(t?.starts ?? 0)} people who started`}
          tone="b"
          testId="overview-rate"
        />
        <Ring value={t?.incidence ?? null} label="Incidence" sub="qualified of those screened" tone="c" testId="overview-incidence" />
        <div className="au-sd-stats">
          <div>
            <span className="au-sd-num">{fmt(t?.starts ?? 0)}</span>
            <span>started</span>
          </div>
          <div>
            <span className="au-sd-num">{fmt(t?.counts.in_progress ?? 0)}</span>
            <span>still answering</span>
          </div>
          <div>
            <span className="au-sd-num">{loi(t?.medianLoiSeconds ?? null)}</span>
            <span>median length</span>
          </div>
          <div>
            <span className="au-sd-num">{fmt(t?.pendingReview ?? 0)}</span>
            <span>waiting for review</span>
          </div>
        </div>
      </section>

      <section className="au-sd-outcomes" aria-labelledby="sd-outcomes">
        <h3 id="sd-outcomes">Where respondents ended</h3>
        <div className="au-sd-bar" role="img" aria-label={OUTCOMES.map((o) => `${o.label} ${t?.counts[o.key] ?? 0}`).join(', ')}>
          {OUTCOMES.filter((o) => t?.counts[o.key]).map((o) => (
            <span
              key={o.key}
              style={{ flexGrow: t?.counts[o.key] ?? 0, background: o.color }}
              title={`${o.label}: ${fmt(t?.counts[o.key] ?? 0)}`}
            />
          ))}
          {!t?.starts ? <span className="is-empty" style={{ flexGrow: 1 }} /> : null}
        </div>
        <ul className="au-sd-legend">
          {OUTCOMES.filter((o) => t?.counts[o.key] || o.key === 'complete' || o.key === 'in_progress' || o.key === 'terminate').map((o) => (
            <li key={o.key}>
              <i style={{ background: o.color }} aria-hidden="true" /> {o.label} <b>{fmt(t?.counts[o.key] ?? 0)}</b>
            </li>
          ))}
        </ul>
      </section>

      <div className="au-sd-grid">
        <section className="au-sd-panel au-sd-trend" aria-labelledby="sd-trend">
          <h3 id="sd-trend">
            <CalendarDays size={15} aria-hidden="true" /> Last 30 days
          </h3>
          {ov ? (
            <TrendChart
              data={ov.trend}
              series={[
                { key: 'starts', label: 'Started', color: 'var(--q-accent)' },
                { key: 'completes', label: 'Completed', color: 'var(--q-good)' },
              ]}
              height={170}
              caption="Started and completed interviews per day"
            />
          ) : (
            <div className="au-skel" style={{ height: 170 }} />
          )}
        </section>

        <section className="au-sd-panel" aria-labelledby="sd-questions" data-testid="overview-questions">
          <h3 id="sd-questions">
            <Target size={15} aria-hidden="true" /> Question by question
          </h3>
          {questions.length ? (
            <ol className="au-sd-qs">
              {questions.slice(0, 30).map((q) => {
                const n = ov?.answered[q.id] ?? 0;
                return (
                  <li key={q.id}>
                    <span className="au-sd-qid">{q.id}</span>
                    <span className="au-sd-qtext" title={q.text}>
                      {q.text || q.id}
                    </span>
                    <span className="au-sd-qn">{fmt(n)} answered</span>
                    <span className="au-sd-qbar" aria-hidden="true">
                      <span style={{ width: `${(n / maxAnswered) * 100}%` }} />
                    </span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="au-muted-line">The questions show here once the survey has some.</p>
          )}
          {questions.length > 30 ? (
            <p className="au-muted-line">First 30 of {questions.length} questions. All of them are in Analysis.</p>
          ) : null}
        </section>

        <section className="au-sd-panel" aria-labelledby="sd-vendors" data-testid="overview-vendors">
          <h3 id="sd-vendors">
            <Users size={15} aria-hidden="true" /> Sample sources
          </h3>
          {ov && ov.vendors.length ? (
            <ul className="au-sd-rows">
              {ov.vendors.map((v) => (
                <li key={v.id ?? 'open'}>
                  <span className="au-sd-rname">
                    {v.id ? v.companyId ? <Link href={`/companies/${v.companyId}`}>{v.name}</Link> : v.name : 'Survey link (no vendor)'}
                    {v.code ? <small className="mono"> {v.code}</small> : null}
                  </span>
                  <span className="au-sd-rbar" aria-hidden="true">
                    <span style={{ width: `${t?.starts ? (v.starts / t.starts) * 100 : 0}%` }} />
                  </span>
                  <span className="au-sd-rnum">
                    {fmt(v.completes)} <small>of {fmt(v.starts)}</small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="au-muted-line">{ov ? 'No vendor is added yet. Add one in Vendors.' : 'Loading…'}</p>
          )}
        </section>

        <section className="au-sd-panel" aria-labelledby="sd-countries">
          <h3 id="sd-countries">
            <Globe2 size={15} aria-hidden="true" /> Countries
          </h3>
          {ov && ov.countries.length ? (
            <ul className="au-sd-rows">
              {ov.countries.slice(0, 8).map((c) => (
                <li key={c.code}>
                  <span className="au-sd-rname">{countryName(c.code)}</span>
                  <span className="au-sd-rbar" aria-hidden="true">
                    <span style={{ width: `${(c.count / Math.max(1, ov.countries[0]?.count ?? 1)) * 100}%` }} />
                  </span>
                  <span className="au-sd-rnum">{fmt(c.count)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="au-muted-line">Respondents&apos; countries show here once the network lookup (IPinfo) knows them.</p>
          )}
          {ov?.invitations ? (
            <div className="au-sd-inv" data-testid="overview-invitations">
              <h3>
                <Mail size={15} aria-hidden="true" /> Invitations
              </h3>
              <p>
                <b>{fmt(ov.invitations.sent)}</b> sent · <b>{fmt(ov.invitations.queued)}</b> waiting · <b>{fmt(ov.invitations.failed)}</b>{' '}
                failed
              </p>
            </div>
          ) : null}
        </section>

        <section className="au-sd-panel au-sd-activity" aria-labelledby="sd-activity" data-testid="overview-activity">
          <h3 id="sd-activity">Timeline</h3>
          {ov && ov.activity.length ? (
            <ol className="au-timeline">
              {ov.activity
                .filter((e, i, all) => !i || all[i - 1]!.action !== e.action || all[i - 1]!.who !== e.who)
                .map((e, i) => (
                  <li key={`${e.at}-${i}`}>
                    <span className="au-tl-dot" aria-hidden="true" />
                    <p>
                      <b>{e.who ?? 'Someone'}</b> {ACTION[e.action] ?? e.action}
                    </p>
                    <time dateTime={e.at}>
                      {new Date(e.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </time>
                  </li>
                ))}
            </ol>
          ) : (
            <p className="au-muted-line">{ov ? 'Publishing, status changes and downloads show here.' : 'Loading…'}</p>
          )}
        </section>
      </div>
    </div>
  );
}
