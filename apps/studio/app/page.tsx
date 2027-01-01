'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  FileJson,
  Timer,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileUp,
  FlaskConical,
  Globe2,
  Languages,
  LayoutTemplate,
  Monitor,
  MousePointerClick,
  Palette,
  PhoneCall,
  Plus,
  Rocket,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tablet,
  Users,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api } from '@/lib/api';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { useMe } from '@/lib/useMe';
import { can, canDo } from '@/lib/permissions';
import { useRouter } from 'next/navigation';
import { useThemeModule } from '@/lib/theme/ThemeProvider';
import { ErrorNote, Shell } from '@/components/Shell';
import { DashboardSurveys } from '@/components/neon/DashboardSurveys';
import { CreateSurveyDialog, type StartMode } from '@/components/neon/CreateSurvey';
import { Donut, Funnel, ShareBars, TrendChart } from '@/components/neon/Charts';
import { Globe, Robot } from '@/components/neon/Illustrations';
import { InfoTip } from '@/components/neon/InfoTip';
import { useDashboardLook } from '@/lib/dashboardLook';
import { useDashboardLayout } from '@/lib/dashboardLayout';
import { DashGreeting } from '@/components/neon/DashGreeting';
import { DashStart } from '@/components/neon/DashStart';
import { Activity as ActivityTimeline, Attention, DashGlance, LiveProgress, type Glance } from '@/components/neon/DashGlance';
import {
  ActivityPanel,
  AttentionIcon,
  CommandHeader,
  LookSwitch,
  type Orbit,
  CommandPanel,
  PerformanceBand,
  TimelineIcon,
  type CommandData,
} from '@/components/neon/DashCommand';
import { NextSteps } from '@/components/neon/NextSteps';
import { NextStepCard } from '@/components/neon/NextStepCard';
import { Scene3D } from '@/components/neon/Scene3D';
import { DashboardCustomize } from '@/components/neon/DashboardCustomize';

type SurveyStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
interface Summary {
  generatedAt: string;
  projects: number;
  surveys: { total: number; byStatus: Record<SurveyStatus, number>; published?: number; archived?: number };
  responses: {
    total: number;
    byStatus: Record<string, number>;
    byMode: { CAWI: number; CAPI: number; CATI: number };
    byDevice: { desktop: number; mobile: number; tablet: number; unknown: number };
    rejectedInReview: number;
    pendingReview: number;
    countries: number;
    topCountries: Array<{ code: string; count: number }>;
    avgCompletionSeconds?: number | null;
  };
  trend: Array<{ date: string; starts: number; completes: number }>;
  qa: { surveysTested: number; surveysPassing: number; runs: number };
  recentSurveys: Array<{
    id: string;
    name: string;
    status: SurveyStatus;
    projectId: string;
    projectName: string;
    updatedAt: string;
    responses: number;
    completes: number;
  }>;
  glance?: Glance;
}

const fmt = (n: number) => n.toLocaleString();
const compact = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 100_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString();
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
/** 754 -> "12 min 34 s". */
const duration = (s: number | null | undefined) =>
  s == null
    ? '–'
    : s < 60
      ? `${s} s`
      : s < 3600
        ? `${Math.floor(s / 60)} min ${s % 60} s`
        : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

function Kpi({
  icon: Icon,
  tone,
  value,
  label,
  sub,
  testId,
  href,
}: {
  icon: LucideIcon;
  tone: number;
  value: string;
  label: string;
  sub: string;
  testId: string;
  /** Kunal 2026-12-30: each count opens the matching surveys list (e.g. Live surveys -> status=LIVE). */
  href: string;
}) {
  return (
    <Link href={href} className={`nx-kpi tone-${tone}`} data-testid={testId} title={`${label}: open the surveys`}>
      <span className="nx-kpi-icon" aria-hidden="true">
        <Icon size={22} />
      </span>
      <div>
        <div className="nx-kpi-value">{value}</div>
        <div className="nx-kpi-label">{label}</div>
        <div className="nx-kpi-sub">{sub}</div>
      </div>
    </Link>
  );
}

const ORBIT: Array<[string, LucideIcon]> = [
  ['AI survey architect', Sparkles],
  ['Import questionnaires', FileUp],
  ['QA lab & logic checks', ShieldCheck],
  ['Multi-language', Languages],
  ['Themes & design', Palette],
  ['CAPI & CATI fieldwork', Users],
];

