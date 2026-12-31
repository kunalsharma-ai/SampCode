/**
 * Greetings (Kunal 2026-12-31, ADR 0094).
 *
 *   GET  /api/me/greetings           what the studio needs once per session: the organization's settings for the
 *                                    member's role, the member's own preferences and facts from real data
 *                                    (first visit, days away, last survey worked on, milestones, plan change).
 *                                    Remembers this visit, so "days away" counts from now on the next call.
 *   PUT  /api/me/greetings/prefs     the member's own choices: cinematic / light / off, sound and volume.
 *   POST /api/me/greetings/seen      milestones the member has now been congratulated on.
 *   GET  /api/tenant/greetings       the greeting manager (Settings > Greetings), administrators only.
 *   PUT  /api/tenant/greetings
 *
 * Nothing is invented: milestones come from counts of the member's own surveys and responses, occasions from
 * real dates (the calendar, the account's and organization's creation dates, or dates an administrator set).
 */
import type { Router } from 'express';
import type { Prisma } from '@zapx/db';
import type { RouteKit } from '../http/routes';
import { BadRequestException, ForbiddenException } from '../http/errors';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';
import { ALL_ROLES } from '../auth/decorators';
import { planOf } from '../plans/plans';
import {
  MILESTONES,
  MILESTONE_IDS,
  sanitizePrefs,
  sanitizeSettings,
  settingsFor,
  validateSettings,
  type GreetingPrefs,
  type GreetingState,
} from './greetings';

type Stored = Partial<GreetingPrefs> & GreetingState;

const DAY = 86_400_000;

