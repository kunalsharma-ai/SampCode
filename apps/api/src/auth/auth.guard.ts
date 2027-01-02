import { ForbiddenException, UnauthorizedException } from '../http/errors';
import type { JwtService } from '../http/jwt';
import type { Authenticator } from '../http/routes';
import type { Request } from 'express';
import { type PrismaService } from '../common/prisma.service';
import { parseApiKey, secretMatches } from './api-keys';
import { API_KEY_PREFIX, AUTH_COOKIE, CLIENT_HEADER, CSRF_HEADER, lowerRole, type AuthUser, type RoleName } from './auth.types';
import { IDENTITY_BLOCKED } from './account.service';
import { SESSION_ALGORITHMS } from './session';
import { assertNoMaintenance, FEATURE_OFF, featureOpen } from '../platform/controls';
import { type ControlsService } from '../platform/controls.service';
import { type PlanCatalogService } from '../super-admin/plan-catalog.service';
import { featureClosed, featureForRoute, resolveEntitlements, type Entitlements } from '../super-admin/features';
import { accessForRoute, accessPeriodProblem, deniedMessage, effectiveAccess, gridRole } from './permissions';

/** lastSeenAt is written at most this often per member. */
const LAST_SEEN_GRANULARITY_MS = 60_000;

/** Routes a suspended organization, or a member without mobile access, can still reach. */
const ALWAYS_OPEN = new Set(['auth/me', 'auth/logout', 'auth/logout-all', 'me/entitlements', 'me/entitlements/stream', 'features']);

/** What the guard reads about the member and their organization on every request. */
const MEMBER_SELECT = {
  id: true,
  tenantId: true,
  role: true,
  email: true,
  projectScope: true,
  permissions: true,
  disabledAt: true,
  accessStartsAt: true,
  accessExpiresAt: true,
  superAdmin: true,
  featureOverrides: true,
  mobileAccess: true,
  lastSeenAt: true,
  lastClient: true,
  tenant: { select: { plan: true, suspendedAt: true, featureOverrides: true } },
} as const;

interface MemberRow {
  id: string;
  tenantId: string;
  role: RoleName;
  email: string;
  projectScope: AuthUser['projectScope'];
  permissions: unknown;
  accessStartsAt: Date | null;
  accessExpiresAt: Date | null;
  superAdmin: boolean;
  featureOverrides: unknown;
  mobileAccess: boolean;
  lastSeenAt: Date | null;
  lastClient: string | null;
  tenant: { plan: string; suspendedAt: Date | null; featureOverrides: unknown };
}

export class FeatureDisabledError extends ForbiddenException {
  constructor(feature: string, everybody = false) {
    const message = everybody ? FEATURE_OFF : 'This feature is not included in your subscription. Ask your administrator.';
    super({ message, code: 'FEATURE_DISABLED', feature });
  }
}

export type RequestWithUser = Request & { user?: AuthUser; entitlements?: Entitlements };

/** lastUsedAt is written at most this often per key, so busy integrations do not write on every call. */
const LAST_USED_GRANULARITY_MS = 60_000;

/**
 * Runs before every route (http/routes.ts): every endpoint requires a valid session unless it is public.
 * Accepts the httpOnly session cookie (studio), a Bearer session token, or a Bearer
 * organization API key (zapx_<prefix>_<secret>).
 *
 * The member is read from the database on every request, so a role or project-scope change
 * applies at once instead of when the session token expires.
 */