export default function DashboardPage() {
  const me = useMe();
  useThemeModule('dashboard');
  const [data, setData] = useState<Summary | null>(null);
  const [ai, setAi] = useState<{ configured: boolean; model?: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [dialog, setDialog] = useState<StartMode | null>(null);
  // Issue #145: creating surveys needs the "Add new surveys" permission.
  const canCreate = can(me, 'survey.create');
  // Kunal 2026-12-30: every card can be hidden or resized ("Customize"), remembered per user. The welcome
  // banner (for new users) and the Surveys list also close with their own X.
  const layout = useDashboardLayout(me?.id);
  // Kunal 2027-01-01: Night Ops (default) or Daylight Editorial, chosen in the command header.
  const { look, choose: chooseLook } = useDashboardLook(me?.id);
  const cell = (id: string) => ({ className: `nx-dash-cell w-${layout.width(id)}`, 'data-card': id });

  const load = useCallback(() => api<Summary>('/dashboard').then(setData, setError), []);
  // ADR 0072: a member whose Dashboard access is switched off starts on All surveys instead.
  const router = useRouter();
  // Viewers (ADR 0080) get the survey status dashboard here from the Shell instead.
  const noDashboard = !!me && me.role !== 'INTERVIEWER' && me.role !== 'VIEWER' && !canDo(me, 'dashboard');
  useEffect(() => {
    if (noDashboard) router.replace(canDo(me, 'surveys') ? '/surveys' : '/settings/appearance');
  }, [noDashboard, me, router]);
  const dashboardOk = !!me && canDo(me, 'dashboard');
  useEffect(() => {
    if (!dashboardOk) return;
    void load();
    void api<{ configured: boolean; model?: string }>('/ai/status').then(setAi, () => undefined);
  }, [load, dashboardOk]);
  const closeDialog = useCallback(() => setDialog(null), []);

  const latest = data?.recentSurveys[0] ?? null;
  const tabLink = (tab: string) => (latest ? `/surveys/${latest.id}?tab=${tab}` : null);

  const r = data?.responses;
  const finished = r ? r.total - (r.byStatus.IN_PROGRESS ?? 0) : 0;
  const completes = r?.byStatus.COMPLETE ?? 0;
  const last7 = useMemo(() => (data ? data.trend.slice(-7).reduce((n, d) => n + d.starts, 0) : 0), [data]);

  const capabilities: Array<{ label: string; hint: string; icon: LucideIcon; href: string | null }> = [
    { label: 'Visual survey builder', hint: 'Pages, questions, media', icon: LayoutTemplate, href: tabLink('build') },
    { label: 'AI & file import', hint: 'Draft, convert, review', icon: Sparkles, href: tabLink('assist') },
    { label: 'Logic & validation', hint: 'Live logic check', icon: Workflow, href: tabLink('build') },
    { label: 'Themes & design', hint: 'Brand the respondent view', icon: Palette, href: tabLink('design') },
    { label: 'Translations', hint: 'AI drafts, human review', icon: Languages, href: tabLink('languages') },
    { label: 'QA lab', hint: 'Synthetic respondents', icon: FlaskConical, href: tabLink('qa') },
    { label: 'Launch & links', hint: 'Vendors, redirects, status', icon: Rocket, href: tabLink('distribute') },
    { label: 'Quality & fraud', hint: 'Scores, review queue', icon: ShieldCheck, href: tabLink('quality') },
    { label: 'Face-to-face (CAPI)', hint: 'Offline interviewer app', icon: Users, href: tabLink('capi') },
    { label: 'Phone interviews', hint: 'Call lists and dialer', icon: PhoneCall, href: me?.role === 'VIEWER' ? null : '/calls' },
    { label: 'Analysis & exports', hint: 'Tables, weighting, Excel', icon: BarChart3, href: tabLink('analysis') },
  ];

  const copilot: Array<{ label: string; icon: LucideIcon; action: () => void; href?: string | null }> = [
    { label: 'Create a new survey', icon: Plus, action: () => setDialog('blank') },
    { label: 'Draft a survey with AI', icon: Sparkles, action: () => setDialog('ai') },
    { label: 'Import & convert a questionnaire', icon: FileUp, action: () => setDialog('import') },
    { label: 'Start from a template', icon: LayoutTemplate, action: () => setDialog('template') },
    { label: 'Open a SampCode survey file', icon: FileJson, action: () => setDialog('file') },
    { label: 'Add or check logic', icon: Workflow, action: () => undefined, href: tabLink('build') },
    { label: 'Generate translations', icon: Languages, action: () => undefined, href: tabLink('languages') },
    { label: 'Run QA checks', icon: ClipboardCheck, action: () => undefined, href: tabLink('qa') },
    { label: 'Analyze survey results', icon: BarChart3, action: () => undefined, href: tabLink('analysis') },
  ];

  const commandData: CommandData | null = useMemo(
    () =>
      data
        ? {
            surveys: data.surveys,
            responses: data.responses,
            trend: data.trend,
            recentSurveys: data.recentSurveys,
            attention: data.glance ? data.glance.attention.reduce((n, a) => n + (a.kind === 'near_target' ? 0 : a.count), 0) : null,
          }
        : null,
    [data],
  );
  const orbit: Orbit | null = useMemo(
    () =>
      data?.glance
        ? {
            week: last7,
            done: data.glance.field.completes,
            target: data.glance.field.target,
          }
        : null,
    [data, last7],
  );
  const surveysBlock = layout.shown('surveys') ? (
    <div {...cell('surveys')}>
      <DashboardSurveys canEdit={canCreate} onNew={() => setDialog('blank')} onClose={() => layout.setShown('surveys', false)} />
    </div>
  ) : null;

  const customize = (
    <DashboardCustomize
      layout={layout}
      // Command bar, welcome banner and Surveys list all closed: keep starting a survey one click away.
      onNew={
        canCreate && !layout.shown('command') && !layout.shown('welcome') && !layout.shown('surveys') ? () => setDialog('blank') : undefined
      }
    />
  );
  const greeting = (
    <DashGreeting
      name={me?.name}
      live={data?.surveys.byStatus.LIVE}
      startsLast7={data ? last7 : undefined}
      inReview={data?.responses.pendingReview}
    />
  );
  return (
    <Shell>
      <div className={`nx-dash dash-${look}${layout.shown('copilot') || layout.shown('recent') ? '' : ' no-rail'}`}>
        <div className="nx-dash-main">
          {/* With the command centre on, Customize sits in its header row instead of a row of its own. */}
          {layout.shown('command') ? null : (
            <div className="au-dash-top">
              {layout.shown('start') ? <span /> : greeting}
              {customize}
            </div>
          )}
          <div className="nx-dash-cards">
            {/* ---- Research command centre (default dashboard, Kunal 2026-12-31) ---- */}
            {layout.shown('command') ? (
              <div {...cell('command')}>
                <CommandHeader
                  me={me}
                  data={commandData}
                  aiReady={!!ai?.configured}
                  onStart={canCreate ? (m) => setDialog(m) : undefined}
                  tools={
                    <>
                      <LookSwitch look={look} onChange={chooseLook} />
                      {customize}
                    </>
                  }
                />
              </div>
            ) : null}
            {/* Kunal 2027-01-01: the Standard look opens with one clear next step (real surveys only). */}
            {layout.shown('command') && look === 'pro' ? (
              <div className="nx-dash-cell w-full" data-card="next-step">
                <NextStepCard onCreate={canCreate ? () => setDialog('blank') : undefined} />
              </div>
            ) : null}
            {layout.shown('band') ? (
              <div {...cell('band')}>
                <PerformanceBand data={commandData} orbit={orbit} />
              </div>
            ) : null}
            {layout.shown('activity') ? (
              <div {...cell('activity')}>
                <ActivityPanel
                  trend={data?.trend ?? null}
                  live={data?.glance ? <LiveProgress live={data.glance.live} testId="activity-live" /> : null}
                />
              </div>
            ) : null}
            {layout.shown('attention') ? (
              <div {...cell('attention')}>
                <CommandPanel id="dash-attention" title="Needs attention" icon={AttentionIcon} testId="dash-attention">
                  {data?.glance ? (
                    <Attention items={data.glance.attention} testId="attention-list" title={false} />
                  ) : (
                    <div className="au-skel" style={{ height: 120 }} />
                  )}
                </CommandPanel>
              </div>
            ) : null}
            {surveysBlock}
            {layout.shown('timeline') ? (
              <div {...cell('timeline')}>
                <CommandPanel id="dash-timeline" title="Activity timeline" icon={TimelineIcon} testId="dash-timeline">
                  {data?.glance ? (
                    <ActivityTimeline items={data.glance.activity} testId="timeline-list" title={false} />
                  ) : (
                    <div className="au-skel" style={{ height: 160 }} />
                  )}
                </CommandPanel>
              </div>
            ) : null}
            {/* ---- Start panel: plain-language tasks ---- */}
            {layout.shown('start') ? (
              <div {...cell('start')}>
                <DashStart me={me} onCreate={canCreate ? () => setDialog('blank') : undefined} greeting={greeting} />
              </div>
            ) : null}
            {layout.shown('glance') ? (
              <div {...cell('glance')}>
                <DashGlance
                  me={me}
                  glance={data?.glance ?? null}
                  totals={
                    data
                      ? {
                          byStatus: data.surveys.byStatus,
                          responses: data.responses.total,
                          completes: data.responses.byStatus.COMPLETE ?? 0,
                          generatedAt: data.generatedAt,
                        }
                      : null
                  }
                />
              </div>
            ) : null}
            {layout.shown('next') ? (
              <div {...cell('next')}>
                <NextSteps />
              </div>
            ) : null}
            {/* ---- Hero ---- */}
            {layout.shown('welcome') ? (
              <div {...cell('welcome')}>
                <section className="nx-hero panel" aria-labelledby="hero-title" data-testid="welcome-banner">
                  <button
                    type="button"
                    className="nx-hero-close"
                    onClick={() => layout.setShown('welcome', false)}
                    aria-label="Close welcome banner"
                    title="Close the welcome banner. Customize brings it back."
                    data-testid="welcome-close"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                  <div className="nx-hero-copy">
                    <h1 id="hero-title" className="nx-hero-title">
                      Build, program, test &amp; launch surveys <span className="nx-gradient-text">smarter with AI</span>
                    </h1>
                    <p className="nx-hero-sub">
                      Survey programming, QA, security and fieldwork for market research in one platform
                      {me ? (
                        <>
                          {' '}
                          for <strong>{me.tenant.name}</strong>
                        </>
                      ) : null}
                      .
                    </p>
                    {canCreate ? (
                      <div className="row nx-hero-actions">
                        <button
                          className="primary nx-cta"
                          onClick={() => setDialog('blank')}
                          // One "create" test id on the page: the command bar has it while it is shown.
                          data-testid={layout.shown('command') ? 'welcome-create-survey' : 'hero-create-survey'}
                        >
                          <Plus size={18} aria-hidden="true" /> Create survey
                        </button>
                        <button className="nx-ghost" onClick={() => setDialog('import')}>
                          <FileUp size={16} aria-hidden="true" /> Import questionnaire
                        </button>
                        <button className="nx-ghost" onClick={() => setDialog('template')}>
                          <LayoutTemplate size={16} aria-hidden="true" /> Use a template
                        </button>
                        <button className="nx-ghost" onClick={() => setDialog('ai')}>
                          <Sparkles size={16} aria-hidden="true" /> Describe it to AI
                        </button>
                      </div>
                    ) : null}
                    <dl className="nx-hero-stats">
                      <div>
                        <Globe2 size={20} aria-hidden="true" />
                        <dt>Markets</dt>
                        <dd>{data ? fmt(r!.countries) : '–'}</dd>
                      </div>
                      <div>
                        <Users size={20} aria-hidden="true" />
                        <dt>Respondents</dt>
                        <dd>{data ? compact(r!.total) : '–'}</dd>
                      </div>
                      <div>
                        <Activity size={20} aria-hidden="true" />
                        <dt>Live surveys</dt>
                        <dd>{data ? fmt(data.surveys.byStatus.LIVE) : '–'}</dd>
                      </div>
                    </dl>
                  </div>
                  <div className="nx-hero-art" aria-hidden="true">
                    <div className="nx-orbit">
                      {ORBIT.map(([label, Icon], i) => (
                        <span key={label} className={`nx-orbit-chip c${i}`}>
                          <Icon size={16} />
                          {label}
                        </span>
                      ))}
                    </div>
                    <Scene3D kind="hero" size={330} className="au-hero-scene" />
                    <Robot size={190} className="nx-hero-robot" />
                  </div>
                </section>
              </div>
            ) : null}
          </div>
          <ErrorNote error={error} />
          <div className="nx-dash-cards">
            {/* ---- KPIs ---- */}
            {layout.shown('kpis') ? (
              <div {...cell('kpis')}>
                <section className="nx-kpis" aria-label="Key numbers">
                  <Kpi
                    icon={LayoutTemplate}
                    tone={0}
                    testId="kpi-surveys"
                    href="/surveys"
                    value={data ? fmt(data.surveys.total) : '–'}
                    label="Surveys"
                    sub={data ? `${fmt(data.surveys.published ?? 0)} published` : ' '}
                  />
                  <Kpi
                    icon={Rocket}
                    tone={1}
                    testId="kpi-live"
                    href="/surveys?status=LIVE"
                    value={data ? fmt(data.surveys.byStatus.LIVE) : '–'}
                    label="Live surveys"
                    sub={data ? `${fmt(data.surveys.byStatus.DRAFT)} in programming · ${fmt(data.surveys.byStatus.PAUSED)} paused` : ' '}
                  />
                  <Kpi
                    icon={Users}
                    tone={2}
                    testId="kpi-responses"
                    href="/surveys?sort=responses"
                    value={data ? compact(r!.total) : '–'}
                    label="Total responses"
                    sub={data ? `${fmt(last7)} started in the last 7 days` : ' '}
                  />
                  <Kpi
                    icon={CheckCircle2}
                    tone={3}
                    testId="kpi-completes"
                    href="/surveys?sort=responses"
                    value={data ? compact(completes) : '–'}
                    label="Completes"
                    sub={data ? `${pct(completes, finished)} of finished interviews` : ' '}
                  />
                  <Kpi
                    icon={Activity}
                    tone={0}
                    testId="kpi-completion-rate"
                    href="/surveys?sort=responses"
                    value={data ? pct(completes, r!.total) : '–'}
                    label="Completion rate"
                    sub={data ? `${fmt(completes)} completes of ${fmt(r!.total)} started` : ' '}
                  />
                  <Kpi
                    icon={Timer}
                    tone={1}
                    testId="kpi-avg-time"
                    href="/surveys?sort=responses"
                    value={data ? duration(r!.avgCompletionSeconds) : '–'}
                    label="Avg. completion time"
                    sub={data ? (r!.avgCompletionSeconds == null ? 'No completes yet' : 'Mean length of completed interviews') : ' '}
                  />
                  <Kpi
                    icon={ShieldCheck}
                    tone={4}
                    testId="kpi-qa"
                    href="/surveys"
                    value={data ? (data.qa.surveysTested ? pct(data.qa.surveysPassing, data.qa.surveysTested) : '–') : '–'}
                    label="QA pass rate"
                    sub={
                      data
                        ? data.qa.surveysTested
                          ? `${data.qa.surveysPassing} of ${data.qa.surveysTested} tested surveys pass`
                          : 'No QA runs yet'
                        : ' '
                    }
                  />
                  <Kpi
                    icon={Clock}
                    tone={5}
                    testId="kpi-review"
                    href="/surveys?sort=responses"
                    value={data ? fmt(r!.pendingReview) : '–'}
                    label="Awaiting review"
                    sub="Completes held for a quality check"
                  />
                </section>
              </div>
            ) : null}

            {/* ---- Surveys by status ---- */}
            {layout.shown('status') ? (
              <div {...cell('status')}>
                <section className="panel nx-card sc-status-strip" aria-labelledby="status-title" data-testid="survey-status-strip">
                  <h2 id="status-title">Surveys by status</h2>
                  <div className="sc-status-cells">
                    {(
                      [
                        ['All', data?.surveys.total, '/surveys'],
                        ['Draft', data?.surveys.byStatus.DRAFT, '/surveys?status=DRAFT'],
                        ['Published', data?.surveys.published, '/surveys'],
                        ['Live', data?.surveys.byStatus.LIVE, '/surveys?status=LIVE'],
                        ['Paused', data?.surveys.byStatus.PAUSED, '/surveys?status=PAUSED'],
                        ['Closed', data?.surveys.byStatus.CLOSED, '/surveys?status=CLOSED'],
                        ['Invoicing', data?.surveys.byStatus.INVOICING, '/surveys?status=INVOICING'],
                        ['Archived', data?.surveys.archived, '/settings/archived'],
                      ] as const
                    ).map(([label, value, href]) => (
                      <Link key={label} href={href} className="sc-status-cell">
                        <span className="sc-status-value">{data && value !== undefined ? fmt(value) : '–'}</span>
                        <span className="sc-status-label">
                          {label === 'Archived' ? <Archive size={13} aria-hidden="true" /> : null}
                          {label}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>
              </div>
            ) : null}

            {/* ---- Journey ---- */}
            {layout.shown('journey') ? (
              <div {...cell('journey')}>
                <section className="panel nx-card" aria-labelledby="journey-title">
                  <h2 id="journey-title">
                    Survey journey
                    <InfoTip k="section.dashJourney" />
                  </h2>
                  <ol className="nx-journey">
                    {[
                      { icon: Palette, label: 'Design & program', value: data?.surveys.byStatus.DRAFT, unit: 'in programming' },
                      {
                        icon: FlaskConical,
                        label: 'Test & QA',
                        value: data?.qa.surveysTested,
                        unit: data ? `tested · ${data.qa.surveysPassing} passing` : 'tested',
                      },
                      { icon: Rocket, label: 'Deploy', value: data?.surveys.byStatus.LIVE, unit: 'live' },
                      { icon: Users, label: 'Collect', value: r?.total, unit: 'responses' },
                      { icon: ShieldCheck, label: 'Review', value: r?.pendingReview, unit: 'awaiting review' },
                      { icon: BarChart3, label: 'Analyze', value: completes, unit: 'completes' },
                    ].map((s, i) => (
                      <li key={s.label} className={`tone-${i}`}>
                        <span className="nx-journey-icon" aria-hidden="true">
                          <s.icon size={22} />
                        </span>
                        <strong>{s.label}</strong>
                        <span className="small muted">
                          {data ? fmt(s.value ?? 0) : '–'} {s.unit}
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>
            ) : null}

            {/* ---- Charts ---- */}
            {layout.shown('trend') ? (
              <div {...cell('trend')}>
                <section className="panel nx-card" aria-labelledby="trend-title">
                  <div className="nx-card-head">
                    <h2 id="trend-title">
                      Survey performance
                      <InfoTip k="section.dashTrend" />
                    </h2>
                    <span className="small muted">Last 30 days · live data</span>
                  </div>
                  {data ? (
                    <TrendChart
                      data={data.trend}
                      caption="Responses started and completed per day, last 30 days"
                      series={[
                        { key: 'starts', label: 'Started', color: 'var(--viz-2)' },
                        { key: 'completes', label: 'Completed', color: 'var(--viz-1)' },
                      ]}
                    />
                  ) : (
                    <div className="nx-skeleton" style={{ height: 190 }} />
                  )}
                </section>
              </div>
            ) : null}
            {layout.shown('funnel') ? (
              <div {...cell('funnel')}>
                <section className="panel nx-card" aria-labelledby="funnel-title">
                  <h2 id="funnel-title">
                    Respondent journey
                    <InfoTip k="section.dashFunnel" />
                  </h2>
                  {data && r!.total ? (
                    <Funnel
                      stages={[
                        { label: 'Started', value: r!.total, hint: 'Every respondent who entered a survey' },
                        { label: 'Finished', value: finished, hint: 'Reached an outcome: complete, screened out, quota full or rejected' },
                        { label: 'Completed', value: completes, hint: 'Qualified completes' },
                        { label: 'Accepted', value: completes - r!.rejectedInReview, hint: 'Completes not rejected in quality review' },
                      ]}
                    />
                  ) : (
                    <p className="muted small">{data ? 'No responses yet. Launch a survey to see the funnel.' : 'Loading…'}</p>
                  )}
                </section>
              </div>
            ) : null}
            {layout.shown('statusMix') ? (
              <div {...cell('statusMix')}>
                <section className="panel nx-card" aria-labelledby="mix-title">
                  <h2 id="mix-title">
                    Response overview
                    <InfoTip k="section.dashStatus" />
                  </h2>
                  {data && r!.total ? (
                    <Donut
                      total={r!.total}
                      centerLabel="Responses"
                      caption="Responses by outcome"
                      slices={[
                        { key: 'complete', label: 'Complete', value: completes, color: 'var(--q-good)' },
                        { key: 'progress', label: 'In progress', value: r!.byStatus.IN_PROGRESS ?? 0, color: 'var(--viz-1)' },
                        {
                          key: 'screened',
                          label: 'Screened out / quota full',
                          value: (r!.byStatus.TERMINATE ?? 0) + (r!.byStatus.QUOTA_FULL ?? 0),
                          color: 'var(--viz-4)',
                        },
                        {
                          key: 'quality',
                          label: 'Quality & security',
                          value: (r!.byStatus.QUALITY_FAIL ?? 0) + (r!.byStatus.SECURITY_REJECT ?? 0) + (r!.byStatus.DUPLICATE ?? 0),
                          color: 'var(--q-bad)',
                        },
                        {
                          key: 'other',
                          label: 'Partial / error',
                          value: (r!.byStatus.PARTIAL ?? 0) + (r!.byStatus.TECHNICAL_ERROR ?? 0),
                          color: 'var(--viz-neutral)',
                        },
                      ]}
                    />
                  ) : (
                    <p className="muted small">{data ? 'No responses yet.' : 'Loading…'}</p>
                  )}
                </section>
              </div>
            ) : null}
            {layout.shown('devices') ? (
              <div {...cell('devices')}>
                <section className="panel nx-card" aria-labelledby="device-title">
                  <h2 id="device-title">
                    Device distribution
                    <InfoTip k="section.dashDevice" />
                  </h2>
                  {data && r!.total ? (
                    <>
                      <ul className="nx-devices">
                        {(
                          [
                            ['desktop', 'Desktop', Monitor],
                            ['mobile', 'Mobile', Smartphone],
                            ['tablet', 'Tablet', Tablet],
                          ] as const
                        ).map(([k, label, Icon], i) => (
                          <li key={k} className={`tone-${i}`} title={`${label}: ${fmt(r!.byDevice[k])}`}>
                            <span className="nx-device-bubble" aria-hidden="true">
                              <Icon size={22} />
                            </span>
                            <b>{pct(r!.byDevice[k], r!.total)}</b>
                            <span className="small muted">{label}</span>
                          </li>
                        ))}
                      </ul>
                      <h3 className="small muted nx-subhead">Interview mode</h3>
                      <ShareBars
                        total={r!.total}
                        color="var(--viz-2)"
                        rows={[
                          { key: 'cawi', label: 'Online', value: r!.byMode.CAWI },
                          { key: 'capi', label: 'Face to face', value: r!.byMode.CAPI },
                          { key: 'cati', label: 'Phone', value: r!.byMode.CATI },
                        ]}
                      />
                    </>
                  ) : (
                    <p className="muted small">{data ? 'No responses yet.' : 'Loading…'}</p>
                  )}
                </section>
              </div>
            ) : null}
            {layout.shown('reach') ? (
              <div {...cell('reach')}>
                <section className="panel nx-card" aria-labelledby="reach-title">
                  <h2 id="reach-title">
                    Global reach
                    <InfoTip k="section.dashReach" />
                  </h2>
                  <div className="nx-reach">
                    <div className="nx-reach-globe">
                      <Globe size={150} />
                      <div className="nx-reach-count">
                        <b>{data ? fmt(r!.countries) : '–'}</b>
                        <span>{r?.countries === 1 ? 'market' : 'markets'}</span>
                      </div>
                    </div>
                    {data && r!.topCountries.length ? (
                      <ShareBars
                        total={r!.total}
                        color="var(--viz-3)"
                        rows={r!.topCountries.map((c) => ({ key: c.code, label: countryName(c.code), value: c.count }))}
                      />
                    ) : (
                      <p className="muted small">{data ? 'Respondent countries appear here once responses arrive.' : ''}</p>
                    )}
                  </div>
                </section>
              </div>
            ) : null}

            {/* ---- Capabilities ---- */}
            {layout.shown('capabilities') ? (
              <div {...cell('capabilities')}>
                <section className="panel nx-card" aria-labelledby="cap-title">
                  <div className="nx-card-head">
                    <h2 id="cap-title">
                      Create, program, test &amp; launch
                      <InfoTip k="section.dashCapabilities" />
                    </h2>
                    <span className="small muted">
                      {latest ? <>Opens in your latest survey: {latest.name}</> : 'Create a survey to open these tools'}
                    </span>
                  </div>
                  <div className="nx-caps">
                    {capabilities.map((c, i) => {
                      const body = (
                        <>
                          <span className={`nx-cap-icon tone-${i % 6}`} aria-hidden="true">
                            <c.icon size={22} />
                          </span>
                          <strong>{c.label}</strong>
                          <span className="small muted">{c.hint}</span>
                        </>
                      );
                      return c.href ? (
                        <Link key={c.label} href={c.href} className="nx-cap">
                          {body}
                        </Link>
                      ) : (
                        <div key={c.label} className="nx-cap disabled" aria-disabled="true">
                          {body}
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>
            ) : null}
          </div>
        </div>

        {/* ---- Right rail ---- */}
        <aside className="nx-rail" aria-label="Assistant and recent surveys">
          {layout.shown('copilot') ? (
            <section className="panel nx-card nx-copilot" aria-labelledby="copilot-title">
              <div className="nx-copilot-head">
                <Robot size={74} platform={false} />
                <div>
                  <h2 id="copilot-title">
                    SampCode AI Copilot <Sparkles size={16} aria-hidden="true" className="nx-sparkle" />
                    <InfoTip k="section.dashCopilot" />
                  </h2>
                  <p className="small muted" data-testid="ai-status">
                    {ai === null
                      ? 'Checking AI…'
                      : ai.configured
                        ? `Connected${ai.model ? ` · ${ai.model}` : ''}`
                        : 'AI is not configured yet. File import still works.'}
                  </p>
                </div>
              </div>
              <ul className="nx-copilot-list">
                {copilot.map((c) => {
                  const inner = (
                    <>
                      <c.icon size={16} aria-hidden="true" />
                      <span>{c.label}</span>
                      <ArrowRight size={14} aria-hidden="true" className="nx-copilot-arrow" />
                    </>
                  );
                  if (c.href !== undefined)
                    return (
                      <li key={c.label}>
                        {c.href ? (
                          <Link href={c.href} className="nx-copilot-item">
                            {inner}
                          </Link>
                        ) : (
                          <span className="nx-copilot-item disabled" title="Create a survey first">
                            {inner}
                          </span>
                        )}
                      </li>
                    );
                  return (
                    <li key={c.label}>
                      <button className="nx-copilot-item" onClick={c.action} disabled={!canCreate}>
                        {inner}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* ---- Recent surveys: a small box in the rail (client feedback 2026-11) ---- */}
          {layout.shown('recent') ? (
            <section className="panel nx-card nx-recent-mini" aria-labelledby="recent-title">
              <div className="nx-card-head">
                <h2 id="recent-title">
                  Recent surveys
                  <InfoTip k="section.dashRecent" />
                </h2>
                <Link href="/surveys" className="small">
                  All
                </Link>
              </div>
              {!data ? (
                <p className="muted small">Loading…</p>
              ) : data.recentSurveys.length === 0 ? (
                <p className="muted small">No surveys yet.</p>
              ) : (
                <ul className="nx-recent-list">
                  {data.recentSurveys.slice(0, 6).map((s) => {
                    const rate = s.responses ? Math.round((s.completes / s.responses) * 100) : 0;
                    return (
                      <li key={s.id}>
                        <Link href={`/surveys/${s.id}`} className="nx-recent-name" title={s.name}>
                          {s.name}
                        </Link>
                        <span className={`badge ${s.status.toLowerCase()}`}>{surveyStatusLabel(s.status)}</span>
                        <span
                          className="small muted nx-recent-meta"
                          title={`${fmt(s.completes)} completes of ${fmt(s.responses)} responses`}
                        >
                          {fmt(s.responses)} resp. · {s.responses ? `${rate}%` : '–'} · {new Date(s.updatedAt).toLocaleDateString()}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ) : null}

          <p className="small muted nx-generated">
            <MousePointerClick size={13} aria-hidden="true" /> Numbers exclude test responses. Updated{' '}
            {data ? new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '…'}.
          </p>
        </aside>
      </div>
      <CreateSurveyDialog open={dialog !== null} mode={dialog ?? 'blank'} onClose={closeDialog} />
    </Shell>
  );
}
