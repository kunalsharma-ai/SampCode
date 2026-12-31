import { randomBytes } from 'node:crypto';
import type { Router } from 'express';
import { z } from 'zod';
import { GoneException, NotFoundException, UnauthorizedException } from '../http/errors';
import type { RouteKit } from '../http/routes';
import { config } from '../config';
import { parseBody } from '../common/validation';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { type AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import { type SurveysService } from './surveys.service';
import { assertNotArchived } from './archived';

/** PUBLIC: anyone with the link. MEMBERS: only signed-in members of the organization who can see the survey. */
export const REPORTAL_MODES = ['PUBLIC', 'MEMBERS'] as const;
type Mode = (typeof REPORTAL_MODES)[number];

const updateSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(REPORTAL_MODES).optional(),
  /** Make a new link: the old one stops working. */
  newLink: z.boolean().optional(),
});

/** Days of daily figures on the report. */
const DAYS = 14;
/** Completes read for the interview length and the daily figures. */
const MAX_ROWS = 50_000;

const QUALITY = new Set(['QUALITY_FAIL', 'SECURITY_REJECT', 'DUPLICATE']);
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Issue #145: a reportal link for every survey. The link opens a status report (title, status, publish dates,
 * completes against the target, outcomes, interview length, daily progress, vendors) that is either public
 * (anyone with the link) or for signed-in members who can see the survey. Test responses are left out.
 */
