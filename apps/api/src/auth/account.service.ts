import { compare, hashSync } from 'bcryptjs';
import type { User } from '@zapx/db';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { config } from '../config';
import { ForbiddenException, HttpException, HttpStatus, UnauthorizedException } from '../http/errors';
import { type IntegrationSettingsService } from '../platform/integration-settings.service';
import { accessPeriodProblem } from './permissions';
import { type SsoService } from './sso.service';

/** Used when the email is unknown so that response timing does not reveal which accounts exist. */
const DUMMY_HASH = hashSync('zapx-timing-equalizer', 10);

export const IDENTITY_BLOCKED = 'Your Sampledge account is suspended. Contact Sampledge.';

/** The one place that checks a password and decides whether a member may sign in. */
export class AccountService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sso: SsoService,
    private readonly integrations: IntegrationSettingsService,
  ) {}

  /** The member with this email and password, if they may sign in now. */
  async checkPassword(email: string, password: string): Promise<User> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    // Compare against a dummy hash when the user does not exist to keep timing uniform.
    const ok = await compare(password, user?.passwordHash ?? DUMMY_HASH);
    // Account lockout (Milestone 20): after LOGIN_MAX_FAILURES wrong passwords in a row the account
    // refuses every password, right or wrong, until the lock ends. This stops password guessing that
    // is spread over many addresses, which the per-address rate limit alone cannot.
    if (user?.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      throw new HttpException(
        { message: 'Too many failed sign-ins for this account. Try again later or ask your administrator.', code: 'ACCOUNT_LOCKED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (!user || !ok) {
      if (user) await this.recordFailure(user);
      throw new UnauthorizedException('Email or password is incorrect');
    }
    if (user.failedLogins > 0 || user.lockedUntil) {
      await this.prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
    await this.assertMaySignIn(user);
    return user;
  }

  /** Everything that keeps a member out although they proved who they are. */
  async assertMaySignIn(user: User) {
    if (user.disabledAt) throw new UnauthorizedException('Your account is disabled. Ask your administrator.');
    if (user.identityBlockedAt) throw new UnauthorizedException(IDENTITY_BLOCKED);
    // A viewer's or interviewer's access period (ADR 0072) ends on its own.
    const period = accessPeriodProblem(user);
    if (period) throw new UnauthorizedException(period);
    if (!user.superAdmin) {
      const t = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { suspendedAt: true } });
      if (t?.suspendedAt)
        throw new ForbiddenException({
          message: 'Your organization is suspended. Contact the SampCode administrator.',
          code: 'ORG_SUSPENDED',
        });
    }
    if (await this.sso.passwordBlocked(user.tenantId, user.role)) {
      throw new ForbiddenException({
        message: 'Your organization signs in with single sign-on. Use "Sign in with SSO".',
        code: 'SSO_REQUIRED',
      });
    }
  }

  /** People who run this installation: super admins, and administrators of the organization that operates it. */
  async isOperator(user: User) {
    return user.superAdmin || (user.role === 'ADMIN' && (await this.integrations.isOperator(user.tenantId)));
  }

  private async recordFailure(user: User) {
    const c = config();
    const u = await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: { increment: 1 } },
      select: { failedLogins: true },
    });
    if (u.failedLogins < c.LOGIN_MAX_FAILURES) return;
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: new Date(Date.now() + c.LOGIN_LOCK_MINUTES * 60_000) },
    });
    await this.audit.record(user, 'auth.locked', 'user', user.id, { minutes: c.LOGIN_LOCK_MINUTES });
  }
}
