import { createHash, randomBytes } from 'node:crypto';
import { hash } from 'bcryptjs';
import { Prisma, type User } from '@zapx/db';
import type { z } from 'zod';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { BadRequestException, ForbiddenException } from '../http/errors';
import type { identityAccountsSchema, identityFindSchema, IdentityAccount, identityStateSchema } from '../master/contract';
import { type PlatformOidcService } from '../platform/platform-oidc.service';
import { type SecretBox } from '../platform/secret-box';
import { type AccountService, IDENTITY_BLOCKED } from './account.service';
import type { AuthUser } from './auth.types';
import { assertCurrentPassword } from './confirm-password';
import { accessPeriodProblem } from './permissions';
import { SESSION_HOURS } from './session';
import { SsoError } from './sso-error';
import { type SsoService } from './sso.service';

/** A person on the identity server: never their email, which can change. */
export interface PersonKey {
  issuer: string;
  subject: string;
}
/** What the identity server said about one sign-in. */
export interface IdentitySession extends PersonKey {
  sid: string | null;
  idTokenSealed: string;
}

const TX = { maxWait: 10_000, timeout: 20_000 };
const digest = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex');
const collided = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code);
/** For an account whose owner chooses no password: nobody knows it. */
export const madeUpPassword = () => hash(randomBytes(32).toString('base64url'), 10);