export class GreetingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  private signedIn(user: AuthUser) {
    if (user.apiKeyId) throw new ForbiddenException('Greetings belong to a signed-in member, not an API key');
  }

  private async load(user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: {
        name: true,
        createdAt: true,
        preferences: true,
        tenant: { select: { name: true, createdAt: true, plan: true, greetingSettings: true } },
      },
    });
    const prefs = (u.preferences ?? {}) as Record<string, unknown>;
    const stored = (prefs.greetings && typeof prefs.greetings === 'object' ? prefs.greetings : {}) as Stored;
    return { u, prefs, stored };
  }

  private async save(user: AuthUser, prefs: Record<string, unknown>, greetings: Stored) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { preferences: { ...prefs, greetings } as unknown as Prisma.InputJsonValue },
    });
  }

  async context(user: AuthUser) {
    this.signedIn(user);
    const { u, prefs, stored } = await this.load(user);
    const now = new Date();
    const lastVisit = stored.lastVisitAt ? new Date(stored.lastVisitAt) : null;
    const staff = user.role === 'ADMIN' || user.role === 'PROGRAMMER';

    // Real counts, only for members who build surveys (viewers and interviewers get no survey milestones).
    let counts = { surveys: 0, published: 0, completes: 0 };
    let lastSurvey: { id: string; name: string; status: string; responsesSince: number | null } | null = null;
    let responsesSince: number | null = null;
    if (staff) {
      const where = { ...this.access.surveys(user), archivedAt: null };
      const surveys = await this.prisma.survey.findMany({ where, select: { id: true, firstPublishedAt: true } });
      const ids = surveys.map((s) => s.id);
      const db = this.prisma.forTenant(user.tenantId);
      const real = { tenantId: user.tenantId, surveyId: { in: ids }, isTest: false };
      const [completes, since, lastEvent] = await Promise.all([
        ids.length ? db.response.count({ where: { ...real, status: 'COMPLETE' } }) : 0,
        lastVisit && ids.length ? db.response.count({ where: { ...real, startedAt: { gt: lastVisit } } }) : null,
        // The survey this member last worked on: their newest survey entry in the operation log.
        ids.length
          ? this.prisma.auditEvent.findFirst({
              where: { tenantId: user.tenantId, actorId: user.id, entityType: 'survey', entityId: { in: ids } },
              orderBy: { createdAt: 'desc' },
              select: { entityId: true },
            })
          : null,
      ]);
      counts = { surveys: ids.length, published: surveys.filter((s) => s.firstPublishedAt).length, completes };
      responsesSince = since;
      if (lastEvent) {
        const s = await this.prisma.survey.findFirst({
          where: { ...where, id: lastEvent.entityId },
          select: { id: true, name: true, status: true },
        });
        if (s)
          lastSurvey = {
            ...s,
            responsesSince: lastVisit
              ? await db.response.count({ where: { tenantId: user.tenantId, surveyId: s.id, isTest: false, startedAt: { gt: lastVisit } } })
              : null,
          };
      }
    }

    const reached = MILESTONES.filter((m) => m.reached(counts)).map((m) => m.id);
    // The first time greetings meet a member, what they already reached counts as celebrated: no late parties.
    const celebrated = stored.celebrated ?? reached;
    const pending = staff ? reached.filter((id) => !celebrated.includes(id)) : [];

    const plan = u.tenant.plan;
    const planChanged = user.role === 'ADMIN' && stored.plan !== undefined && stored.plan !== plan ? { from: stored.plan, to: plan } : null;

    await this.save(user, prefs, { ...stored, lastVisitAt: now.toISOString(), celebrated, plan });

    return {
      settings: settingsFor(sanitizeSettings(u.tenant.greetingSettings), user.role),
      prefs: sanitizePrefs(stored),
      context: {
        name: u.name,
        organization: u.tenant.name,
        role: user.role,
        firstVisit: !lastVisit,
        lastVisitAt: lastVisit?.toISOString() ?? null,
        daysAway: lastVisit ? Math.floor((now.getTime() - lastVisit.getTime()) / DAY) : null,
        accountCreatedAt: u.createdAt.toISOString(),
        organizationCreatedAt: u.tenant.createdAt.toISOString(),
        counts,
        responsesSince,
        lastSurvey,
        milestones: pending,
        plan: { code: plan, name: planOf(plan).name, changed: planChanged ? { from: planOf(planChanged.from).name } : null },
      },
    };
  }

  async putPrefs(user: AuthUser, body: unknown) {
    this.signedIn(user);
    const { prefs, stored } = await this.load(user);
    const next = sanitizePrefs({ ...sanitizePrefs(stored), ...((body ?? {}) as object) });
    await this.save(user, prefs, { ...stored, ...next });
    return next;
  }

  async seen(user: AuthUser, body: unknown) {
    this.signedIn(user);
    const ids = (body as { milestones?: unknown } | null)?.milestones;
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !MILESTONE_IDS.has(x)))
      throw new BadRequestException('Send the milestones as a list of milestone ids');
    const { prefs, stored } = await this.load(user);
    const celebrated = [...new Set([...(stored.celebrated ?? []), ...(ids as string[])])];
    await this.save(user, prefs, { ...stored, celebrated });
    return { celebrated };
  }

  async getTenant(user: AuthUser) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId }, select: { greetingSettings: true } });
    return sanitizeSettings(t.greetingSettings);
  }

  async putTenant(user: AuthUser, body: unknown) {
    const issues = validateSettings(body);
    if (issues.length) throw new BadRequestException({ message: 'Check the greeting settings', issues });
    const before = await this.getTenant(user);
    const next = sanitizeSettings(body);
    const stamp = new Date().toISOString();
    // A message or occasion whose words, dates or look changed gets a new "updated" time.
    const touched = <T extends { id: string; updatedAt: string }>(list: T[], old: T[]) =>
      list.map((x) => {
        const prev = old.find((o) => o.id === x.id);
        const same = prev && JSON.stringify({ ...prev, updatedAt: '' }) === JSON.stringify({ ...x, updatedAt: '' });
        return { ...x, updatedAt: same ? prev.updatedAt : stamp };
      });
    next.messages = touched(next.messages, before.messages);
    next.occasions = touched(next.occasions, before.occasions);
    await this.prisma.tenant.update({
      where: { id: user.tenantId },
      data: { greetingSettings: next as unknown as Prisma.InputJsonValue },
    });
    await this.audit.record(user, 'tenant.greetings_update', 'tenant', user.tenantId, {
      off: Object.entries(next.categories)
        .filter(([, c]) => !c.enabled)
        .map(([k]) => k),
      messages: next.messages.filter((m) => !m.archived).length,
      occasions: next.occasions.filter((o) => !o.archived).length,
    });
    return next;
  }
}

/** Express routes of GreetingsController (mounted by src/http/app.ts). */
export function greetingsControllerRoutes(r: Router, c: GreetingsController, kit: RouteKit) {
  r.get(
    '/api/me/greetings',
    ...kit.route({ controller: 'GreetingsController', handler: 'context', method: 'get', roles: [...ALL_ROLES], viewers: true }, (req) =>
      c.context(req.user as AuthUser),
    ),
  );
  r.put(
    '/api/me/greetings/prefs',
    ...kit.route({ controller: 'GreetingsController', handler: 'putPrefs', method: 'put', roles: [...ALL_ROLES], viewers: true }, (req) =>
      c.putPrefs(req.user as AuthUser, req.body),
    ),
  );
  r.post(
    '/api/me/greetings/seen',
    ...kit.route(
      { controller: 'GreetingsController', handler: 'seen', method: 'post', status: 200, roles: [...ALL_ROLES], viewers: true },
      (req) => c.seen(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/tenant/greetings',
    ...kit.route({ controller: 'GreetingsController', handler: 'getTenant', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.getTenant(req.user as AuthUser),
    ),
  );
  r.put(
    '/api/tenant/greetings',
    ...kit.route({ controller: 'GreetingsController', handler: 'putTenant', method: 'put', roles: ['ADMIN'] }, (req) =>
      c.putTenant(req.user as AuthUser, req.body),
    ),
  );
}
