import { compare } from 'bcryptjs';
import { z } from 'zod';
import { BadRequestException, ForbiddenException } from '../http/errors';
import type { PrismaService } from '../common/prisma.service';
import type { AuthUser } from './auth.types';

/**
 * ADR 0076: changing a member's role (or super admin access) is confirmed with the signed-in person's own
 * current password. Sent as `currentPassword` next to the change; never stored, logged or audited.
 */
export const currentPasswordField = z.string().min(1).max(200).optional();

/**
 * Throws unless `password` is the caller's current password. API keys can't confirm (no person behind them),
 * so a role change always needs a signed-in session. A wrong password is 400, not 401, so the studio doesn't
 * read it as an expired session.
 */
export async function assertCurrentPassword(prisma: PrismaService, actor: AuthUser, password: string | undefined, what: string) {
  if (actor.apiKeyId)
    throw new ForbiddenException({ message: `${what} needs a signed-in session, not an API key`, code: 'PASSWORD_CONFIRM_SESSION_ONLY' });
  if (!password)
    throw new BadRequestException({
      message: `Enter your current password to confirm: ${what.toLowerCase()}`,
      code: 'PASSWORD_CONFIRM_REQUIRED',
    });
  const who = { where: { id: actor.id }, select: { passwordHash: true } };
  const me = actor.consoleAdmin ? await prisma.consoleAdmin.findUnique(who) : await prisma.user.findUnique(who);
  if (!me?.passwordHash || !(await compare(password, me.passwordHash)))
    throw new BadRequestException({ message: 'Your current password is incorrect', code: 'PASSWORD_CONFIRM_WRONG' });
}
