'use client';
/**
 * "At a glance" (round 2 redesign, Kunal 2026-12-31): the whole workspace's status in one airy card — what is
 * happening (field progress, completion rate, this week against last week), how surveys are spread by status,
 * what needs someone now, live surveys' progress, the latest activity, and the organization's companies,
 * fieldwork calls, automation and reports. Every number comes from GET /api/dashboard (`glance` and the counts the
 * dashboard already had); a part whose page the member can't open is left out, so no link leads nowhere.
 */
import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  CheckCircle2,
  Hourglass,
  PauseCircle,
  PhoneCall,
  Rocket,
  Target,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import { menuHrefs } from '@/components/Shell';
import type { Me } from '@/lib/api';

type SurveyStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
type Named = { id: string; name: string };

export interface Glance {
  live: Array<{ id: string; name: string; responses: number; completes: number; target: number | null }>;
  field: { completes: number; target: number; surveys: number };
  attention: Array<{ kind: 'review' | 'no_responses' | 'near_target' | 'paused' | 'unlaunched'; count: number; surveys: Named[] }>;
  companies: { clients: number; vendors: number; both: number } | null;
  automation: { rules: number; enabled: number; lastFiredAt: string | null } | null;
  calls: { waiting: number; callbacks: number; last7Days: number } | null;
  completesThisMonth: number;
  week: { starts: number; previous: number; completes: number; previousCompletes: number };
  activity: Array<{ at: string; action: string; who: string | null; entityType: string; entityId: string; name: string | null }>;
}

export interface GlanceTotals {
  byStatus: Record<SurveyStatus, number>;
  responses: number;
  completes: number;
  generatedAt: string;
}

const fmt = (n: number) => n.toLocaleString();

/** Status colours match the survey status badges (Live green, Hold amber, Draft blue, Closed red). */
const STATUS: Array<{ key: SurveyStatus; label: string; color: string }> = [
  { key: 'LIVE', label: 'Live', color: 'var(--au-st-live, #16a34a)' },
  { key: 'DRAFT', label: 'Draft', color: 'var(--au-st-draft, #2563eb)' },
  { key: 'PAUSED', label: 'On hold', color: 'var(--au-st-hold, #d97706)' },
  { key: 'CLOSED', label: 'Closed', color: 'var(--au-st-closed, #dc2626)' },
  { key: 'INVOICING', label: 'Invoicing', color: 'var(--au-st-invoice, #7c3aed)' },
];

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/** A single-value ring (0-100 %). */
export function Ring({
  value,
  label,
  sub,
  tone = 'a',
  testId,
}: {
  value: number | null;
  label: string;
  sub: ReactNode;
  tone?: 'a' | 'b' | 'c';
  testId?: string;
}) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const p = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <figure className={`au-ring tone-${tone}`} data-testid={testId}>
      <svg
        viewBox="0 0 110 110"
        width="118"
        height="118"
        role="img"
        aria-label={`${label}: ${value == null ? 'not available yet' : `${Math.round(p)}%`}`}
      >
        <circle cx="55" cy="55" r={r} className="au-ring-track" />
        {p > 0 ? (
          <circle cx="55" cy="55" r={r} className="au-ring-fill" strokeDasharray={`${(p / 100) * c} ${c}`} transform="rotate(-90 55 55)" />
        ) : null}
        <text x="55" y="56" className="au-ring-value" textAnchor="middle" dominantBaseline="middle">
          {value == null ? '–' : `${Math.round(p)}%`}
        </text>
      </svg>
      <figcaption>
        <strong>{label}</strong>
        <span>{sub}</span>
      </figcaption>
    </figure>
  );
}

/** "+12% vs last week" with an arrow; no arrow when there is nothing to compare. */
function Trend({ now, before, label }: { now: number; before: number; label: string }) {
  const diff = before ? Math.round(((now - before) / before) * 100) : null;
  const up = diff != null && diff >= 0;
  return (
    <div className="au-trend">
      <span className="au-trend-num">{fmt(now)}</span>
      <span className="au-trend-label">{label}</span>
      {diff == null ? (
        <span className="au-trend-chip is-flat">{now ? 'new this week' : 'none yet'}</span>
      ) : (
        <span className={`au-trend-chip ${up ? 'is-up' : 'is-down'}`}>
          {up ? <ArrowUpRight size={13} aria-hidden="true" /> : <ArrowDownRight size={13} aria-hidden="true" />}
          {Math.abs(diff)}% vs last week
        </span>
      )}
    </div>
  );
}