export class ReportalController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly surveys: SurveysService,
  ) {}

  private static url(token: string) {
    return `${config().STUDIO_URL.replace(/\/$/, '')}/reportal/${token}`;
  }

  private static present(s: { reportalToken: string | null; reportalMode: string | null }) {
    return s.reportalToken
      ? { enabled: true, mode: (s.reportalMode as Mode) ?? 'PUBLIC', url: ReportalController.url(s.reportalToken) }
      : { enabled: false, mode: (s.reportalMode as Mode) ?? 'PUBLIC', url: null };
  }

  async settings(user: AuthUser, id: string) {
    return ReportalController.present(await this.surveys.getSurvey(user, id));
  }

  async update(user: AuthUser, id: string, body: unknown) {
    const input = parseBody(updateSchema, body);
    const survey = await this.surveys.getSurvey(user, id);
    const mode = input.mode ?? (survey.reportalMode as Mode | null) ?? 'PUBLIC';
    const token = !input.enabled
      ? null
      : input.newLink || !survey.reportalToken
        ? randomBytes(18).toString('base64url')
        : survey.reportalToken;
    const updated = await this.prisma.survey.update({ where: { id }, data: { reportalToken: token, reportalMode: mode } });
    await this.audit.record(user, 'survey.reportal', 'survey', id, { enabled: input.enabled, mode, newLink: !!input.newLink });
    return ReportalController.present(updated);
  }

  /** The report for anyone with a public link. A members-only link asks for sign-in (401, code REPORTAL_SIGN_IN). */
  async publicView(token: string) {
    const survey = await this.prisma.survey.findFirst({ where: { reportalToken: token, deletedAt: null } });
    if (!survey || !token) throw new NotFoundException('This reportal link does not exist or was switched off');
    // Kunal 2026-12-31: an archived survey is not viewable anywhere until an admin restores it.
    if (survey.archivedAt) throw new GoneException('This report is not available because the survey is archived');
    if (survey.reportalMode === 'MEMBERS')
      throw new UnauthorizedException({ message: 'Sign in to see this report', code: 'REPORTAL_SIGN_IN', statusCode: 401 });
    return this.report(survey.id);
  }

  /** The report for a signed-in member who can see the survey (members-only and public links). */
  async memberView(user: AuthUser, token: string) {
    const survey = await this.prisma.survey.findFirst({ where: { reportalToken: token, ...this.access.surveys(user) } });
    if (!survey || !token) throw new NotFoundException('This reportal link does not exist, was switched off or is not for you');
    assertNotArchived(survey);
    return this.report(survey.id);
  }

  private async report(id: string) {
    const survey = await this.prisma.survey.findUniqueOrThrow({
      where: { id },
      include: { project: { select: { client: true, category: true } } },
    });
    const live = survey.liveVersionId
      ? await this.prisma.surveyVersion.findUnique({
          where: { id: survey.liveVersionId },
          select: { version: true, publishedAt: true, presentation: true },
        })
      : null;
    const theme = ((live?.presentation as { theme?: { headerText?: string } } | null)?.theme ?? {}) as { headerText?: string };
    const real = { surveyId: id, isTest: false };
    const [byStatus, byVendor, last] = await Promise.all([
      this.prisma.response.groupBy({ by: ['status'], where: real, _count: { _all: true } }),
      this.prisma.response.groupBy({ by: ['vendorId', 'status'], where: real, _count: { _all: true } }),
      this.prisma.response.findFirst({ where: real, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    ]);
    const n = (s: string) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
    const started = byStatus.reduce((t, r) => t + r._count._all, 0);
    const completes = n('COMPLETE');
    const terminates = n('TERMINATE');
    const quotaFull = n('QUOTA_FULL');
    const qualityFail = byStatus.filter((r) => QUALITY.has(r.status)).reduce((t, r) => t + r._count._all, 0);
    const inProgress = n('IN_PROGRESS');

    // Interview length (median of completes, interviews over 24 hours left out) and the last 14 days.
    const since = new Date(Date.now() - (DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);
    const [doneRows, recentStarts] = await Promise.all([
      this.prisma.response.findMany({
        where: { ...real, status: 'COMPLETE' },
        select: { startedAt: true, completedAt: true },
        orderBy: { startedAt: 'desc' },
        take: MAX_ROWS,
      }),
      this.prisma.response.findMany({ where: { ...real, startedAt: { gte: since } }, select: { startedAt: true }, take: MAX_ROWS }),
    ]);
    const lengths = doneRows
      .map((r) => (r.completedAt ? (r.completedAt.getTime() - r.startedAt.getTime()) / 1000 : -1))
      .filter((s) => s > 0 && s < 86_400)
      .sort((a, b) => a - b);
    const median = lengths.length ? lengths[Math.floor(lengths.length / 2)]! : null;
    const daily = new Map<string, { date: string; starts: number; completes: number }>();
    for (let i = 0; i < DAYS; i++) {
      const d = day(new Date(since.getTime() + i * 86_400_000));
      daily.set(d, { date: d, starts: 0, completes: 0 });
    }
    for (const r of recentStarts) {
      const e = daily.get(day(r.startedAt));
      if (e) e.starts++;
    }
    for (const r of doneRows) {
      const e = r.completedAt ? daily.get(day(r.completedAt)) : undefined;
      if (e) e.completes++;
    }

    const vendorIds = [...new Set(byVendor.map((r) => r.vendorId).filter((v): v is string => !!v))];
    const names = new Map(
      (vendorIds.length
        ? await this.prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, name: true } })
        : []
      ).map((v) => [v.id, v.name]),
    );
    const vendors = new Map<string, { name: string; starts: number; completes: number; terminates: number; quotaFull: number }>();
    for (const r of byVendor) {
      const key = r.vendorId ?? '';
      const v = vendors.get(key) ?? {
        name: r.vendorId ? (names.get(r.vendorId) ?? 'Vendor') : 'Direct link',
        starts: 0,
        completes: 0,
        terminates: 0,
        quotaFull: 0,
      };
      v.starts += r._count._all;
      if (r.status === 'COMPLETE') v.completes += r._count._all;
      if (r.status === 'TERMINATE') v.terminates += r._count._all;
      if (r.status === 'QUOTA_FULL') v.quotaFull += r._count._all;
      vendors.set(key, v);
    }

    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
    return {
      generatedAt: new Date(),
      survey: {
        name: survey.name,
        title: theme.headerText?.trim() || survey.name,
        client: survey.project.client ?? null,
        category: survey.project.category ?? null,
        status: survey.status,
        archived: !!survey.archivedAt,
        published: !!survey.liveVersionId,
        liveVersion: live?.version ?? null,
        firstPublishedAt: survey.firstPublishedAt,
        lastPublishedAt: live?.publishedAt ?? null,
        createdAt: survey.createdAt,
      },
      target: survey.targetCompletes ?? null,
      progress: survey.targetCompletes ? pct(completes, survey.targetCompletes) : null,
      counts: {
        started,
        completes,
        terminates,
        quotaFull,
        qualityFail,
        inProgress,
        other: started - completes - terminates - quotaFull - qualityFail - inProgress,
      },
      completionRate: pct(completes, started),
      incidenceRate: pct(completes, completes + terminates),
      medianSeconds: median === null ? null : Math.round(median),
      lastResponseAt: last?.startedAt ?? null,
      daily: [...daily.values()],
      vendors: [...vendors.values()].sort((a, b) => b.starts - a.starts),
    };
  }
}

/** Express routes of ReportalController (mounted by src/http/app.ts). */
export function reportalControllerRoutes(r: Router, c: ReportalController, kit: RouteKit) {
  r.get(
    '/api/surveys/:id/reportal',
    ...kit.route({ controller: 'ReportalController', handler: 'settings', method: 'get' }, (req) =>
      c.settings(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/reportal',
    ...kit.route({ controller: 'ReportalController', handler: 'update', method: 'put', roles: CAN_EDIT }, (req) =>
      c.update(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/public/reportal/:token',
    ...kit.route(
      { controller: 'ReportalController', handler: 'publicView', method: 'get', public: true, throttle: { limit: 60, ttl: 60_000 } },
      (req) => c.publicView(req.params.token),
    ),
  );
  r.get(
    '/api/reportal/:token',
    ...kit.route({ controller: 'ReportalController', handler: 'memberView', method: 'get' }, (req) =>
      c.memberView(req.user as AuthUser, req.params.token),
    ),
  );
}
