import type { Prisma } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';
import { type PasswordResetService } from '../auth/password-reset.service';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { config } from '../config';
import { emailProvider, plainMailError } from '../distribution/mailer';
import { ConflictException, NotFoundException } from '../http/errors';
import type { OnModuleDestroy, OnModuleInit } from '../http/lifecycle';
import { Logger } from '../http/logger';
import { oidcUrl } from './platform-oidc.service';
import { mayRun } from './controls';

const SWEEP_MS = 60_000;
/** Longer than one send may take; after it, another process may try again. */
const LEASE_MS = 2 * 60_000;
const SEND_TIMEOUT_MS = 15_000;
/** Minutes to wait after each failed try; then the invitation is marked failed. */
const RETRY_MINUTES = [1, 5, 15, 60, 240];
const SWITCHED_OFF = 'The invitation is switched off';
const NOT_SET_UP = 'Email is not set up';

interface Link {
  url: string;
  expiresAt: Date;
}

/**
 * The invitation to a new client organization (ADR 0106): one email to its first administrator, queued in the same
 * transaction as the organization. Mail trouble is retried here and never stops an account from being created.
 * Organizations that existed before this feature have no row, so switching it on never mails them.
 */
export class ClientInvitationService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('ClientInvitation');
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly resets: PasswordResetService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.sweep().catch((e) => this.log.warn((e as Error).message)), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async enabled() {
    const s = await this.prisma.consoleSettings.findUnique({ where: { id: 'console' }, select: { clientInvitation: true } });
    return s?.clientInvitation ?? true;
  }

  /** Call inside the transaction that creates the organization; then `deliver` once it is committed. */
  async queue(tx: Prisma.TransactionClient, admin: { id: string; tenantId: string; email: string }, needsPassword: boolean) {
    const why = !emailProvider() ? NOT_SET_UP : (await this.enabled()) ? null : SWITCHED_OFF;
    await tx.clientInvitation.create({
      data: {
        id: admin.tenantId,
        userId: admin.id,
        email: admin.email,
        needsPassword,
        status: why ? 'SKIPPED' : 'QUEUED',
        detail: why,
      },
    });
  }

  /** Sends one queued invitation now, with `link` when a setup link was just made. Returns whether it was sent; never throws. */
  async deliver(tenantId: string, link?: Link): Promise<boolean> {
    try {
      return await this.attempt(tenantId, link);
    } catch (e) {
      this.log.warn(`Could not handle a client invitation: ${(e as Error).message}`);
      return false;
    }
  }

  async sweep() {
    if (!mayRun()) return;
    const due = await this.prisma.clientInvitation.findMany({
      where: { status: 'QUEUED', nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: 50,
      select: { id: true },
    });
    for (const d of due) await this.deliver(d.id);
  }

  private async attempt(id: string, link?: Link): Promise<boolean> {
    const now = new Date();
    // Claimed in one step, so two processes cannot send the same invitation.
    const claimed = await this.prisma.clientInvitation.updateMany({
      where: { id, status: 'QUEUED', nextAttemptAt: { lte: now } },
      data: { attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
    });
    if (claimed.count !== 1) return false;
    const inv = await this.prisma.clientInvitation.findUniqueOrThrow({ where: { id } });
    const [tenant, user, on] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id }, select: { name: true } }),
      this.prisma.user.findUnique({ where: { id: inv.userId } }),
      this.enabled(),
    ]);
    const end = (status: string, detail: string | null) =>
      this.prisma.clientInvitation.update({ where: { id }, data: { status, detail, ...(user ? { email: user.email } : {}) } });
    const provider = emailProvider();
    const skip =
      !tenant || !user || user.disabledAt
        ? 'The account was removed or disabled'
        : !provider
          ? NOT_SET_UP
          : on || inv.manual
            ? null
            : SWITCHED_OFF;
    if (skip || !tenant || !user || !provider) {
      await end('SKIPPED', skip);
      return false;
    }
    try {
      const withAccount = await this.usesSampledgeAccount(user);
      const use = inv.needsPassword && !withAccount ? (link ?? (await this.resets.create(user, null, true))) : null;
      const login = `${config().STUDIO_URL.replace(/\/$/, '')}/login`;
      const text = [
        `Hello ${user.name},`,
        '',
        `An account for ${tenant.name} is ready in SampCode.`,
        '',
        ...(withAccount
          ? [
              `Open SampCode here: ${oidcUrl('start')}?login_hint=${encodeURIComponent(user.email)}`,
              '',
              'You sign in with your Sampledge account, so there is no other password to choose.',
            ]
          : use
            ? [
                `Choose your password here: ${use.url}`,
                '',
                `The link works once and expires on ${use.expiresAt.toUTCString()}.`,
                '',
                `After that, sign in at ${login} with ${user.email}.`,
              ]
            : [`Sign in at ${login} with ${user.email}.`, '', 'If you do not know your password, choose "Forgot password" on that page.']),
      ].join('\n');
      await provider.send(
        { to: { email: user.email, name: user.name }, subject: `Your SampCode account for ${tenant.name.replace(/\s+/g, ' ')}`, text },
        AbortSignal.timeout(SEND_TIMEOUT_MS),
      );
    } catch (e) {
      const detail = plainMailError(e);
      const wait = RETRY_MINUTES[inv.attempts - 1];
      this.log.warn(`A client invitation was not sent (try ${inv.attempts}): ${detail}`);
      if (wait === undefined) await end('FAILED', detail);
      else
        await this.prisma.clientInvitation.update({ where: { id }, data: { detail, nextAttemptAt: new Date(Date.now() + wait * 60_000) } });
      return false;
    }
    await end('SENT', null);
    return true;
  }

  /** Came with a Sampledge account and never chose a password here (ADR 0107). */
  private async usesSampledgeAccount(user: { id: string; passwordHash: string }) {
    const [identity, oidc] = await Promise.all([
      this.prisma.oidcIdentity.findUnique({ where: { userId: user.id } }),
      this.prisma.platformOidc.findUnique({ where: { id: 'platform' } }),
    ]);
    return !!oidc?.enabled && identity?.issuer === oidc.issuer && identity.madeUpHash === user.passwordHash;
  }

  /** An administrator sends the invitation again (or for the first time, to an older client). */
  async resend(actor: AuthUser, tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException('Organization not found');
    const before = await this.prisma.clientInvitation.findUnique({ where: { id: tenantId } });
    const user =
      (before && (await this.prisma.user.findFirst({ where: { id: before.userId, tenantId, disabledAt: null } }))) ||
      (await this.prisma.user.findFirst({ where: { tenantId, role: 'ADMIN', disabledAt: null }, orderBy: { createdAt: 'asc' } }));
    if (!user) throw new ConflictException('This client has no administrator to invite');
    if (user.lastSeenAt) throw new ConflictException(`${user.name} has already signed in, so there is nothing to invite them to`);
    if (!emailProvider()) throw new ConflictException(`${NOT_SET_UP}. Add the mail server first`);
    const data = {
      userId: user.id,
      email: user.email,
      needsPassword: before?.needsPassword ?? true,
      manual: true,
      status: 'QUEUED',
      detail: null,
      attempts: 0,
      nextAttemptAt: new Date(),
    };
    await this.prisma.clientInvitation.upsert({ where: { id: tenantId }, create: { id: tenantId, ...data }, update: data });
    await this.audit.record({ ...actor, tenantId }, 'super.client_invited', 'tenant', tenantId, {
      email: user.email,
      bySuperAdmin: actor.email,
    });
    const sent = await this.deliver(tenantId);
    const after = await this.prisma.clientInvitation.findUniqueOrThrow({ where: { id: tenantId } });
    return { sent, to: user.email, detail: after.detail };
  }

  async recent() {
    const rows = await this.prisma.clientInvitation.findMany({ orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 20 });
    return rows.map((r) => ({
      at: r.updatedAt.toISOString(),
      label: 'Invitation to a new client',
      to: r.email.slice(0, 254),
      status: r.status.toLowerCase() as 'queued' | 'sent' | 'failed' | 'skipped',
      detail: r.detail,
    }));
  }
}