function StatusRing({ byStatus }: { byStatus: Record<SurveyStatus, number> }) {
  const total = STATUS.reduce((n, s) => n + (byStatus[s.key] ?? 0), 0);
  const r = 44;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="au-status-ring" data-testid="glance-status">
      <svg viewBox="0 0 110 110" width="118" height="118" role="img" aria-label={`${total} surveys by status`}>
        <circle cx="55" cy="55" r={r} className="au-ring-track" />
        {STATUS.filter((s) => byStatus[s.key]).map((s) => {
          const len = (byStatus[s.key] / Math.max(1, total)) * c;
          const el = (
            <circle
              key={s.key}
              cx="55"
              cy="55"
              r={r}
              className="au-ring-seg"
              stroke={s.color}
              strokeDasharray={`${Math.max(0, len - (total > byStatus[s.key] ? 3 : 0))} ${c}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 55 55)"
            />
          );
          offset += len;
          return el;
        })}
        <text x="55" y="50" className="au-ring-value" textAnchor="middle" dominantBaseline="middle">
          {fmt(total)}
        </text>
        <text x="55" y="70" className="au-ring-caption" textAnchor="middle">
          surveys
        </text>
      </svg>
      <ul className="au-status-legend">
        {STATUS.map((s) => (
          <li key={s.key}>
            <Link href={`/surveys?status=${s.key}`} data-testid={`glance-status-${s.key.toLowerCase()}`}>
              <i style={{ background: s.color }} aria-hidden="true" />
              <span>{s.label}</span>
              <b>{fmt(byStatus[s.key] ?? 0)}</b>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ATTENTION: Record<
  Glance['attention'][number]['kind'],
  { icon: LucideIcon; tone: string; text: (n: number) => string; tab?: string }
> = {
  review: { icon: Hourglass, tone: 'warn', text: (n) => `${fmt(n)} complete${n === 1 ? '' : 's'} waiting for your review`, tab: 'quality' },
  no_responses: {
    icon: AlertTriangle,
    tone: 'bad',
    text: (n) => `${n} live survey${n === 1 ? ' has' : 's have'} no answers yet`,
    tab: 'vendors',
  },
  near_target: {
    icon: Target,
    tone: 'good',
    text: (n) => `${n} survey${n === 1 ? ' is' : 's are'} at 90% of the completes target or more`,
  },
  paused: { icon: PauseCircle, tone: 'warn', text: (n) => `${n} survey${n === 1 ? ' is' : 's are'} on hold` },
  unlaunched: { icon: Rocket, tone: 'info', text: (n) => `${n} draft${n === 1 ? '' : 's'} not launched yet`, tab: 'qa' },
};

export function Attention({
  items,
  testId = 'glance-attention',
  title = true,
}: {
  items: Glance['attention'];
  testId?: string;
  title?: boolean;
}) {
  return (
    <div className="au-glance-attn" data-testid={testId}>
      {title ? <h3>Needs attention</h3> : null}
      {items.length ? (
        <ul>
          {items.map((a) => {
            const m = ATTENTION[a.kind];
            const Icon = m.icon;
            return (
              <li key={a.kind} className={`tone-${m.tone}`} data-testid={`glance-attention-${a.kind}`}>
                <span className="au-attn-icon" aria-hidden="true">
                  <Icon size={16} />
                </span>
                <div>
                  <p>{m.text(a.count)}</p>
                  <div className="au-attn-links">
                    {a.surveys.map((s) => (
                      <Link key={s.id} href={`/surveys/${s.id}${m.tab ? `?tab=${m.tab}` : ''}`}>
                        {s.name}
                      </Link>
                    ))}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="au-attn-clear">
          <CheckCircle2 size={18} aria-hidden="true" /> Nothing needs you right now.
        </p>
      )}
    </div>
  );
}

export function LiveProgress({ live, testId = 'glance-live' }: { live: Glance['live']; testId?: string }) {
  return (
    <div className="au-glance-live" data-testid={testId}>
      <h3>
        Live surveys <Link href="/surveys?status=LIVE">See all</Link>
      </h3>
      {live.length ? (
        <ul>
          {live.map((s) => {
            const p = s.target ? Math.min(100, Math.round((s.completes / s.target) * 100)) : null;
            return (
              <li key={s.id}>
                <Link href={`/surveys/${s.id}`} className="au-live-name">
                  {s.name}
                </Link>
                <div className="au-live-bar" aria-hidden="true">
                  <span
                    style={{ width: `${p ?? (s.responses ? Math.min(100, Math.round((s.completes / s.responses) * 100)) : 0)}%` }}
                    className={p == null ? 'is-rate' : ''}
                  />
                </div>
                <span className="au-live-num">
                  {s.target
                    ? `${fmt(s.completes)} of ${fmt(s.target)} completes`
                    : `${fmt(s.completes)} completes · ${fmt(s.responses)} answers`}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="au-muted-line">No survey is live right now. Launch one from its QA lab tab.</p>
      )}
    </div>
  );
}

const ACTION: Record<string, string> = {
  'survey.publish': 'published',
  'survey.status': 'changed the status of',
  'survey.duplicate': 'copied',
  'survey.target': 'set the completes target of',
  'survey.countries': 'changed the countries of',
  'survey.qa.run': 'ran a QA test on',
  'survey.rename': 'renamed',
  'company.create': 'added the company',
  'company.update': 'updated the company',
  'report.export': 'downloaded a report of',
  'survey.export': 'downloaded the data of',
};

export function Activity({
  items,
  testId = 'glance-activity',
  title = true,
}: {
  items: Glance['activity'];
  testId?: string;
  title?: boolean;
}) {
  return (
    <div className="au-glance-activity" data-testid={testId}>
      {title ? <h3>Latest activity</h3> : null}
      {items.length ? (
        <ol className="au-timeline">
          {items
            // The same change to the same thing several times in a row shows once.
            .filter(
              (e, i, all) => !i || all[i - 1]!.action !== e.action || all[i - 1]!.entityId !== e.entityId || all[i - 1]!.who !== e.who,
            )
            .slice(0, 7)
            .map((e, i) => {
              const href =
                e.entityType === 'survey' ? `/surveys/${e.entityId}` : e.entityType === 'company' ? `/companies/${e.entityId}` : null;
              return (
                <li key={`${e.at}-${i}`}>
                  <span className="au-tl-dot" aria-hidden="true" />
                  <p>
                    <b>{e.who ?? 'Someone'}</b> {ACTION[e.action] ?? e.action}{' '}
                    {e.name ? href ? <Link href={href}>{e.name}</Link> : <span>{e.name}</span> : null}
                  </p>
                  <time dateTime={e.at} title={new Date(e.at).toLocaleString()}>
                    {ago(e.at)}
                  </time>
                </li>
              );
            })}
        </ol>
      ) : (
        <p className="au-muted-line">Publishing, status changes and new companies show here as they happen.</p>
      )}
    </div>
  );
}

function Tile({
  href,
  icon: Icon,
  tone,
  title,
  value,
  sub,
  testId,
}: {
  href: string;
  icon: LucideIcon;
  tone: number;
  title: string;
  value: string;
  sub: string;
  testId: string;
}) {
  return (
    <Link href={href} className={`au-ws-tile tone-${tone}`} data-testid={testId}>
      <span className="au-ws-icon" aria-hidden="true">
        <Icon size={18} />
      </span>
      <span className="au-ws-title">{title}</span>
      <span className="au-ws-value">{value}</span>
      <span className="au-ws-sub">{sub}</span>
      <ArrowRight className="au-ws-go" size={15} aria-hidden="true" />
    </Link>
  );
}

export function DashGlance({ me, glance, totals }: { me: Me | null; glance: Glance | null; totals: GlanceTotals | null }) {
  const hrefs = menuHrefs(me);
  if (!glance || !totals) {
    return (
      <section className="panel nx-card au-glance is-loading" aria-busy="true" aria-label="At a glance" data-testid="dashboard-glance">
        <div className="au-skel au-skel-title" />
        <div className="au-glance-top">
          <div className="au-skel au-skel-ring" />
          <div className="au-skel au-skel-ring" />
          <div className="au-skel au-skel-block" />
        </div>
      </section>
    );
  }
  const { field, week } = glance;
  const rate = totals.responses ? (totals.completes / totals.responses) * 100 : null;
  const tiles: ReactNode[] = [];
  if (glance.companies && hrefs.has('/companies')) {
    const c = glance.companies;
    tiles.push(
      <Tile
        key="companies"
        href="/companies"
        icon={Building2}
        tone={1}
        title="Companies"
        value={fmt(c.clients + c.vendors + c.both)}
        sub={`${fmt(c.clients + c.both)} client${c.clients + c.both === 1 ? '' : 's'} · ${fmt(c.vendors + c.both)} vendor${c.vendors + c.both === 1 ? '' : 's'}`}
        testId="glance-companies"
      />,
    );
  }
  if (glance.calls && hrefs.has('/calls')) {
    const c = glance.calls;
    tiles.push(
      <Tile
        key="calls"
        href="/calls"
        icon={PhoneCall}
        tone={2}
        title="Fieldwork calls"
        value={fmt(c.waiting + c.callbacks)}
        sub={`waiting to be called · ${fmt(c.callbacks)} callback${c.callbacks === 1 ? '' : 's'} · ${fmt(c.last7Days)} calls this week`}
        testId="glance-calls"
      />,
    );
  }
  if (glance.automation && hrefs.has('/automation')) {
    const a = glance.automation;
    tiles.push(
      <Tile
        key="automation"
        href="/automation"
        icon={Workflow}
        tone={3}
        title="Automation"
        value={`${fmt(a.enabled)} on`}
        sub={`${fmt(a.rules)} rule${a.rules === 1 ? '' : 's'} · ${a.lastFiredAt ? `last ran ${ago(a.lastFiredAt)}` : 'not run yet'}`}
        testId="glance-automation"
      />,
    );
  }
  if (hrefs.has('/reports')) {
    tiles.push(
      <Tile
        key="reports"
        href="/reports"
        icon={BarChart3}
        tone={4}
        title="Reports"
        value={fmt(glance.completesThisMonth)}
        sub="completes this month, ready to report"
        testId="glance-reports"
      />,
    );
  }

  return (
    <section className="panel nx-card au-glance" aria-labelledby="glance-title" data-testid="dashboard-glance">
      <header className="au-glance-head">
        <h2 id="glance-title">
          <span className="au-live-dot" aria-hidden="true" /> At a glance
        </h2>
        <span className="au-glance-time">
          Real answers only, test answers left out · updated{' '}
          {new Date(totals.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </header>
      <div className="au-glance-top">
        <div className="au-glance-now">
          <h3>What&apos;s happening</h3>
          <div className="au-glance-rings">
            <Ring
              value={field.target ? (field.completes / field.target) * 100 : null}
              label="Field progress"
              sub={field.target ? `${fmt(field.completes)} of ${fmt(field.target)} completes` : 'Set a completes target on a live survey'}
              tone="a"
              testId="glance-field"
            />
            <Ring
              value={rate}
              label="Completion rate"
              sub={`${fmt(totals.completes)} completes of ${fmt(totals.responses)} answers`}
              tone="b"
              testId="glance-rate"
            />
          </div>
          <div className="au-glance-trends">
            <Trend now={week.starts} before={week.previous} label="started this week" />
            <Trend now={week.completes} before={week.previousCompletes} label="completed this week" />
          </div>
        </div>
        <div className="au-glance-status">
          <h3>Surveys by status</h3>
          <StatusRing byStatus={totals.byStatus} />
        </div>
        <Attention items={glance.attention} />
      </div>
      <div className="au-glance-mid">
        <LiveProgress live={glance.live} />
        <Activity items={glance.activity} />
      </div>
      {tiles.length ? <div className="au-glance-ws">{tiles}</div> : null}
    </section>
  );
}