/**
 * Which Sampledge account belongs to which SampCode member (ADR 0107), who is suspended everywhere, and which sessions
 * came from there. Signing in itself is in oidc-sign-in.service.ts.
 */
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly oidc: PlatformOidcService,
    private readonly accounts: AccountService,
    private readonly sso: SsoService,
    private readonly secrets: SecretBox,
  ) {}

  // ---- Links ----------------------------------------------------------------------------------

  async linked({ issuer, subject }: PersonKey): Promise<User | null> {
    const identity = await this.prisma.oidcIdentity.findUnique({ where: { issuer_subject: { issuer, subject } } });
    return identity && this.prisma.user.findUnique({ where: { id: identity.userId } });
  }

  async isBlocked(key: PersonKey) {
    return !!(await this.prisma.oidcPerson.findUnique({ where: { id: digest(key.issuer, key.subject) } }))?.blocked;
  }

  /** Links the two, for good. `also` runs in the same transaction, before the link. */
  async link(key: PersonKey, userId: string, also?: (tx: Prisma.TransactionClient) => Promise<{ madeUpHash: string }>) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => this.linkIn(tx, key, userId, (await also?.(tx))?.madeUpHash ?? null), TX);
      } catch (e) {
        if (attempt >= 4 || !collided(e)) throw e;
      }
    }
  }

  /** The same inside a transaction of the caller, who tries again when it collides with another one. */
  async linkIn(tx: Prisma.TransactionClient, { issuer, subject }: PersonKey, userId: string, madeUpHash: string | null) {
    const id = digest(issuer, subject);
    const linkedAt = new Date();
    const person = await tx.oidcPerson.upsert({ where: { id }, create: { id, linkedAt }, update: { linkedAt } });
    if (person.blocked) throw new SsoError(IDENTITY_BLOCKED);
    const theirs = await tx.oidcIdentity.findUnique({ where: { issuer_subject: { issuer, subject } } });
    if (theirs?.userId === userId) return;
    if (theirs) {
      if (await tx.user.findUnique({ where: { id: theirs.userId }, select: { id: true } }))
        throw new SsoError('This Sampledge account is already linked to another SampCode account.');
      await tx.oidcIdentity.delete({ where: { id: theirs.id } });
    }
    const mine = await tx.oidcIdentity.findUnique({ where: { userId } });
    if (mine?.issuer === issuer) throw new SsoError('This SampCode account is already linked to another Sampledge account.');
    // A link to a server that is no longer used.
    if (mine) await tx.oidcIdentity.delete({ where: { id: mine.id } });
    await tx.oidcIdentity.create({ data: { issuer, subject, userId, madeUpHash } });
  }

  /** For "My account". */
  async mine(user: AuthUser) {
    const [live, member] = await Promise.all([this.oidc.live(), this.prisma.user.findUniqueOrThrow({ where: { id: user.id } })]);
    const identity = await this.prisma.oidcIdentity.findUnique({ where: { userId: user.id } });
    const linked = !!live && identity?.issuer === live.issuer;
    return {
      offered: !!live && !user.apiKeyId && !(await this.ownProviderOrOperator(member)),
      linked,
      since: linked ? identity.createdAt : null,
      ownPassword: identity?.madeUpHash !== member.passwordHash,
    };
  }

  async unlink(user: AuthUser, password: string | undefined) {
    const identity = await this.prisma.oidcIdentity.findUnique({ where: { userId: user.id } });
    if (!identity) return;
    const member = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (identity.madeUpHash === member.passwordHash)
      throw new BadRequestException(
        'Choose a SampCode password first, or you could not sign in any more. Sign out and use "Forgot your password?" on the sign-in page.',
      );
    await assertCurrentPassword(this.prisma, user, password, 'Unlinking your Sampledge account');
    await this.prisma.oidcIdentity.deleteMany({ where: { id: identity.id } });
    await this.audit.record(user, 'auth.oidc_unlinked', 'user', user.id, { issuer: identity.issuer });
  }

  // ---- Who may use it -------------------------------------------------------------------------

  /** What guards every sign-in, and never an account that runs this installation. */
  async assertMember(user: User) {
    if (await this.accounts.isOperator(user)) throw new NoAccessError();
    await this.accounts.assertMaySignIn(user);
  }

  private async ownProviderOrOperator(user: User) {
    return (await this.accounts.isOperator(user)) || (await this.sso.passwordBlocked(user.tenantId, user.role));
  }

  // ---- For the Master Console -----------------------------------------------------------------

  private async assertIssuer(issuer: string) {
    if ((await this.oidc.issuer()) !== issuer) throw new BadRequestException('SampCode is not connected to this identity server');
  }

  /** The accounts this person can open or could link. Changes nothing. */
  async find({ issuer, sub, email }: z.infer<typeof identityFindSchema>): Promise<z.infer<typeof identityAccountsSchema>> {
    await this.assertIssuer(issuer);
    let user = await this.linked({ issuer, subject: sub });
    const linked = !!user;
    if (!user && email) {
      user = await this.prisma.user.findUnique({ where: { email } });
      const other = user && (await this.prisma.oidcIdentity.findUnique({ where: { userId: user.id } }));
      if (!user || other?.issuer === issuer || (await this.sso.passwordBlocked(user.tenantId, user.role))) return { accounts: [] };
    }
    if (!user || (await this.accounts.isOperator(user))) return { accounts: [] };
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { id: true, name: true, suspendedAt: true },
    });
    const out = user.disabledAt || user.identityBlockedAt || tenant?.suspendedAt || accessPeriodProblem(user);
    const account: IdentityAccount = {
      id: user.id,
      client: tenant && { id: tenant.id, name: tenant.name.slice(0, 300) },
      status: out ? 'suspended' : 'active',
      linked,
    };
    return { accounts: [account] };
  }

  /** Suspends a person everywhere, or lifts only that. Remembered also when nothing is linked yet. */
  async setState(actor: AuthUser, { issuer, sub, active, at }: z.infer<typeof identityStateSchema>) {
    await this.assertIssuer(issuer);
    const id = digest(issuer, sub);
    const when = new Date(at);
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const before = await tx.oidcPerson.findUnique({ where: { id } });
          const identity = await tx.oidcIdentity.findUnique({ where: { issuer_subject: { issuer, subject: sub } } });
          const found = identity && (await tx.user.findUnique({ where: { id: identity.userId } }));
          const user = found && !(await this.accounts.isOperator(found)) ? found : null;
          const answer = { ok: true as const, accounts: user ? 1 : 0 };
          if (before?.at && before.at > when) return answer;
          const data = { blocked: !active, at: when };
          await tx.oidcPerson.upsert({ where: { id }, create: { id, ...data }, update: data });
          if (user && !!user.identityBlockedAt === active) {
            const now = new Date();
            await tx.user.update({
              where: { id: user.id },
              data: active ? { identityBlockedAt: null } : { identityBlockedAt: now, sessionsRevokedAt: now },
            });
            const action = active ? 'auth.identity_reactivated' : 'auth.identity_suspended';
            await this.audit.record({ ...actor, tenantId: user.tenantId }, action, 'user', user.id, { by: actor.email }, tx);
          }
          return answer;
        }, TX);
      } catch (e) {
        if (attempt >= 4 || !collided(e)) throw e;
      }
    }
  }

  // ---- Sessions -------------------------------------------------------------------------------

  async noteSession(jti: string, userId: string, { issuer, subject, sid, idTokenSealed }: IdentitySession) {
    const expiresAt = new Date(Date.now() + SESSION_HOURS * 3600_000);
    await this.prisma.oidcSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.oidcSession.create({ data: { id: jti, userId, issuer, subject, sid, idTokenSealed, expiresAt } });
  }

  /** The ID token of a session that is being signed out, when it came from a Sampledge account. */
  async takeSession(jti: string) {
    const s = await this.prisma.oidcSession.findUnique({ where: { id: jti } });
    if (!s) return null;
    await this.prisma.oidcSession.deleteMany({ where: { id: jti } });
    return { issuer: s.issuer, idToken: this.secrets.open(s.idTokenSealed) };
  }

  /** The identity server ended one session (sid), or all of a person. `message` makes sure it is used once. */
  async endSessions(issuer: string, who: { sid?: string; subject?: string }, message: string) {
    await this.prisma.oidcLogoutToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    try {
      await this.prisma.oidcLogoutToken.create({
        data: { id: digest(issuer, message), expiresAt: new Date(Date.now() + 10 * 60_000) },
      });
    } catch (e) {
      if (collided(e)) throw new ForbiddenException('This message was used before');
      throw e;
    }
    const where = { issuer, ...(who.sid ? { sid: who.sid } : {}), ...(who.subject ? { subject: who.subject } : {}) };
    await this.prisma.oidcFlow.deleteMany({ where });
    const sessions = await this.prisma.oidcSession.findMany({ where });
    for (const { id: jti, userId, expiresAt } of sessions)
      await this.prisma.revokedSession.upsert({ where: { jti }, create: { jti, userId, expiresAt }, update: {} });
    await this.prisma.oidcSession.deleteMany({ where: { id: { in: sessions.map((s) => s.id) } } });
  }
}

/** Nobody here by that name: the page "You have no access to SampCode yet". */
export class NoAccessError extends SsoError {
  constructor() {
    super('There is no SampCode account for this Sampledge account yet.');
  }
}
