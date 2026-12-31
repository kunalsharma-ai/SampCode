import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import type { ResponseStatus, SurveyStatus } from '@zapx/db';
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

    return {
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
    '/api/dashboard/search',
    ...kit.route({ controller: 'DashboardController', handler: 'search', method: 'get', roles: ['ADMIN', 'PROGRAMMER', 'VIEWER'] }, (req) =>
      c.search(req.user as AuthUser, req.query.q as string),
    ),
  );
}