export class AuthGuard implements Authenticator {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly plans: PlanCatalogService,
    private readonly controls: ControlsService,
  ) {}

  async check(req: RequestWithUser, route: { public?: boolean; roles?: RoleName[]; controller: string; viewers?: boolean }): Promise<void> {
    if (route.public) return;
    assertNoMaintenance();

    const header = req.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    const cookie = (req.cookies as Record<string, string> | undefined)?.[AUTH_COOKIE];
    const token = bearer ?? cookie;
    if (!token) throw new UnauthorizedException('Not signed in');

    if (!bearer && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers[CSRF_HEADER] !== '1') {
      throw new ForbiddenException('Missing CSRF header');
    }

    const client = req.headers[CLIENT_HEADER] === 'mobile' ? 'mobile' : 'web';
    const viaKey = bearer?.startsWith(API_KEY_PREFIX);
    const { user, member, since } = viaKey ? await this.fromApiKey(bearer!) : await this.fromSession(token);
    // The switches for the whole application (ADR 0109).
    await this.controls.assertAccess(member, since);
    req.user = { ...user, client };
    this.gate(req, member, client, route.controller);

    const roles = route.roles;
    // Interviewers are deny-by-default: they reach only endpoints that list them explicitly
    // (the CAPI app API), never the studio's projects, surveys, data or settings.
    if (req.user.role === 'INTERVIEWER' && !roles?.includes('INTERVIEWER')) throw new ForbiddenException('Your role cannot do this');
    // Viewer members too (Kunal 2026-12-30, ADR 0080): they are external people who only watch the live status of
    // the surveys picked for them, so they reach only the survey status dashboard (`viewers`) and the routes every
    // member has for their own account (those list interviewers as well), never surveys, vendors, responses,
    // reports or exports. Read-only API keys of programmers and administrators also act as VIEWER, but are not
    // limited by this: it goes by the member's own role.
    if (member.role === 'VIEWER' && !route.viewers && !(roles?.includes('VIEWER') && roles.includes('INTERVIEWER')))
      throw new ForbiddenException({ message: 'Viewers can only see the survey status dashboard', code: 'VIEWER_STATUS_ONLY' });
    if (roles && !roles.includes(req.user.role)) throw new ForbiddenException('Your role cannot do this');
    this.checkPermission(req);
  }

  /**
   * Per-option permissions (ADR 0072): a programmer or viewer whose grid on Users & permissions takes away the
   * option and action a route needs is refused. Viewer members have no grid (ADR 0080: they only reach the
   * survey status dashboard); a read-only API key (VIEWER) of a programmer keeps its creator's grid, where only
   * Access of the option counts.
   */
  private checkPermission(req: RequestWithUser) {
    const u = req.user;
    if (!u || u.permissions === null || u.permissions === undefined) return;
    const readOnlyKey = u.role === 'VIEWER' && !!u.apiKeyId;
    if (!gridRole(u.role) && !readOnlyKey) return;
    const path = (req.route?.path ?? req.path ?? '').replace(/^\/?api\//, '').replace(/\/$/, '');
    const needed = accessForRoute(req.method, path);
    if (!needed) return;
    if (readOnlyKey) needed.action = 'view';
    if (effectiveAccess('PROGRAMMER', u.permissions)[needed.option][needed.action]) return;
    throw new ForbiddenException({
      message: deniedMessage(needed),
      code: 'PERMISSION_DENIED',
      option: needed.option,
      action: needed.action,
    });
  }

  /**
   * Super admin control (super-admin/features.ts): a suspended organization reaches nothing, the
   * mobile app needs mobile access, the super admin console needs a signed-in super admin, and
   * every other route needs the feature it belongs to for the client that called.
   */
  private gate(req: RequestWithUser, member: MemberRow, client: 'web' | 'mobile', controller: string) {
    const path = (req.route?.path ?? req.path ?? '').replace(/^\/?api\//, '').replace(/\/$/, '');
    const ent = resolveEntitlements({
      surface: client,
      plan: this.plans.get(member.tenant.plan),
      tenant: member.tenant,
      user: member,
      open: featureOpen,
    });
    req.entitlements = ent;
    this.touch(member, client);
    if (path === 'super' || path.startsWith('super/') || controller === 'SuperAdminController') {
      if (!req.user?.superAdmin) throw new ForbiddenException({ message: 'Only the super admin can do this', code: 'SUPER_ADMIN_ONLY' });
      return;
    }
    if (ALWAYS_OPEN.has(path)) return;
    if (ent.suspended)
      throw new ForbiddenException({
        message: 'Your organization is suspended. Contact the SampCode administrator.',
        code: 'ORG_SUSPENDED',
      });
    if (!ent.surfaceAllowed)
      throw new ForbiddenException({ message: 'The mobile app is not enabled for your account.', code: 'MOBILE_DISABLED' });
    const feature = featureForRoute(req.method, path);
    if (feature && !ent.features[feature]) throw new FeatureDisabledError(feature, featureClosed(feature, featureOpen));
  }

  /** Remember when the member was last active (shown to the super admin), at most once a minute. */
  private touch(member: MemberRow, client: 'web' | 'mobile') {
    const stale = !member.lastSeenAt || Date.now() - member.lastSeenAt.getTime() > LAST_SEEN_GRANULARITY_MS;
    if (!stale && member.lastClient === client) return;
    void this.prisma.user.update({ where: { id: member.id }, data: { lastSeenAt: new Date(), lastClient: client } }).catch(() => undefined);
  }

  private async fromSession(token: string): Promise<{ user: AuthUser; member: MemberRow; since: number }> {
    const payload = await verifySession(this.jwt, token);
    if (!payload) throw new UnauthorizedException('Session expired');
    const u = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { ...MEMBER_SELECT, sessionsRevokedAt: true, identityBlockedAt: true },
    });
    if (!u || u.tenantId !== payload.tid) throw new UnauthorizedException('Session expired');
    if (u.disabledAt) throw new UnauthorizedException('Your account is disabled');
    // Suspended everywhere, from the Master Console (ADR 0107).
    if (u.identityBlockedAt) throw new UnauthorizedException(IDENTITY_BLOCKED);
    // A viewer's or interviewer's access period (ADR 0072) ends on its own.
    const period = accessPeriodProblem(u);
    if (period) throw new UnauthorizedException(period);
    // Signed out on the server (Milestone 20): "sign out everywhere", or this one session signed out.
    if (u.sessionsRevokedAt && issuedAtMs(payload) <= u.sessionsRevokedAt.getTime()) throw new UnauthorizedException('Session expired');
    if (payload.jti && (await this.prisma.revokedSession.findUnique({ where: { jti: payload.jti }, select: { jti: true } })))
      throw new UnauthorizedException('Session expired');
    const member = u as MemberRow;
    return {
      member,
      since: issuedAtMs(payload),
      user: {
        id: u.id,
        tenantId: u.tenantId,
        role: u.role,
        email: u.email,
        projectScope: u.projectScope,
        superAdmin: u.superAdmin,
        permissions: u.permissions ?? null,
      },
    };
  }

  private async fromApiKey(token: string): Promise<{ user: AuthUser; member: MemberRow; since: null }> {
    if (!featureOpen('api_keys')) throw new FeatureDisabledError('api_keys', true);
    const parsed = parseApiKey(token);
    const key = parsed
      ? await this.prisma.apiKey.findUnique({
          where: { prefix: parsed.prefix },
          include: { createdBy: { select: MEMBER_SELECT } },
        })
      : null;
    if (!parsed || !key || !secretMatches(parsed.secret, key.secretHash)) throw new UnauthorizedException('Invalid API key');
    if (key.revokedAt) throw new UnauthorizedException('This API key was revoked');
    if (key.expiresAt && key.expiresAt.getTime() <= Date.now()) throw new UnauthorizedException('This API key has expired');
    const { disabledAt, ...creator } = key.createdBy;
    const member = { ...creator, superAdmin: false } as MemberRow;
    // A key never outranks the member who made it, and stops working for interviewers, viewers and disabled members.
    // Viewer members (ADR 0085) only watch the surveys ticked for them, so a key they made before becoming a viewer stops working.
    if (creator.tenantId !== key.tenantId || creator.role === 'INTERVIEWER' || creator.role === 'VIEWER')
      throw new UnauthorizedException('Invalid API key');
    if (disabledAt) throw new UnauthorizedException('The member who created this API key is disabled');
    if (accessPeriodProblem(creator)) throw new UnauthorizedException('The access period of the member who created this API key is over');
    if (!key.lastUsedAt || Date.now() - key.lastUsedAt.getTime() > LAST_USED_GRANULARITY_MS) {
      await this.prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    }
    // An API key never carries super admin rights, and is bound by its organization's features.
    const user: AuthUser = {
      id: creator.id,
      tenantId: creator.tenantId,
      email: creator.email,
      projectScope: creator.projectScope,
      role: lowerRole(key.role, creator.role),
      // A key is bound by its creator's per-option permissions too (ADR 0072).
      permissions: creator.permissions ?? null,
      apiKeyId: key.id,
      superAdmin: false,
    };
    return { user, member, since: null };
  }
}

export interface SessionPayload {
  sub: string;
  tid: string;
  iat?: number;
  /** Issue time in milliseconds (sessions issued since the password-reset fix); iat has whole seconds only. */
  iatMs?: number;
  exp?: number;
  jti?: string;
}

/** When the session was issued, in milliseconds: iatMs when present, else iat (seconds). */
export const issuedAtMs = (p: SessionPayload) => (typeof p.iatMs === 'number' ? p.iatMs : (p.iat ?? 0) * 1000);

/** The payload of a valid, unexpired session token signed with HS256, or null. */
export async function verifySession(jwt: JwtService, token: string): Promise<SessionPayload | null> {
  try {
    const p = await jwt.verifyAsync<SessionPayload>(token, { algorithms: [...SESSION_ALGORITHMS] });
    return typeof p.sub === 'string' && typeof p.tid === 'string' ? p : null;
  } catch {
    return null;
  }
}
