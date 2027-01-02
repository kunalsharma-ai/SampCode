/**
 * Accounts and sign-in of the SampCode Console (ADR 0106). Console administrators are separate from studio members:
 * their own collection, their own cookie (sent to /api/console only) and sessions kept in the database, so one can be
 * ended at once. The first owner is set up by a studio super admin or on the server (cli/set-console-owner.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { compare, hash, hashSync } from 'bcryptjs';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { Prisma, type ConsoleAdmin } from '@zapx/db';
import { CSRF_HEADER, type AuthUser } from '../auth/auth.types';
import { newPasswordSchema, type PasswordResetService } from '../auth/password-reset.service';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { parseBody } from '../common/validation';
import { config } from '../config';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  TooManyRequestsException,
  UnauthorizedException,
} from '../http/errors';
import type { ApiRequest, RequestGuard } from '../http/routes';
import { type SecretBox } from '../platform/secret-box';
import { CONSOLE_PERMISSIONS, CONSOLE_ROLES, permissionsOf, withViews, type ConsoleNeed } from './console-permissions';
import { checkTotp, newTotpSecret, otpauthUrl } from './totp';

export const CONSOLE_COOKIE = 'sampcode_console';
const SETTINGS_ID = 'console';
const SETUP_LINK_HOURS = 24;
/** How long a way in from the Master Console works. */
const LAUNCH_SECONDS = 60;
/** Compared against when the email is unknown, so the answer takes as long as for a real account. */
const DUMMY_HASH = hashSync('sampcode-console-timing-equalizer', 10);

const email = z.email('Enter a valid email address').max(200).toLowerCase();
const name = z.string().trim().min(1).max(120);
const code = z.string().trim().max(10);
const loginSchema = z.object({ email: z.string().trim().toLowerCase().max(200), password: z.string().max(200), code: code.optional() });
const firstOwnerSchema = z.object({ name, email });
const acceptSchema = z.object({ token: z.string().min(20).max(100), password: newPasswordSchema });
const passwordSchema = z.object({ currentPassword: z.string().max(200), newPassword: newPasswordSchema });
const rights = {
  role: z.enum(CONSOLE_ROLES),
  permissions: z.array(z.enum(CONSOLE_PERMISSIONS)).max(CONSOLE_PERMISSIONS.length).default([]),
};
const noEmptyCustom = (v: { role?: string; permissions?: string[] }) => v.role !== 'CUSTOM' || !!v.permissions?.length;
const newAdminSchema = z
  .object({ name, email, ...rights })
  .refine(noEmptyCustom, { message: 'Pick at least one permission', path: ['permissions'] });
const adminPatchSchema = z
  .object({ name, role: rights.role, permissions: z.array(z.enum(CONSOLE_PERMISSIONS)), disabled: z.boolean() })
  .partial()
  .refine(noEmptyCustom, { message: 'Pick at least one permission', path: ['permissions'] });
const securitySchema = z.object({ requireTwoStep: z.boolean(), sessionHours: z.number().int().min(1).max(72) });

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

/** Who changes something about the Console itself: one of its administrators, or a Master Console administrator. */
export type ConsoleActor = Pick<ConsoleAdmin, 'id' | 'name' | 'email' | 'totpEnabledAt'>;

export interface ConsoleRequest extends ApiRequest {
  consoleAdmin?: ConsoleAdmin;
  /** "Master Console: <name>" when opened from there, where two-step sign-in was done. */
  fromMaster?: string | null;
}

const view = (a: ConsoleAdmin) => ({
  id: a.id,
  name: a.name,
  email: a.email,
  role: a.role,
  permissions: permissionsOf(a),
  owner: a.role === 'OWNER',
  twoStep: !!a.totpEnabledAt,
  status: a.disabledAt ? 'disabled' : a.passwordHash ? 'active' : 'invited',
  lastLoginAt: a.lastLoginAt,
  createdAt: a.createdAt,
});

