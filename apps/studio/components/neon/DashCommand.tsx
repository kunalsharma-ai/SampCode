'use client';
/**
 * Research command centre (Kunal 2026-12-31, dashboard master prompt): the dashboard leads with what people work
 * on every day: a slim greeting header with what needs them, one compact command bar of everyday actions, a band
 * of the key numbers, survey activity with a period switch, what needs attention and a short timeline.
 *
 * Nothing here is new data or a new process. Every number comes from GET /api/dashboard (the same summary and
 * `glance` the older cards use), every action opens a place or window that already exists, and actions are
 * offered only when this member's menu and permissions allow them. The older cards stay available under
 * Customize, so no feature is lost.
 */
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BellRing,
  CheckCircle2,
  ClipboardList,
  FileUp,
  FlaskConical,
  LayoutTemplate,
  Library,
  PenLine,
  Plus,
  Rocket,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { menuHrefs } from '@/components/Shell';
import { partOfDay } from '@/components/neon/DashGreeting';
import { dailyLine } from '@/lib/greetings/engine';
import { loadGreetingData } from '@/lib/greetings/client';
import { TrendChart } from '@/components/neon/Charts';
import type { Me } from '@/lib/api';
import type { StartMode } from '@/components/neon/CreateSurvey';
import { DASHBOARD_LOOKS, type DashboardLook } from '@/lib/dashboardLook';

type SurveyStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';

export interface CommandData {
  surveys: { total: number; byStatus: Record<SurveyStatus, number> };
  responses: { total: number; byStatus: Record<string, number>; pendingReview: number };
  trend: Array<{ date: string; starts: number; completes: number }>;
  recentSurveys: Array<{ id: string; name: string; status: SurveyStatus }>;
  attention: number | null;
}

const fmt = (n: number) => n.toLocaleString();

