/**
 * Operator command: make someone an owner of the SampCode Console (/console), or let an owner back in who lost their
 * password or phone. Prints a one-time link to choose a password; two-step sign-in is switched off for the account
 * until they set it up again. Recorded in the audit log.
 *
 *   node apps/api/dist/cli/set-console-owner.js <email> "<name>"
 */
import '../database-url';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaClient } from '@zapx/db';

async function main() {
  const [address, name] = process.argv.slice(2);
  const email = address?.trim().toLowerCase();
  if (!email?.includes('@')) {
    console.error('Usage: set-console-owner <email> "<name>"');
    process.exit(2);
  }
  const prisma = new PrismaClient();
  try {
    const token = randomBytes(32).toString('base64url');
    const data = {
      role: 'OWNER',
      disabledAt: null,
      failedLogins: 0,
      lockedUntil: null,
      totpSealed: null,
      totpPendingSealed: null,
      totpEnabledAt: null,
      setupTokenHash: createHash('sha256').update(token).digest('hex'),
      setupExpiresAt: new Date(Date.now() + 24 * 3600_000),
    };
    const a = await prisma.consoleAdmin.upsert({ where: { email }, create: { email, name: name?.trim() || email, ...data }, update: data });
    await prisma.consoleSession.deleteMany({ where: { adminId: a.id } });
    const operator = await prisma.tenant.findFirst({ where: { platformOperator: true }, select: { id: true } });
    await prisma.auditEvent.create({
      data: {
        tenantId: operator?.id ?? 'platform',
        actorId: null,
        action: 'console.owner_set',
        entityType: 'console_admin',
        entityId: a.id,
        data: { via: 'cli', email },
      },
    });
    const studio = (process.env.STUDIO_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    process.stdout.write(`${email} is a Console owner. Choose a password here within 24 hours:\n${studio}/console/welcome#${token}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