export class ConsoleAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly resets: PasswordResetService,
  ) {}

  // ---- Every request ---------------------------------------------------------------------------

  /** Lets a request through only for a signed-in Console administrator who has `need`, and sets who acts. */
  needs(need: ConsoleNeed): RequestGuard {
    return {
      canActivate: async (req: ConsoleRequest) => {
        const token = (req.cookies as Record<string, string> | undefined)?.[CONSOLE_COOKIE];
        if (!token) throw new UnauthorizedException('Not signed in to the Console');
        if (!['GET', 'HEAD'].includes(req.method) && req.headers[CSRF_HEADER] !== '1') throw new ForbiddenException('Missing CSRF header');
        const session = await this.prisma.consoleSession.findUnique({ where: { id: sha256(token) } });
        const admin =
          session && session.expiresAt > new Date() ? await this.prisma.consoleAdmin.findUnique({ where: { id: session.adminId } }) : null;
        if (!admin || admin.disabledAt) throw new UnauthorizedException('Console session expired');
        if (need !== 'signed-in') {
          if (!admin.totpEnabledAt && !session?.masterName && (await this.security()).requireTwoStep)
            throw new ForbiddenException({ message: 'Set up two-step sign-in first', code: 'TWO_STEP_REQUIRED' });
          if (need === 'owner' ? admin.role !== 'OWNER' : !permissionsOf(admin).includes(need))
            throw new ForbiddenException({ message: 'Your Console role cannot do this', code: 'CONSOLE_PERMISSION' });
        }
        req.consoleAdmin = admin;
        req.fromMaster = session?.masterName ?? null;
        const actor = await this.actor(admin);
        // So that the audit log tells who it was when the Console was opened from the Master Console.
        req.user = req.fromMaster ? { ...actor, consoleAdmin: { name: `${admin.name} (${req.fromMaster})` } } : actor;
        return true;
      },
    };
  }

  /**
   * How a Console administrator appears to the shared services (super admin, integrations, support): with a super
   * admin's reach, recorded under the organization that runs the installation. The guard above has already checked the
   * permission; the studio's own guard never makes such a user, so it opens no studio route.
   */
  private async actor(a: ConsoleActor): Promise<AuthUser> {
    return {
      id: a.id,
      tenantId: await this.operatorId(),
      role: 'ADMIN',
      email: a.email,
      projectScope: 'ALL',
      superAdmin: true,
      consoleAdmin: { name: a.name },
    };
  }

  private async operatorId() {
    return (await this.prisma.tenant.findFirst({ where: { platformOperator: true }, select: { id: true } }))?.id ?? 'platform';
  }

  private async record(a: ConsoleActor, action: string, entityId: string, data: Record<string, unknown> = {}) {
    await this.audit.record(await this.actor(a), `console.${action}`, 'console_admin', entityId, { ...data, bySuperAdmin: a.email });
  }

  // ---- First owner -----------------------------------------------------------------------------

  async status() {
    return { ready: (await this.prisma.consoleAdmin.count()) > 0 };
  }

  /** A studio super admin sets up the Console's first owner. Only while the Console has no administrator. */
  async initialise(user: AuthUser, body: unknown) {
    const input = parseBody(firstOwnerSchema, body);
    if ((await this.status()).ready) throw new ConflictException('The Console already has an owner. Ask them to add you.');
    const owner = await this.prisma.consoleAdmin.create({ data: { ...input, role: 'OWNER', createdById: user.id } });
    await this.audit.record(user, 'console.initialised', 'console_admin', owner.id, { owner: owner.email });
    return { admin: view(owner), ...(await this.setupLink(owner)) };
  }

  /** A one-time link to choose a password. An older link stops working. */
  private async setupLink(a: { id: string; email: string; name: string }) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SETUP_LINK_HOURS * 3600_000);
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { setupTokenHash: sha256(token), setupExpiresAt: expiresAt } });
    return { url: `${config().STUDIO_URL.replace(/\/$/, '')}/console/welcome#${token}`, expiresAt };
  }

  /** Chooses a password from a setup link. Signs out every session; the person then signs in. */
  async accept(body: unknown) {
    const { token, password } = parseBody(acceptSchema, body);
    const invalid = new BadRequestException('This link is invalid or has expired. Ask a Console owner for a new one.');
    const where = { setupTokenHash: sha256(token), setupExpiresAt: { gt: new Date() }, disabledAt: null };
    const admin = await this.prisma.consoleAdmin.findFirst({ where });
    if (!admin) throw invalid;
    const passwordHash = await hash(password, 10);
    const used = await this.prisma.consoleAdmin.updateMany({
      where: { ...where, id: admin.id },
      data: { passwordHash, setupTokenHash: null, setupExpiresAt: null, failedLogins: 0, lockedUntil: null },
    });
    if (used.count !== 1) throw invalid;
    await this.prisma.consoleSession.deleteMany({ where: { adminId: admin.id } });
    await this.record(admin, 'password_set', admin.id);
    return { email: admin.email };
  }

  // ---- Sign-in ---------------------------------------------------------------------------------

  async login(body: unknown, req: Request, res: Response) {
    const input = parseBody(loginSchema, body);
    const a = await this.prisma.consoleAdmin.findUnique({ where: { email: input.email } });
    const ok = await compare(input.password, a?.passwordHash ?? DUMMY_HASH);
    if (a?.lockedUntil && a.lockedUntil > new Date())
      throw new TooManyRequestsException('Too many failed sign-ins for this account. Try again later.');
    if (!a?.passwordHash || !ok) {
      if (a) await this.failed(a);
      throw new UnauthorizedException('Email or password is incorrect');
    }
    if (a.disabledAt) throw new UnauthorizedException('This Console account is disabled. Ask a Console owner.');
    if (a.totpEnabledAt && a.totpSealed) {
      if (!input.code) return { codeNeeded: true };
      if (!(await this.useCode(a, a.totpSealed, input.code))) {
        await this.failed(a);
        throw new UnauthorizedException('The code is not right, or was already used. Wait for the next one.');
      }
    }
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await this.startSession(a, req, res);
    await this.record(a, 'login', a.id, { ip: req.ip ?? null });
    return { codeNeeded: false };
  }

  /** Takes a code only once: the time step moves forward in the same write that accepts it. */
  private async useCode(a: ConsoleAdmin, sealed: string, typed: string) {
    const step = checkTotp(this.box.open(sealed), typed, a.totpLastStep);
    if (step === null) return false;
    const r = await this.prisma.consoleAdmin.updateMany({ where: { id: a.id, totpLastStep: { lt: step } }, data: { totpLastStep: step } });
    return r.count === 1;
  }

  private async failed(a: ConsoleAdmin) {
    const c = config();
    const { failedLogins } = await this.prisma.consoleAdmin.update({
      where: { id: a.id },
      data: { failedLogins: { increment: 1 } },
      select: { failedLogins: true },
    });
    if (failedLogins < c.LOGIN_MAX_FAILURES) return;
    await this.prisma.consoleAdmin.update({
      where: { id: a.id },
      data: { failedLogins: 0, lockedUntil: new Date(Date.now() + c.LOGIN_LOCK_MINUTES * 60_000) },
    });
    await this.record(a, 'locked', a.id, { minutes: c.LOGIN_LOCK_MINUTES });
  }

  private cookie(): CookieOptions {
    return { httpOnly: true, sameSite: 'strict', secure: config().COOKIE_SECURE, path: '/api/console' };
  }

  private async startSession(a: ConsoleAdmin, req: Request, res: Response, masterName: string | null = null) {
    const token = randomBytes(32).toString('base64url');
    const maxAge = (await this.security()).sessionHours * 3600_000;
    await this.prisma.consoleSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.consoleSession.create({
      data: { id: sha256(token), adminId: a.id, ip: req.ip ?? null, masterName, expiresAt: new Date(Date.now() + maxAge) },
    });
    res.cookie(CONSOLE_COOKIE, token, { ...this.cookie(), maxAge });
  }

  async logout(req: Request, res: Response) {
    const token = (req.cookies as Record<string, string>)[CONSOLE_COOKIE];
    if (token) await this.prisma.consoleSession.deleteMany({ where: { id: sha256(token) } });
    res.clearCookie(CONSOLE_COOKIE, this.cookie());
  }

  // ---- Opened from the Master Console ----------------------------------------------------------

  /**
   * A one-time address that opens the Console signed in as `adminId`, for the Master administrator a Master Owner linked
   * to that account. It gives the account's own rights and nothing more, and never makes an account.
   */
  async launch(by: AuthUser, adminId: string) {
    const a = await this.prisma.consoleAdmin.findUnique({ where: { id: adminId } });
    if (!a) return { outcome: 'refused' as const, message: 'This Console account no longer exists.' };
    if (a.disabledAt) return { outcome: 'refused' as const, message: 'This Console account is disabled.' };
    const secret = randomBytes(32).toString('base64url');
    await this.prisma.consoleLaunch.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.consoleLaunch.create({
      data: { id: sha256(secret), adminId, masterName: by.email, expiresAt: new Date(Date.now() + LAUNCH_SECONDS * 1000) },
    });
    await this.audit.record(by, 'console.launch_requested', 'console_admin', a.id, { account: a.email, bySuperAdmin: by.email });
    return { outcome: 'ready' as const, url: `${config().STUDIO_URL.replace(/\/$/, '')}/console/open#${secret}` };
  }

  /** Trades the one-time code for that account's normal session. Every bad code gets the same answer. */
  async open(body: unknown, req: Request, res: Response) {
    const id = sha256(parseBody(z.object({ code: z.string().max(100) }), body).code);
    const launch = await this.prisma.consoleLaunch.findUnique({ where: { id } });
    const used = launch && (await this.prisma.consoleLaunch.deleteMany({ where: { id, expiresAt: { gt: new Date() } } })).count === 1;
    const a = used ? await this.prisma.consoleAdmin.findUnique({ where: { id: launch.adminId } }) : null;
    if (!launch || !a || a.disabledAt)
      throw new BadRequestException('This way in has run out. Open the Console from the Master Console again.');
    await this.startSession(a, req, res, launch.masterName);
    await this.audit.record(
      { ...(await this.actor(a)), consoleAdmin: { name: launch.masterName } },
      'console.opened_from_master',
      'console_admin',
      a.id,
      { account: a.email, bySuperAdmin: launch.masterName, ip: req.ip ?? null },
    );
  }

  // ---- My account ------------------------------------------------------------------------------

  async me(a: ConsoleAdmin, fromMaster?: string | null) {
    return {
      ...view(a),
      fromMaster: !!fromMaster,
      twoStepRequired: !fromMaster && !a.totpEnabledAt && (await this.security()).requireTwoStep,
    };
  }

  private async confirm(a: ConsoleAdmin, password: unknown) {
    if (typeof password !== 'string' || !a.passwordHash || !(await compare(password, a.passwordHash)))
      throw new BadRequestException({ message: 'Your current password is incorrect', code: 'PASSWORD_CONFIRM_WRONG' });
  }

  async changePassword(a: ConsoleAdmin, body: unknown, req: Request, res: Response) {
    const input = parseBody(passwordSchema, body);
    await this.confirm(a, input.currentPassword);
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { passwordHash: await hash(input.newPassword, 10) } });
    await this.prisma.consoleSession.deleteMany({ where: { adminId: a.id } });
    await this.startSession(a, req, res, (req as ConsoleRequest).fromMaster);
    await this.record(a, 'password_changed', a.id);
  }

  /** The secret for the authenticator app; it counts only after `confirmTwoStep`. */
  async startTwoStep(a: ConsoleAdmin, body: unknown) {
    await this.confirm(a, (body as { currentPassword?: unknown }).currentPassword);
    if (a.totpEnabledAt) throw new ConflictException('Two-step sign-in is already on');
    const secret = newTotpSecret();
    await this.prisma.consoleAdmin.update({ where: { id: a.id }, data: { totpPendingSealed: this.box.seal(secret) } });
    return { secret, url: otpauthUrl(secret, a.email) };
  }

  async confirmTwoStep(a: ConsoleAdmin, body: unknown) {
    const input = parseBody(z.object({ code }), body);
    if (!a.totpPendingSealed) throw new BadRequestException('Start the set-up again');
    if (!(await this.useCode(a, a.totpPendingSealed, input.code)))
      throw new BadRequestException('The code is not right. Check the time on your phone and try the next code.');
    await this.prisma.consoleAdmin.update({
      where: { id: a.id },
      data: { totpSealed: a.totpPendingSealed, totpPendingSealed: null, totpEnabledAt: new Date() },
    });
    await this.record(a, 'two_step_on', a.id);
  }

  async stopTwoStep(a: ConsoleAdmin, body: unknown) {
    await this.confirm(a, (body as { currentPassword?: unknown }).currentPassword);
    if ((await this.security()).requireTwoStep) throw new ForbiddenException('The Console requires two-step sign-in');
    await this.clearTwoStep(a.id);
    await this.record(a, 'two_step_off', a.id);
  }

  private clearTwoStep(id: string) {
    return this.prisma.consoleAdmin.update({ where: { id }, data: { totpSealed: null, totpPendingSealed: null, totpEnabledAt: null } });
  }

  // ---- Console administrators (owners only) ----------------------------------------------------

  async admins() {
    return (await this.prisma.consoleAdmin.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(view);
  }

  private async admin(id: string) {
    const a = await this.prisma.consoleAdmin.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Console administrator not found');
    return a;
  }

  /**
   * The studio's super admins (ADR 0036) and whether each has a Console account, found by email. Their studio sign-in
   * stays as it is; an owner gives Console access with one click, which adds an account for the same email.
   */
  async superAdmins() {
    const [supers, admins] = await Promise.all([
      this.prisma.user.findMany({
        where: { superAdmin: true },
        orderBy: { createdAt: 'asc' },
        select: { id: true, name: true, email: true, disabledAt: true, lastSeenAt: true },
      }),
      this.prisma.consoleAdmin.findMany({ select: { email: true } }),
    ]);
    const known = new Set(admins.map((a) => a.email));
    return supers.map(({ disabledAt, ...u }) => ({ ...u, disabled: !!disabledAt, inConsole: known.has(u.email) }));
  }

  async addAdmin(by: ConsoleActor, body: unknown) {
    const input = parseBody(newAdminSchema, body);
    let a: ConsoleAdmin;
    try {
      a = await this.prisma.consoleAdmin.create({
        data: { ...input, permissions: input.role === 'CUSTOM' ? withViews(input.permissions) : [], createdById: by.id },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException('A Console administrator with this email already exists');
      throw e;
    }
    await this.record(by, 'admin_added', a.id, { email: a.email, role: a.role, permissions: a.permissions });
    return { admin: view(a), ...(await this.invite(a)) };
  }

  private async invite(a: ConsoleAdmin) {
    const link = await this.setupLink(a);
    return { ...link, emailed: await this.resets.emailConsoleLink(a, link.url, link.expiresAt) };
  }

  async updateAdmin(by: ConsoleActor, id: string, body: unknown) {
    const patch = parseBody(adminPatchSchema, body);
    const a = await this.admin(id);
    if (id === by.id && (patch.disabled || (patch.role && patch.role !== a.role)))
      throw new BadRequestException('You cannot change your own role or disable yourself. Ask another owner.');
    const role = patch.role ?? a.role;
    // Only the Master Console can get here for the last owner: no Console administrator can change their own role.
    if (a.role === 'OWNER' && !a.disabledAt && (patch.disabled || role !== 'OWNER')) {
      const others = await this.prisma.consoleAdmin.count({ where: { role: 'OWNER', disabledAt: null, id: { not: id } } });
      if (!others) throw new BadRequestException('This is the only Console owner. Make someone else an owner first.');
    }
    const updated = await this.prisma.consoleAdmin.update({
      where: { id },
      data: {
        ...(patch.name ? { name: patch.name } : {}),
        role,
        permissions: role === 'CUSTOM' ? withViews(patch.permissions ?? a.permissions) : [],
        ...(patch.disabled === undefined ? {} : { disabledAt: patch.disabled ? (a.disabledAt ?? new Date()) : null }),
        // A disabled account's setup link must not work later either.
        ...(patch.disabled ? { setupTokenHash: null, setupExpiresAt: null } : {}),
      },
    });
    if (patch.disabled) await this.prisma.consoleSession.deleteMany({ where: { adminId: id } });
    const [from, to] = [view(a), view(updated)];
    await this.record(by, 'admin_updated', id, {
      email: a.email,
      from: { role: from.role, permissions: from.permissions, status: from.status },
      to: { role: to.role, permissions: to.permissions, status: to.status },
    });
    return to;
  }

  /** A new link to choose a password, for an invitation that ran out or a forgotten password. */
  async newLink(by: ConsoleActor, id: string) {
    const a = await this.admin(id);
    if (a.disabledAt) throw new BadRequestException('Enable this administrator first');
    const link = await this.invite(a);
    await this.record(by, 'setup_link', id, { email: a.email, emailed: link.emailed });
    return link;
  }

  /** For someone who lost their phone. Their sessions end too. */
  async resetTwoStep(by: ConsoleActor, id: string) {
    const a = await this.admin(id);
    await this.clearTwoStep(id);
    await this.prisma.consoleSession.deleteMany({ where: { adminId: id } });
    await this.record(by, 'two_step_reset', id, { email: a.email });
  }

  // ---- Security settings (owners only) ---------------------------------------------------------

  async security() {
    const s = await this.prisma.consoleSettings.findUnique({ where: { id: SETTINGS_ID } });
    return { requireTwoStep: s?.requireTwoStep ?? false, sessionHours: s?.sessionHours ?? 12 };
  }

  async saveSecurity(by: ConsoleActor, body: unknown) {
    const next = parseBody(securitySchema, body);
    if (next.requireTwoStep && !by.totpEnabledAt) throw new BadRequestException('Turn on two-step sign-in for yourself first');
    const before = await this.security();
    await this.prisma.consoleSettings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...next }, update: next });
    await this.record(by, 'security_changed', SETTINGS_ID, { from: before, to: next });
    return next;
  }
}