/** Counts up to a number once it arrives (skipped when the device asks for less motion). */
function useCountUp(value: number | null, ms = 750): number | null {
  const [shown, setShown] = useState<number | null>(value);
  const from = useRef(0);
  useEffect(() => {
    if (value == null) return setShown(null);
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still || !value) {
      from.current = value;
      return setShown(value);
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

function Count({ value }: { value: number | null }) {
  const n = useCountUp(value);
  return <>{n == null ? '–' : fmt(n)}</>;
}

/* ---------------------------------------------------------------- dashboard style switch */

/** Night Ops or Daylight Editorial: the same dashboard in two looks (remembered per user). */
export function LookSwitch({ look, onChange }: { look: DashboardLook; onChange: (l: DashboardLook) => void }) {
  return (
    <div className="cc-look" role="group" aria-label="Dashboard style" data-testid="dashboard-look">
      {DASHBOARD_LOOKS.map((l) => (
        <button key={l.id} type="button" aria-pressed={look === l.id} onClick={() => onChange(l.id)} data-testid={`look-${l.id}`}>
          <span className={`cc-look-dot is-${l.id}`} aria-hidden="true" />
          {l.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- header + command bar */

interface Action {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  onClick?: () => void;
  primary?: boolean;
}

export function CommandHeader({
  me,
  data,
  aiReady,
  onStart,
  tools,
}: {
  /** Extra controls at the end of the header row (the dashboard's Customize button). */
  tools?: ReactNode;
  me: Me | null;
  data: CommandData | null;
  /** True only when AI is configured: otherwise no AI action is offered. */
  aiReady: boolean;
  /** Opens the usual Create survey window in a mode; undefined when this member can't add surveys. */
  onStart?: (mode: StartMode) => void;
}) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  // Greetings (ADR 0095): the same line of the day as the classic greeting, so the default dashboard keeps it.
  const [line, setLine] = useState<string | null>(null);
  const meId = me?.id;
  useEffect(() => {
    if (!meId) return;
    let alive = true;
    setLine(dailyLine(null, new Date(), meId));
    void loadGreetingData(meId).then((d) => alive && d && setLine(dailyLine(d, new Date(), meId)));
    return () => {
      alive = false;
    };
  }, [meId]);
  const hrefs = menuHrefs(me);
  const first = me?.name?.trim().split(/\s+/)[0];
  const draft = data?.recentSurveys.find((s) => s.status === 'DRAFT');
  const surveysOk = hrefs.has('/surveys');

  const actions: Action[] = [];
  if (onStart) actions.push({ id: 'create', label: 'Create survey', icon: Plus, onClick: () => onStart('blank'), primary: true });
  if (surveysOk)
    actions.push({
      id: 'continue',
      label: 'Continue editing',
      icon: PenLine,
      href: draft ? `/surveys/${draft.id}` : '/surveys?status=DRAFT',
    });
  if (onStart) actions.push({ id: 'import', label: 'Import questionnaire', icon: FileUp, onClick: () => onStart('import') });
  if (hrefs.has('/library')) actions.push({ id: 'bank', label: 'Question bank', icon: Library, href: '/library' });
  if (onStart) actions.push({ id: 'template', label: 'Templates', icon: LayoutTemplate, onClick: () => onStart('template') });
  if (surveysOk) {
    actions.push({
      id: 'test',
      label: 'Test survey',
      icon: FlaskConical,
      href: draft ? `/surveys/${draft.id}?tab=qa` : '/surveys?status=DRAFT',
    });
    actions.push({ id: 'publish', label: 'Publish survey', icon: Rocket, href: draft ? `/surveys/${draft.id}` : '/surveys?status=DRAFT' });
  }
  if (hrefs.has('/reports')) actions.push({ id: 'reports', label: 'View reports', icon: BarChart3, href: '/reports' });
  if (onStart && aiReady) actions.push({ id: 'ai', label: 'Ask AI to draft', icon: Sparkles, onClick: () => onStart('ai') });

  const attention = data?.attention ?? null;
  const live = data?.surveys.byStatus.LIVE ?? null;

  return (
    <section className="cc-head" aria-labelledby="cc-title" data-testid="command-centre">
      <div className="cc-head-row">
        <div className="cc-hello">
          <p className="cc-greet" data-testid="dashboard-greeting">
            {now ? partOfDay(now.getHours()) : 'Welcome'}
            {first ? `, ${first}` : ''}
            <span className="cc-date">
              {now ? now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '\u00a0'}
            </span>
          </p>
          <h1 id="cc-title" className="cc-title">
            Research command centre
          </h1>
          {line ? (
            <p className="cc-line" data-testid="dashboard-greeting-line">
              {line}
            </p>
          ) : null}
        </div>
        <div className="cc-signals">
          {live != null ? (
            <Link href="/surveys?status=LIVE" className="cc-signal is-live" data-testid="cc-live">
              <span className="cc-pulse" aria-hidden="true" /> {fmt(live)} live
            </Link>
          ) : null}
          {attention != null ? (
            attention > 0 ? (
              <a href="#dash-attention" className="cc-signal is-alert" data-testid="cc-attention">
                <BellRing size={15} aria-hidden="true" /> {fmt(attention)} need{attention === 1 ? 's' : ''} you
              </a>
            ) : (
              <span className="cc-signal is-calm" data-testid="cc-attention">
                <CheckCircle2 size={15} aria-hidden="true" /> All clear
              </span>
            )
          ) : null}
          {onStart ? (
            <button type="button" className="primary cc-new" onClick={() => onStart('blank')} data-testid="hero-create-survey">
              <Plus size={17} aria-hidden="true" /> New survey
            </button>
          ) : null}
          {tools}
        </div>
      </div>
      {actions.length ? (
        <nav className="cc-bar" aria-label="Quick actions">
          {actions
            .filter((a) => a.id !== 'create')
            .map((a, i) => {
              const inner = (
                <>
                  <span className="cc-act-icon" aria-hidden="true">
                    <a.icon size={17} />
                  </span>
                  <span className="cc-act-label">{a.label}</span>
                </>
              );
              const style = { '--i': i } as React.CSSProperties;
              return a.href ? (
                <Link key={a.id} href={a.href} className={`cc-act tone-${i % 6}`} style={style} data-testid={`cc-${a.id}`}>
                  {inner}
                </Link>
              ) : (
                <button
                  key={a.id}
                  type="button"
                  className={`cc-act tone-${i % 6}`}
                  style={style}
                  onClick={a.onClick}
                  data-testid={`cc-${a.id}`}
                >
                  {inner}
                </button>
              );
            })}
        </nav>
      ) : null}
    </section>
  );
}

/* ---------------------------------------------------------------- performance band */

const STATUS_BAR: Array<{ key: SurveyStatus; label: string; href: string }> = [
  { key: 'LIVE', label: 'Live', href: '/surveys?status=LIVE' },
  { key: 'DRAFT', label: 'Draft', href: '/surveys?status=DRAFT' },
  { key: 'PAUSED', label: 'On hold', href: '/surveys?status=PAUSED' },
  { key: 'CLOSED', label: 'Closed', href: '/surveys?status=CLOSED' },
  { key: 'INVOICING', label: 'Invoicing', href: '/surveys?status=INVOICING' },
];

/** Field numbers for the orbit: responses started in the last 7 days and live surveys' completes against their targets. */
export interface Orbit {
  week: number;
  done: number;
  target: number;
}

/** The hero of the band: a lit ring that fills with field progress, the week's responses in the middle. */
function OrbitRing({ orbit }: { orbit: Orbit | null }) {
  const pct = orbit && orbit.target ? Math.min(100, Math.round((orbit.done / orbit.target) * 100)) : null;
  const r = 94;
  const c = 2 * Math.PI * r;
  return (
    <Link href="/surveys?status=LIVE" className="cc-orbit" data-testid="band-orbit">
      <span className="cc-orbit-ring is-outer" aria-hidden="true">
        <i />
      </span>
      <span className="cc-orbit-ring is-inner" aria-hidden="true">
        <i />
      </span>
      <svg
        className="cc-orbit-svg"
        viewBox="0 0 216 216"
        role="img"
        aria-label={
          pct == null ? 'No completes target set on a live survey' : `Field progress ${pct}%: ${orbit!.done} of ${orbit!.target} completes`
        }
      >
        <defs>
          <linearGradient id="cc-orbit-grad" x1="0" x2="1" y1="0" y2="1">
            <stop offset="0" stopColor="#22d3ee" />
            <stop offset="1" stopColor="#a855f7" />
          </linearGradient>
        </defs>
        <circle cx="108" cy="108" r={r} className="cc-orbit-track" />
        <circle
          cx="108"
          cy="108"
          r={r}
          className="cc-orbit-fill"
          strokeDasharray={`${((pct ?? 0) / 100) * c} ${c}`}
          transform="rotate(-90 108 108)"
        />
      </svg>
      <span className="cc-orbit-core">
        <b>
          <Count value={orbit ? orbit.week : null} />
        </b>
        <span>responses this week</span>
        {pct == null ? (
          <em>no completes target set</em>
        ) : (
          <>
            <em>field {pct}% complete</em>
            <em>
              {fmt(orbit!.done)} of {fmt(orbit!.target)}
            </em>
          </>
        )}
      </span>
    </Link>
  );
}

export function PerformanceBand({ data, orbit }: { data: CommandData | null; orbit?: Orbit | null }) {
  const s = data?.surveys;
  const completed = s ? s.byStatus.CLOSED + s.byStatus.INVOICING : null;
  const completes = data?.responses.byStatus.COMPLETE ?? null;
  const rate = data && data.responses.total ? Math.round(((completes ?? 0) / data.responses.total) * 100) : null;
  const metrics: Array<{ id: string; label: string; value: number | null; note: ReactNode; href: string; tone: string }> = [
    { id: 'surveys', label: 'Total surveys', value: s?.total ?? null, note: 'in this workspace', href: '/surveys', tone: 'indigo' },
    {
      id: 'active',
      label: 'Active',
      value: s?.byStatus.LIVE ?? null,
      note: 'live in field now',
      href: '/surveys?status=LIVE',
      tone: 'cyan',
    },
    { id: 'completed', label: 'Completed', value: completed, note: 'closed or invoicing', href: '/surveys?status=CLOSED', tone: 'violet' },
    {
      id: 'responses',
      label: 'Responses',
      value: data?.responses.total ?? null,
      note: rate == null ? 'none yet' : `${rate}% completed`,
      href: '/surveys?sort=responses',
      tone: 'blue',
    },
    {
      id: 'pending',
      label: 'Pending',
      value: s?.byStatus.DRAFT ?? null,
      note: 'drafts not launched',
      href: '/surveys?status=DRAFT',
      tone: 'sky',
    },
    {
      id: 'attention',
      label: 'Need attention',
      value: data?.attention ?? null,
      note: data?.attention ? 'see the list' : 'nothing waiting',
      href: '#dash-attention',
      tone: data?.attention ? 'amber' : 'green',
    },
  ];
  const total = s ? STATUS_BAR.reduce((n, b) => n + s.byStatus[b.key], 0) : 0;
  return (
    <section
      className={`cc-band${orbit !== undefined ? ' has-orbit' : ''}`}
      aria-label="Business performance"
      data-testid="performance-band"
    >
      {orbit !== undefined ? <OrbitRing orbit={orbit} /> : null}
      <div className="cc-band-main">
        <div className="cc-metrics">
          {metrics.map((m, i) =>
            m.href.startsWith('#') ? (
              <a
                key={m.id}
                href={m.href}
                className={`cc-metric tone-${m.tone}`}
                style={{ '--i': i } as React.CSSProperties}
                data-testid={`band-${m.id}`}
              >
                <span className="cc-metric-label">{m.label}</span>
                <span className="cc-metric-value">
                  <Count value={m.value} />
                </span>
                <span className="cc-metric-note">{m.note}</span>
              </a>
            ) : (
              <Link
                key={m.id}
                href={m.href}
                className={`cc-metric tone-${m.tone}`}
                style={{ '--i': i } as React.CSSProperties}
                data-testid={`band-${m.id}`}
              >
                <span className="cc-metric-label">{m.label}</span>
                <span className="cc-metric-value">
                  <Count value={m.value} />
                </span>
                <span className="cc-metric-note">{m.note}</span>
              </Link>
            ),
          )}
        </div>
        {s && total ? (
          <div className="cc-mix">
            <div className="cc-mix-bar" role="img" aria-label={STATUS_BAR.map((b) => `${b.label}: ${s.byStatus[b.key]}`).join(', ')}>
              {STATUS_BAR.filter((b) => s.byStatus[b.key]).map((b) => (
                <span key={b.key} className={`st-${b.key.toLowerCase()}`} style={{ flexGrow: s.byStatus[b.key] }} />
              ))}
            </div>
            <ul className="cc-mix-legend">
              {STATUS_BAR.map((b) => (
                <li key={b.key}>
                  <Link href={b.href}>
                    <i className={`st-${b.key.toLowerCase()}`} aria-hidden="true" /> {b.label} <b>{fmt(s.byStatus[b.key])}</b>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- activity with a period switch */

const PERIODS = [7, 14, 30] as const;

export function ActivityPanel({ trend, live }: { trend: CommandData['trend'] | null; live?: ReactNode }) {
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
  const slice = useMemo(() => (trend ? trend.slice(-days) : null), [trend, days]);
  const started = slice?.reduce((n, d) => n + d.starts, 0) ?? null;
  const done = slice?.reduce((n, d) => n + d.completes, 0) ?? null;
  return (
    <section className="cc-panel cc-activity" aria-labelledby="cc-activity-title" data-testid="survey-activity">
      <div className="cc-panel-head">
        <h2 id="cc-activity-title">Survey activity</h2>
        <div className="cc-periods" role="group" aria-label="Time period">
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={days === p} onClick={() => setDays(p)} data-testid={`period-${p}`}>
              {p} days
            </button>
          ))}
        </div>
      </div>
      <dl className="cc-activity-sum">
        <div>
          <dt>Responses started</dt>
          <dd>
            <Count value={started} />
          </dd>
        </div>
        <div>
          <dt>Completed</dt>
          <dd>
            <Count value={done} />
          </dd>
        </div>
        <div>
          <dt>Completion rate</dt>
          <dd>{started ? `${Math.round(((done ?? 0) / started) * 100)}%` : '–'}</dd>
        </div>
      </dl>
      {slice ? (
        <TrendChart
          data={slice}
          height={200}
          caption={`Responses started and completed per day, last ${days} days`}
          series={[
            { key: 'starts', label: 'Started', color: 'var(--viz-2)' },
            { key: 'completes', label: 'Completed', color: 'var(--viz-1)' },
          ]}
        />
      ) : (
        <div className="au-skel" style={{ height: 200 }} />
      )}
      {live ? <div className="cc-live">{live}</div> : null}
    </section>
  );
}

/** A plain panel shell for the attention list and the timeline. */
export function CommandPanel({
  id,
  title,
  icon: Icon,
  children,
  testId,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  testId: string;
}) {
  return (
    <section className="cc-panel cc-side" id={id} aria-labelledby={`${id}-title`} data-testid={testId}>
      <h2 id={`${id}-title`} className="cc-side-title">
        <Icon size={17} aria-hidden="true" /> {title}
      </h2>
      {children}
    </section>
  );
}

export { AlertTriangle as AttentionIcon, ClipboardList as TimelineIcon };
