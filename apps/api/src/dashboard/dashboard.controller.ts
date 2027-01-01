import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import type { ResponseStatus, SurveyStatus } from '@zapx/db';
import { NotFoundException } from '../http/errors';
import { effectiveAccess } from '../auth/permissions';
import { type PrismaService } from '../common/prisma.service';
import { type AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';

/** Days of daily activity in the trend chart. */
export const TREND_DAYS = 30;

const RESPONSE_STATUSES: ResponseStatus[] = [
  'IN_PROGRESS',
  'COMPLETE',
  'TERMINATE',
  'QUOTA_FULL',
  'QUALITY_FAIL',
  'SECURITY_REJECT',
  'DUPLICATE',
  'PARTIAL',
  'TECHNICAL_ERROR',
];
const SURVEY_STATUSES: SurveyStatus[] = ['DRAFT', 'LIVE', 'PAUSED', 'CLOSED', 'INVOICING'];

export interface DashboardSummary {
  generatedAt: string;
  projects: number;
  surveys: {
    total: number;
    byStatus: Record<SurveyStatus, number>;
    /** Surveys published at least once (they have a live version). */
    published: number;
    /** Archived surveys (counted in total and byStatus too). */
    archived: number;
  };
  responses: {
    total: number;
    byStatus: Record<ResponseStatus, number>;
    byMode: { CAWI: number; CAPI: number; CATI: number };
    byDevice: { desktop: number; mobile: number; tablet: number; unknown: number };
    /** Completes a reviewer rejected (they stay COMPLETE in the data). */
    rejectedInReview: number;
    pendingReview: number;
    /** Distinct respondent countries, and the largest ones. */
    countries: number;
    topCountries: Array<{ code: string; count: number }>;
    /** Mean interview length of completes in seconds (interviews over 24 hours left out); null when none. */
    avgCompletionSeconds: number | null;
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
  /** Round 2 redesign (2026-12-31): the "at a glance" overview. Every number is counted from stored data. */
  glance: DashboardGlance;
}

/** Audit actions shown in the dashboard's activity timeline (plain, survey- and company-level only). */
export const ACTIVITY_ACTIONS = [
  'survey.publish',
  'survey.status',
  'survey.duplicate',
  'survey.target',
  'survey.countries',
  'survey.qa.run',
  'survey.rename',
  'company.create',
  'company.update',
  'report.export',
  'survey.export',
] as const;

/** Audit actions shown on a survey's own dashboard timeline. */
export const SURVEY_ACTIVITY = [
  'survey.publish',
  'survey.status',
  'survey.target',
  'survey.countries',
  'survey.qa.run',
  'survey.rename',
  'survey.duplicate',
  'survey.security',
  'survey.reportal',
  'survey.rdg',
  'survey.export',
  'report.export',
  'distribution.create',
  'cati.cases_add',
  'phone.interviewers_set',
  'capi.assign',
] as const;

export interface DashboardGlance {
  /** Live surveys with their progress to the completes target (largest first, at most 6). */
  live: Array<{ id: string; name: string; responses: number; completes: number; target: number | null }>;
  /** Sum of completes and targets over live surveys that have a target. */
  field: { completes: number; target: number; surveys: number };
  /** Things that need someone: each kind carries the surveys it concerns (at most 5 named). */
  attention: Array<{
    kind: 'review' | 'no_responses' | 'near_target' | 'paused' | 'unlaunched';
    count: number;
    surveys: Array<{ id: string; name: string }>;
  }>;
  /** Null for viewers (organization-wide numbers are not theirs to see). */
  companies: { clients: number; vendors: number; both: number } | null;
  automation: { rules: number; enabled: number; lastFiredAt: string | null } | null;
  calls: { waiting: number; callbacks: number; last7Days: number } | null;
  /** Completes since the first of this month (UTC), for the Reports tile. */
  completesThisMonth: number;
  /** Starts in the last 7 days and the 7 days before, for the trend arrow. */
  week: { starts: number; previous: number; completes: number; previousCompletes: number };
  activity: Array<{ at: string; action: string; who: string | null; entityType: string; entityId: string; name: string | null }>;
}

const zeroes = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
const day = (d: Date) => d.toISOString().slice(0, 10);

export class DashboardController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Responses per UTC day: started (startedAt) or completed (completedAt, completes only). */
  private async daily(tenantId: string, surveyIds: string[], since: Date, column: 'startedAt' | 'completedAt') {
    if (!surveyIds.length) return [];
    const rows = (await this.prisma.response.aggregateRaw({
      pipeline: [
        {
          $match: {
            tenantId,
            surveyId: { $in: surveyIds },
            isTest: false,
            ...(column === 'completedAt' ? { status: 'COMPLETE' } : {}),
            [column]: { $gte: { $date: since.toISOString() } },
          },
        },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$' + column, timezone: 'UTC' } }, n: { $sum: 1 } } },
      ],
    })) as unknown as Array<{ _id: string; n: number }>;
    return rows.map((r) => ({ d: r._id, n: Number(r.n) }));
  }

  async summary(user: AuthUser): Promise<DashboardSummary> {
    const surveyWhere = this.access.surveys(user);
    const [projects, surveys] = await Promise.all([
      this.prisma.project.count({ where: this.access.projects(user) }),
      this.prisma.survey.findMany({
        where: surveyWhere,
        select: {
          id: true,
          name: true,
          status: true,
          projectId: true,
          updatedAt: true,
          editedAt: true,
          liveVersionId: true,
          archivedAt: true,
          targetCompletes: true,
          project: { select: { name: true } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);
    // Recently edited first: the last change to questions or design, else any change.
    surveys.sort((a, b) => (b.editedAt ?? b.updatedAt).getTime() - (a.editedAt ?? a.updatedAt).getTime());
    const ids = surveys.map((s) => s.id);
    const byStatus = zeroes(SURVEY_STATUSES);
    for (const s of surveys) byStatus[s.status]++;

    const since = new Date(Date.now() - (TREND_DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);

    // All the response counts below come from one grouped pass over the responses (2026-12-31 performance work:
    // nine separate counts each read every response of the organization, 0.9 s with 57,000 responses).
    const top = new Set(surveys.slice(0, 6).map((s) => s.id));
    const [combos, starts, completes, qaRuns] = await Promise.all([
      ids.length
        ? (this.prisma.response.aggregateRaw({
            pipeline: [
              { $match: { tenantId: user.tenantId, surveyId: { $in: ids }, isTest: false } },
              {
                $project: {
                  surveyId: 1,
                  status: 1,
                  mode: 1,
                  device: 1,
                  country: 1,
                  reviewState: 1,
                  ms: {
                    $cond: [
                      {
                        $and: [
                          { $eq: ['$status', 'COMPLETE'] },
                          { $ne: [{ $ifNull: ['$startedAt', null] }, null] },
                          { $ne: [{ $ifNull: ['$completedAt', null] }, null] },
                        ],
                      },
                      { $subtract: ['$completedAt', '$startedAt'] },
                      null,
                    ],
                  },
                },
              },
              {
                $group: {
                  _id: {
                    sv: '$surveyId',
                    s: '$status',
                    m: '$mode',
                    d: { $ifNull: ['$device', null] },
                    c: { $ifNull: ['$country', null] },
                    r: '$reviewState',
                  },
                  n: { $sum: 1 },
                  // Mean interview length of completes (interviews over 24 hours left out).
                  ms: { $sum: { $cond: [{ $and: [{ $gte: ['$ms', 0] }, { $lte: ['$ms', 86_400_000] }] }, '$ms', 0] } },
                  mn: { $sum: { $cond: [{ $and: [{ $ne: ['$ms', null] }, { $gte: ['$ms', 0] }, { $lte: ['$ms', 86_400_000] }] }, 1, 0] } },
                },
              },
            ],
          }) as unknown as Promise<
            Array<{
              _id: { sv: string; s: ResponseStatus; m: 'CAWI' | 'CAPI' | 'CATI'; d: string | null; c: string | null; r: string };
              n: number;
              ms: number;
              mn: number;
            }>
          >)
        : Promise.resolve([]),
      this.daily(user.tenantId, ids, since, 'startedAt'),
      this.daily(user.tenantId, ids, since, 'completedAt'),
      this.prisma.qaRun.findMany({
        where: { tenantId: user.tenantId, surveyId: { in: ids } },
        select: { surveyId: true, passed: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const responseStatus = zeroes(RESPONSE_STATUSES);
    const byMode = { CAWI: 0, CAPI: 0, CATI: 0 };
    const byDevice = { desktop: 0, mobile: 0, tablet: 0, unknown: 0 };
    const byCountry = new Map<string, number>();
    const counts = new Map<string, { responses: number; completes: number }>();
    let total = 0;
    let rejected = 0;
    let pending = 0;
    let loiMs = 0;
    let loiN = 0;
    for (const g of combos) {
      const n = Number(g.n);
      const k = g._id;
      total += n;
      responseStatus[k.s] += n;
      byMode[k.m] += n;
      const dk = k.d === 'desktop' || k.d === 'mobile' || k.d === 'tablet' ? k.d : 'unknown';
      byDevice[dk] += n;
      if (k.c !== null) byCountry.set(k.c, (byCountry.get(k.c) ?? 0) + n);
      if (k.s === 'COMPLETE' && k.r === 'REJECTED') rejected += n;
      if (k.s === 'COMPLETE' && k.r === 'PENDING') pending += n;
      loiMs += Number(g.ms);
      loiN += Number(g.mn);
      if (top.has(k.sv)) {
        const c = counts.get(k.sv) ?? { responses: 0, completes: 0 };
        c.responses += n;
        if (k.s === 'COMPLETE') c.completes += n;
        counts.set(k.sv, c);
      }
    }
    const countryList = [...byCountry]
      .map(([code, count]) => ({ code: code.toUpperCase(), count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));

    // Daily activity, oldest first, with empty days filled in.
    const trend = new Map<string, { date: string; starts: number; completes: number }>();
    for (let i = 0; i < TREND_DAYS; i++) {
      const d = day(new Date(since.getTime() + i * 86_400_000));
      trend.set(d, { date: d, starts: 0, completes: 0 });
    }
    for (const r of starts) {
      const t = trend.get(r.d);
      if (t) t.starts = r.n;
    }
    for (const r of completes) {
      const t = trend.get(r.d);
      if (t) t.completes = r.n;
    }

    // QA: the latest run of each survey decides whether it is passing.
    const latest = new Map<string, boolean>();
    for (const r of qaRuns) if (!latest.has(r.surveyId)) latest.set(r.surveyId, r.passed);

    const counts = new Map<string, { responses: number; completes: number }>();
    for (const r of perSurvey) {
      const c = counts.get(r.surveyId) ?? { responses: 0, completes: 0 };
      c.responses += r._count._all;
      if (r.status === 'COMPLETE') c.completes += r._count._all;
      counts.set(r.surveyId, c);
    }

    const glance = await this.glance(user, surveys, real, trend, pending);

    return {
      glance,
      generatedAt: new Date().toISOString(),
      projects,
      surveys: {
        total: surveys.length,
        byStatus,
        published: surveys.filter((s) => s.liveVersionId).length,
        archived: surveys.filter((s) => s.archivedAt).length,
      },
      responses: {
        total,
        byStatus: responseStatus,
        byMode,
        byDevice,
        rejectedInReview: rejected,
        pendingReview: pending,
        countries: countryList.length,
        topCountries: countryList.slice(0, 8),
        avgCompletionSeconds: loiN ? Math.round(loiMs / loiN / 1000) : null,
      },
      trend: [...trend.values()],
      qa: { surveysTested: latest.size, surveysPassing: [...latest.values()].filter(Boolean).length, runs: qaRuns.length },
      recentSurveys: surveys.slice(0, 6).map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        projectId: s.projectId,
        projectName: s.project.name,
        updatedAt: (s.editedAt ?? s.updatedAt).toISOString(),
        ...(counts.get(s.id) ?? { responses: 0, completes: 0 }),
      })),
    };
  }

  /**
   * Counts real responses grouped by the given fields with a plain $match, so MongoDB serves it from an index
   * (Prisma groupBy emits $expr, which reads every response document of the organization).
   */
  private async countBy<K extends string>(
    match: Record<string, unknown>,
    by: Record<K, string>,
  ): Promise<Array<Record<K, string | null> & { n: number }>> {
    const id = Object.fromEntries(Object.entries(by).map(([k, f]) => [k, '$' + String(f)]));
    const rows = (await this.prisma.response.aggregateRaw({
      pipeline: [{ $match: match }, { $group: { _id: id, n: { $sum: 1 } } }] as never,
    })) as unknown as Array<{ _id: Record<K, string | null>; n: number }>;
    return rows.map((r) => ({ ...r._id, n: Number(r.n) }));
  }

  /** The "at a glance" overview: live progress, what needs attention, companies, automation, calls, activity. */
  private async glance(
    user: AuthUser,
    surveys: Array<{
      id: string;
      name: string;
      status: SurveyStatus;
      liveVersionId: string | null;
      archivedAt: Date | null;
      targetCompletes: number | null;
    }>,
    real: { tenantId: string; surveyId: { in: string[] }; isTest: boolean },
    trend: Map<string, { date: string; starts: number; completes: number }>,
    pendingReview: number,
  ): Promise<DashboardGlance> {
    const t = user.tenantId;
    const org = user.role !== 'VIEWER';
    // Each organization-wide part only for members whose permissions open that page (ADR 0072).
    const may = effectiveAccess(user.role, user.permissions);
    const seeCompanies = org && may.companies.view;
    const seeAutomation = org && may.automation.view;
    const seeCalls = org && may.phone.view;
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const active = surveys.filter((s) => !s.archivedAt);
    const ids = active.map((s) => s.id);
    const weekAgo = new Date(Date.now() - 7 * 86_400_000);
    // Plain $match aggregations (index-served), see countBy.
    const base = { tenantId: t, surveyId: { $in: ids }, isTest: false };
    const [perSurvey, reviewRows, monthRows, companyRows, rules, cases, calls, events] = await Promise.all([
      ids.length ? this.countBy(base, { surveyId: 'surveyId', status: 'status' }) : Promise.resolve([]),
      pendingReview && ids.length
        ? this.countBy({ ...base, status: 'COMPLETE', reviewState: 'PENDING' }, { surveyId: 'surveyId' })
        : Promise.resolve([]),
      ids.length
        ? this.countBy({ ...base, status: 'COMPLETE', completedAt: { $gte: { $date: monthStart.toISOString() } } }, {})
        : Promise.resolve([]),
      seeCompanies
        ? this.prisma.company.groupBy({ by: ['kind'], where: { tenantId: t, deletedAt: null }, _count: { _all: true } })
        : Promise.resolve(null),
      seeAutomation
        ? this.prisma.automationRule.findMany({ where: { tenantId: t }, select: { enabled: true, lastFiredAt: true } })
        : Promise.resolve(null),
      seeCalls && ids.length
        ? this.prisma.catiCase.groupBy({
            by: ['status'],
            where: { tenantId: t, surveyId: { in: ids }, status: { in: ['PENDING', 'CALLBACK'] } },
            _count: { _all: true },
          })
        : Promise.resolve(seeCalls ? [] : null),
      seeCalls ? this.prisma.catiCall.count({ where: { tenantId: t, endedAt: { gte: weekAgo } } }) : Promise.resolve(null),
      this.prisma.auditEvent.findMany({
        where: { tenantId: t, action: { in: [...ACTIVITY_ACTIONS] } },
        select: { action: true, actorId: true, entityType: true, entityId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);

    const monthCompletes = monthRows.reduce((n, r) => n + r.n, 0);
    const counts = new Map<string, { responses: number; completes: number }>();
    for (const r of perSurvey) {
      const c = counts.get(r.surveyId ?? '') ?? { responses: 0, completes: 0 };
      c.responses += r.n;
      if (r.status === 'COMPLETE') c.completes += r.n;
      counts.set(r.surveyId ?? '', c);
    }
    const of = (id: string) => counts.get(id) ?? { responses: 0, completes: 0 };
    const name = (s: { id: string; name: string }) => ({ id: s.id, name: s.name });
    const liveAll = active.filter((s) => s.status === 'LIVE');
    const live = liveAll
      .map((s) => ({ id: s.id, name: s.name, ...of(s.id), target: s.targetCompletes ?? null }))
      .sort((a, b) => b.completes - a.completes || a.name.localeCompare(b.name));
    const targeted = live.filter((s) => s.target);
    const field = {
      completes: targeted.reduce((n, s) => n + Math.min(s.completes, s.target ?? 0), 0),
      target: targeted.reduce((n, s) => n + (s.target ?? 0), 0),
      surveys: targeted.length,
    };

    const byId = new Map(active.map((s) => [s.id, s]));
    const attention: DashboardGlance['attention'] = [];
    const push = (kind: DashboardGlance['attention'][number]['kind'], list: Array<{ id: string; name: string }>, count = list.length) => {
      if (count) attention.push({ kind, count, surveys: list.slice(0, 5).map(name) });
    };
    const review = reviewRows.filter((r) => byId.has(r.surveyId ?? '')).sort((a, b) => b.n - a.n);
    push(
      'review',
      review.map((r) => byId.get(r.surveyId ?? '')!),
      pendingReview,
    );
    push(
      'no_responses',
      liveAll.filter((s) => !of(s.id).responses),
    );
    push(
      'near_target',
      live.filter((s) => s.target && s.completes >= s.target * 0.9),
    );
    push(
      'paused',
      active.filter((s) => s.status === 'PAUSED'),
    );
    push(
      'unlaunched',
      active.filter((s) => s.status === 'DRAFT' && !s.liveVersionId),
    );

    let companies: DashboardGlance['companies'] = null;
    if (companyRows) {
      companies = { clients: 0, vendors: 0, both: 0 };
      for (const r of companyRows) {
        if (r.kind === 'CLIENT') companies.clients = r._count._all;
        else if (r.kind === 'VENDOR') companies.vendors = r._count._all;
        else companies.both = r._count._all;
      }
    }
    const fired = rules?.map((r) => r.lastFiredAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0) ?? 0;

    // Trend arrow: the last 7 days against the 7 before (from the 30-day series).
    const days = [...trend.values()];
    const sum = (list: typeof days, k: 'starts' | 'completes') => list.reduce((n, d) => n + d[k], 0);
    const last7 = days.slice(-7);
    const prev7 = days.slice(-14, -7);

    // Activity: survey events on surveys this member can see; company events for members (not viewers).
    const visible = new Set(surveys.map((s) => s.id));
    const shown = events
      .filter((e) => (e.entityType === 'survey' ? visible.has(e.entityId) : seeCompanies && e.entityType === 'company'))
      .slice(0, 10);
    const companyIds = [...new Set(shown.filter((e) => e.entityType === 'company').map((e) => e.entityId))];
    const actorIds = [...new Set(shown.map((e) => e.actorId).filter((x): x is string => !!x))];
    const [companyNames, actors] = await Promise.all([
      companyIds.length
        ? this.prisma.company.findMany({ where: { tenantId: t, id: { in: companyIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      actorIds.length
        ? this.prisma.user.findMany({ where: { tenantId: t, id: { in: actorIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);
    const surveyName = new Map(surveys.map((s) => [s.id, s.name]));
    const companyName = new Map(companyNames.map((c) => [c.id, c.name]));
    const actorName = new Map(actors.map((a) => [a.id, a.name]));

    return {
      live: live.slice(0, 6),
      field,
      attention,
      companies,
      automation: rules
        ? { rules: rules.length, enabled: rules.filter((r) => r.enabled).length, lastFiredAt: fired ? new Date(fired).toISOString() : null }
        : null,
      calls:
        cases && calls !== null
          ? {
              waiting: cases.find((c) => c.status === 'PENDING')?._count._all ?? 0,
              callbacks: cases.find((c) => c.status === 'CALLBACK')?._count._all ?? 0,
              last7Days: calls,
            }
          : null,
      completesThisMonth: monthCompletes,
      week: {
        starts: sum(last7, 'starts'),
        previous: sum(prev7, 'starts'),
        completes: sum(last7, 'completes'),
        previousCompletes: sum(prev7, 'completes'),
      },
      activity: shown.map((e) => ({
        at: e.createdAt.toISOString(),
        action: e.action,
        who: e.actorId ? (actorName.get(e.actorId) ?? null) : null,
        entityType: e.entityType,
        entityId: e.entityId,
        name: (e.entityType === 'survey' ? surveyName.get(e.entityId) : companyName.get(e.entityId)) ?? null,
      })),
    };
  }

  /** Survey dashboard (round 2): trend, question-wise answers, vendors, countries, invitations and the survey's activity. */
  async surveyOverview(user: AuthUser, id: string) {
    const survey = await this.prisma.survey.findFirst({
      where: { ...this.access.surveys(user), id },
      select: { id: true, projectId: true, project: { select: { client: true, clientId: true } } },
    });
    if (!survey) throw new NotFoundException('Survey not found');
    const t = user.tenantId;
    const real = { tenantId: t, surveyId: id, isTest: false };
    const since = new Date(Date.now() - (TREND_DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);
    const [starts, completes, answered, vendorRows, countryRows, vendors, distributions, events] = await Promise.all([
      this.daily(t, [id], since, 'startedAt'),
      this.daily(t, [id], since, 'completedAt'),
      this.prisma.response.aggregateRaw({
        pipeline: [
          { $match: { tenantId: t, surveyId: id, isTest: false } },
          { $project: { k: { $map: { input: { $objectToArray: { $ifNull: ['$answers', {}] } }, in: '$$this.k' } }, status: 1 } },
          { $unwind: '$k' },
          { $group: { _id: '$k', n: { $sum: 1 } } },
        ],
      }) as unknown as Promise<Array<{ _id: string; n: number }>>,
      this.countBy(real, { vendorId: 'vendorId', status: 'status' }),
      this.countBy({ ...real, country: { $ne: null } }, { country: 'country' }),
      this.prisma.vendor.findMany({
        where: { tenantId: t, projectId: survey.projectId, deletedAt: null },
        select: { id: true, name: true, code: true, companyId: true, status: true },
      }),
      this.prisma.distribution.findMany({ where: { tenantId: t, surveyId: id }, select: { id: true } }),
      this.prisma.auditEvent.findMany({
        where: { tenantId: t, entityType: 'survey', entityId: id, action: { in: [...SURVEY_ACTIVITY] } },
        select: { action: true, actorId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 12,
      }),
    ]);
    const invitations = distributions.length
      ? await this.prisma.invitation.groupBy({
          by: ['state'],
          where: { tenantId: t, distributionId: { in: distributions.map((d) => d.id) } },
          _count: { _all: true },
        })
      : [];
    const actorIds = [...new Set(events.map((e) => e.actorId).filter((x): x is string => !!x))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { tenantId: t, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const actorName = new Map(actors.map((a) => [a.id, a.name]));

    const trend: Array<{ date: string; starts: number; completes: number }> = [];
    for (let i = 0; i < TREND_DAYS; i++) trend.push({ date: day(new Date(since.getTime() + i * 86_400_000)), starts: 0, completes: 0 });
    const at = new Map(trend.map((d) => [d.date, d]));
    for (const r of starts) if (at.get(r.d)) at.get(r.d)!.starts = r.n;
    for (const r of completes) if (at.get(r.d)) at.get(r.d)!.completes = r.n;

    const perVendor = new Map<string, { starts: number; completes: number }>();
    for (const r of vendorRows) {
      const k = r.vendorId ?? '';
      const v = perVendor.get(k) ?? { starts: 0, completes: 0 };
      v.starts += r.n;
      if (r.status === 'COMPLETE') v.completes += r.n;
      perVendor.set(k, v);
    }
    const inv = { queued: 0, sent: 0, failed: 0, skipped: 0 };
    for (const r of invitations) inv[r.state.toLowerCase() as keyof typeof inv] = r._count._all;

    return {
      client:
        survey.project.client || survey.project.clientId
          ? { id: survey.project.clientId ?? null, name: survey.project.client ?? null }
          : null,
      trend,
      answered: Object.fromEntries(answered.map((r) => [r._id, Number(r.n)])),
      vendors: [
        ...vendors.map((v) => ({
          id: v.id,
          name: v.name,
          code: v.code,
          companyId: v.companyId ?? null,
          status: v.status ?? 'ACTIVE',
          ...(perVendor.get(v.id) ?? { starts: 0, completes: 0 }),
        })),
        ...(perVendor.get('') ? [{ id: null, name: null, code: null, companyId: null, status: null, ...perVendor.get('')! }] : []),
      ],
      countries: countryRows.map((r) => ({ code: (r.country ?? '').toUpperCase(), count: r.n })).sort((a, b) => b.count - a.count),
      invitations: distributions.length ? inv : null,
      activity: events.map((e) => ({
        at: e.createdAt.toISOString(),
        action: e.action,
        who: e.actorId ? (actorName.get(e.actorId) ?? null) : null,
      })),
    };
  }

  /** Company dashboard (round 2): the company's profile, its surveys (as client or as vendor), numbers and activity. */
  async companyOverview(user: AuthUser, id: string) {
    const t = user.tenantId;
    const company = await this.prisma.company.findFirst({
      where: { id, tenantId: t, deletedAt: null },
      select: {
        id: true,
        kind: true,
        name: true,
        code: true,
        contactName: true,
        projectManager: true,
        salesPersonId: true,
        email: true,
        phone: true,
        website: true,
        address: true,
        country: true,
        notes: true,
        logo: true,
        staticUrls: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!company) throw new NotFoundException('Company not found');
    const visible = this.access.surveys(user);
    const isClient = company.kind !== 'VENDOR';
    const isVendor = company.kind !== 'CLIENT';
    const [asClient, vendorRows, salesPerson, events] = await Promise.all([
      isClient
        ? this.prisma.survey.findMany({
            where: { AND: [visible, { project: { clientId: company.id } }] },
            select: {
              id: true,
              name: true,
              status: true,
              targetCompletes: true,
              createdAt: true,
              firstPublishedAt: true,
              archivedAt: true,
            },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      isVendor
        ? this.prisma.vendor.findMany({
            where: { tenantId: t, companyId: company.id, deletedAt: null },
            select: { id: true, projectId: true, status: true, createdAt: true },
          })
        : Promise.resolve([]),
      company.salesPersonId
        ? this.prisma.user.findFirst({ where: { tenantId: t, id: company.salesPersonId }, select: { name: true } })
        : Promise.resolve(null),
      this.prisma.auditEvent.findMany({
        where: { tenantId: t, entityType: 'company', entityId: company.id },
        select: { action: true, actorId: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    const asVendor = vendorRows.length
      ? await this.prisma.survey.findMany({
          where: { ...visible, projectId: { in: [...new Set(vendorRows.map((v) => v.projectId))] } },
          select: {
            id: true,
            name: true,
            status: true,
            targetCompletes: true,
            createdAt: true,
            firstPublishedAt: true,
            archivedAt: true,
            projectId: true,
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const vendorIds = vendorRows.map((v) => v.id);
    const surveyIds = [...new Set([...asClient.map((s) => s.id), ...asVendor.map((s) => s.id)])];
    const [clientCounts, vendorCounts] = await Promise.all([
      asClient.length
        ? this.countBy(
            { tenantId: t, surveyId: { $in: asClient.map((s) => s.id) }, isTest: false },
            { surveyId: 'surveyId', status: 'status' },
          )
        : Promise.resolve([]),
      vendorIds.length
        ? this.countBy(
            { tenantId: t, surveyId: { $in: surveyIds }, isTest: false, vendorId: { $in: vendorIds } },
            { surveyId: 'surveyId', status: 'status' },
          )
        : Promise.resolve([]),
    ]);
    const tally = (rows: Array<{ surveyId: string | null; status: string | null; n: number }>) => {
      const m = new Map<string, { responses: number; completes: number; terminates: number }>();
      for (const r of rows) {
        const c = m.get(r.surveyId ?? '') ?? { responses: 0, completes: 0, terminates: 0 };
        c.responses += r.n;
        if (r.status === 'COMPLETE') c.completes += r.n;
        if (r.status === 'TERMINATE') c.terminates += r.n;
        m.set(r.surveyId ?? '', c);
      }
      return m;
    };
    const cc = tally(clientCounts);
    const vc = tally(vendorCounts);
    const zero = { responses: 0, completes: 0, terminates: 0 };
    const vendorStatus = new Map(vendorRows.map((v) => [v.projectId, v.status ?? 'ACTIVE']));
    const actorIds = [...new Set(events.map((e) => e.actorId).filter((x): x is string => !!x))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { tenantId: t, id: { in: actorIds } }, select: { id: true, name: true } })
      : [];
    const actorName = new Map(actors.map((a) => [a.id, a.name]));
    const surveyLine = (s: {
      id: string;
      name: string;
      status: SurveyStatus;
      targetCompletes: number | null;
      createdAt: Date;
      firstPublishedAt: Date | null;
      archivedAt: Date | null;
    }) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      archived: !!s.archivedAt,
      target: s.targetCompletes ?? null,
      createdAt: s.createdAt.toISOString(),
      firstPublishedAt: s.firstPublishedAt?.toISOString() ?? null,
    });
    const { staticUrls, salesPersonId: _sp, ...profile } = company;
    return {
      company: {
        ...profile,
        createdAt: company.createdAt.toISOString(),
        updatedAt: company.updatedAt.toISOString(),
        salesPerson: salesPerson?.name ?? null,
        endLinksSet: Object.keys((staticUrls as Record<string, unknown>) ?? {}).length,
      },
      asClient: asClient.map((s) => ({ ...surveyLine(s), ...(cc.get(s.id) ?? zero) })),
      asVendor: asVendor.map((s) => ({
        ...surveyLine(s),
        vendorStatus: vendorStatus.get(s.projectId) ?? 'ACTIVE',
        ...(vc.get(s.id) ?? zero),
      })),
      activity: events.map((e) => ({
        at: e.createdAt.toISOString(),
        action: e.action,
        who: e.actorId ? (actorName.get(e.actorId) ?? null) : null,
      })),
    };
  }

  /** Top-bar search: projects and surveys the member can see whose name (or client) contains the text. */
  async search(user: AuthUser, q?: string) {
    const text = (q ?? '').trim().slice(0, 100);
    if (!text) return { projects: [], surveys: [] };
    const contains = { contains: text, mode: 'insensitive' as const };
    const [projects, surveys] = await Promise.all([
      this.prisma.project.findMany({
        where: { ...this.access.projects(user), OR: [{ name: contains }, { client: contains }] },
        select: { id: true, name: true, client: true },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      this.prisma.survey.findMany({
        // Surveys are filed by client (issue #141), so a survey is found by its client's name too.
        // Archived surveys are not found here: they open only after an admin restores them (Settings > Archived surveys).
        where: { ...this.access.surveys(user), archivedAt: null, OR: [{ name: contains }, { project: { client: contains } }] },
        select: { id: true, name: true, status: true, projectId: true, project: { select: { name: true, client: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
    ]);
    return {
      projects,
      surveys: surveys.map((s) => ({
        id: s.id,
        name: s.name,
        status: s.status,
        projectId: s.projectId,
        projectName: s.project.name,
        client: s.project.client ?? null,
      })),
    };
  }
}

/** Express routes of DashboardController (mounted by src/http/app.ts). */
export function dashboardControllerRoutes(r: Router, c: DashboardController, kit: RouteKit) {
  r.get(
    '/api/dashboard',
    ...kit.route(
      { controller: 'DashboardController', handler: 'summary', method: 'get', roles: ['ADMIN', 'PROGRAMMER', 'VIEWER'] },
      (req) => c.summary(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/dashboard/surveys/:id',
    ...kit.route(
      { controller: 'DashboardController', handler: 'surveyOverview', method: 'get', roles: ['ADMIN', 'PROGRAMMER', 'VIEWER'] },
      (req) => c.surveyOverview(req.user as AuthUser, req.params.id as string),
    ),
  );
  r.get(
    '/api/dashboard/companies/:id',
    ...kit.route({ controller: 'DashboardController', handler: 'companyOverview', method: 'get', roles: ['ADMIN', 'PROGRAMMER'] }, (req) =>
      c.companyOverview(req.user as AuthUser, req.params.id as string),
    ),
  );
  r.get(
    '/api/dashboard/search',
    ...kit.route({ controller: 'DashboardController', handler: 'search', method: 'get', roles: ['ADMIN', 'PROGRAMMER', 'VIEWER'] }, (req) =>
      c.search(req.user as AuthUser, req.query.q as string),
    ),
  );
}
