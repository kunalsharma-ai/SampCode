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

    const db = this.prisma.forTenant(user.tenantId);
    const real = { tenantId: user.tenantId, surveyId: { in: ids }, isTest: false };
    const since = new Date(Date.now() - (TREND_DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);

    const [statusRows, modeRows, deviceRows, countryRows, rejected, pending, perSurvey, starts, completes, qaRuns, avgRows] =
      await Promise.all([
        db.response.groupBy({ by: ['status'], where: real, _count: { _all: true } }),
        db.response.groupBy({ by: ['mode'], where: real, _count: { _all: true } }),
        db.response.groupBy({ by: ['device'], where: real, _count: { _all: true } }),
        db.response.groupBy({ by: ['country'], where: { ...real, country: { not: null } }, _count: { _all: true } }),
        db.response.count({ where: { ...real, status: 'COMPLETE', reviewState: 'REJECTED' } }),
        db.response.count({ where: { ...real, status: 'COMPLETE', reviewState: 'PENDING' } }),
        db.response.groupBy({
          by: ['surveyId', 'status'],
          where: { ...real, surveyId: { in: surveys.slice(0, 6).map((s) => s.id) } },
          _count: { _all: true },
        }),
        this.daily(user.tenantId, ids, since, 'startedAt'),
        this.daily(user.tenantId, ids, since, 'completedAt'),
        this.prisma.qaRun.findMany({
          where: { tenantId: user.tenantId, surveyId: { in: ids } },
          select: { surveyId: true, passed: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        }),
        ids.length
          ? (this.prisma.response.aggregateRaw({
              pipeline: [
                {
                  $match: {
                    tenantId: user.tenantId,
                    surveyId: { $in: ids },
                    isTest: false,
                    status: 'COMPLETE',
                    startedAt: { $ne: null },
                    completedAt: { $ne: null },
                  },
                },
                { $project: { ms: { $subtract: ['$completedAt', '$startedAt'] } } },
                { $match: { ms: { $gte: 0, $lte: 86_400_000 } } },
                { $group: { _id: null, avg: { $avg: '$ms' }, n: { $sum: 1 } } },
              ],
            }) as unknown as Promise<Array<{ avg: number; n: number }>>)
          : Promise.resolve([] as Array<{ avg: number; n: number }>),
      ]);

    const responseStatus = zeroes(RESPONSE_STATUSES);
    for (const r of statusRows) responseStatus[r.status] = r._count._all;
    const byMode = { CAWI: 0, CAPI: 0, CATI: 0 };
    for (const r of modeRows) byMode[r.mode] = r._count._all;
    const byDevice = { desktop: 0, mobile: 0, tablet: 0, unknown: 0 };
    for (const r of deviceRows) {
      const k = r.device === 'desktop' || r.device === 'mobile' || r.device === 'tablet' ? r.device : 'unknown';
      byDevice[k] += r._count._all;
    }
    const countryList = countryRows
      .map((r) => ({ code: (r.country ?? '').toUpperCase(), count: r._count._all }))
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
        total: statusRows.reduce((n, r) => n + r._count._all, 0),
        byStatus: responseStatus,
        byMode,
        byDevice,
        rejectedInReview: rejected,
        pendingReview: pending,
        countries: countryList.length,
        topCountries: countryList.slice(0, 8),
        avgCompletionSeconds: avgRows[0]?.n ? Math.round(Number(avgRows[0].avg) / 1000) : null,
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
