import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { type PrismaService } from '../common/prisma.service';
import { type AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';
import { isViewerMember } from '../common/access.service';
import { adoptLegacyViewerGrants } from './legacy-grants';

/**
 * Live survey status for viewers (Kunal 2026-12-30, ADR 0080).
 *
 * Viewers are external people (for example a client) who only check how the surveys picked for them are going.
 * This is the one studio endpoint they reach: per survey its name, status, target and totals (clicks, completes,
 * terminates, over quota, quality or security terminates, in progress, drop-outs) and two rates. On purpose it
 * answers NO vendor or client names, no per-vendor figures, no links, no respondents, no money and no
 * questionnaire: only counts. Test responses are left out.
 */

/** Statuses counted as quality or security terminates. */
const QUALITY = ['QUALITY_FAIL', 'SECURITY_REJECT', 'DUPLICATE'];
/** Statuses counted as drop-outs (left, or stopped by an error, before finishing). */
const DROPPED = ['PARTIAL', 'TECHNICAL_ERROR'];

export interface ViewerCounts {
  /** Every entry: interviews started plus entries turned away before an interview began (security checks, closed links). */
  clicks: number;
  completes: number;
  terminates: number;
  overQuota: number;
  /** Quality fails, security rejects, duplicates and entries turned away at the door. */
  qualityTerminates: number;
  inProgress: number;
  dropOuts: number;
}

export interface ViewerSurvey {
  id: string;
  name: string;
  status: string;
  published: boolean;
  firstPublishedAt: Date | null;
  target: number | null;
  /** Completes as a percentage of the target, or null without a target. */
  progress: number | null;
  counts: ViewerCounts;
  /** Completes / (completes + terminates), in percent. */
  incidence: number | null;
  /** Completes / clicks, in percent. */
  conversion: number | null;
  lastActivityAt: Date | null;
}

const zero = (): ViewerCounts => ({
  clicks: 0,
  completes: 0,
  terminates: 0,
  overQuota: 0,
  qualityTerminates: 0,
  inProgress: 0,
  dropOuts: 0,
});
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

export class ViewerStatusController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /**
   * The surveys the member can see, with live counts. For a viewer only the surveys ticked for them, and only while
   * Live, On hold or Closed (ADR 0082, via AccessService.surveys).
   */
  async surveys(user: AuthUser) {
    if (isViewerMember(user)) await adoptLegacyViewerGrants(this.prisma, user.tenantId, user.id);
    const [surveys, me] = await Promise.all([
      this.prisma.survey.findMany({
        where: { ...this.access.surveys(user), archivedAt: null },
        select: { id: true, name: true, status: true, liveVersionId: true, firstPublishedAt: true, targetCompletes: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.user.findUnique({ where: { id: user.id }, select: { accessStartsAt: true, accessExpiresAt: true } }),
    ]);
    const ids = surveys.map((s) => s.id);
    const [byStatus, entryRejects, last] = ids.length
      ? await Promise.all([
          this.prisma.response.groupBy({
            by: ['surveyId', 'status'],
            where: { surveyId: { in: ids }, isTest: false },
            _count: { _all: true },
          }),
          this.prisma.redirectEvent.groupBy({
            by: ['surveyId'],
            where: { surveyId: { in: ids }, isTest: false, responseId: null },
            _count: { _all: true },
          }),
          this.prisma.response.groupBy({ by: ['surveyId'], where: { surveyId: { in: ids }, isTest: false }, _max: { startedAt: true } }),
        ])
      : [[], [], []];

    const counts = new Map<string, ViewerCounts>(ids.map((id) => [id, zero()]));
    for (const r of byStatus) {
      const c = counts.get(r.surveyId);
      if (!c) continue;
      const n = r._count._all;
      c.clicks += n;
      if (r.status === 'COMPLETE') c.completes += n;
      else if (r.status === 'TERMINATE') c.terminates += n;
      else if (r.status === 'QUOTA_FULL') c.overQuota += n;
      else if (QUALITY.includes(r.status)) c.qualityTerminates += n;
      else if (r.status === 'IN_PROGRESS') c.inProgress += n;
      else if (DROPPED.includes(r.status)) c.dropOuts += n;
    }
    for (const r of entryRejects) {
      const c = counts.get(r.surveyId);
      if (!c) continue;
      c.clicks += r._count._all;
      c.qualityTerminates += r._count._all;
    }
    const lastAt = new Map(last.map((r) => [r.surveyId, r._max.startedAt ?? null]));

    const rows: ViewerSurvey[] = surveys.map((s) => {
      const c = counts.get(s.id)!;
      return {
        id: s.id,
        name: s.name,
        status: s.status,
        published: !!s.liveVersionId,
        firstPublishedAt: s.firstPublishedAt,
        target: s.targetCompletes ?? null,
        progress: s.targetCompletes ? pct(c.completes, s.targetCompletes) : null,
        counts: c,
        incidence: pct(c.completes, c.completes + c.terminates),
        conversion: pct(c.completes, c.clicks),
        lastActivityAt: lastAt.get(s.id) ?? null,
      };
    });
    const totals = rows.reduce((t, r) => {
      for (const k of Object.keys(t) as (keyof ViewerCounts)[]) t[k] += r.counts[k];
      return t;
    }, zero());
    return {
      generatedAt: new Date(),
      access: { startsAt: me?.accessStartsAt ?? null, expiresAt: me?.accessExpiresAt ?? null },
      totals,
      incidence: pct(totals.completes, totals.completes + totals.terminates),
      conversion: pct(totals.completes, totals.clicks),
      surveys: rows,
    };
  }
}

/** Express routes of ViewerStatusController (mounted by src/http/app.ts). */
export function viewerStatusControllerRoutes(r: Router, c: ViewerStatusController, kit: RouteKit) {
  r.get(
    '/api/viewer/surveys',
    ...kit.route(
      { controller: 'ViewerStatusController', handler: 'surveys', method: 'get', roles: ['ADMIN', 'PROGRAMMER', 'VIEWER'], viewers: true },
      (req) => c.surveys(req.user as AuthUser),
    ),
  );
}
