/**
 * Operator command: set a switch for the whole application (ADR 0109) on the server itself, for when the Master Samp
 * Console cannot be reached. The running API and worker follow within seconds. Recorded in the audit log.
 *
 *   node apps/api/dist/cli/set-switch.js application on
 *   node apps/api/dist/cli/set-switch.js maintenance on "Back at six o'clock."
 *   node apps/api/dist/cli/set-switch.js                       (shows every switch)
 */
import '../database-url';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { ControlsService } from '../platform/controls.service';
import { loadInstallationSecrets } from '../platform/installation-secrets';
import { IntegrationSettingsService } from '../platform/integration-settings.service';

async function main() {
  const [key, state, message = ''] = process.argv.slice(2);
  await loadInstallationSecrets();
  const prisma = new PrismaService();
  const audit = new AuditService(prisma);
  const controls = new ControlsService(prisma, audit, new IntegrationSettingsService(prisma, audit));
  try {
    if (!key) {
      for (const c of (await controls.status()).controls) process.stdout.write(`${c.on ? 'on ' : 'off'}  ${c.key}\n`);
      return;
    }
    if (state !== 'on' && state !== 'off') throw new Error('Usage: set-switch [<switch> on|off ["message for people"]]');
    const operator = await prisma.tenant.findFirst({ orderBy: [{ platformOperator: 'desc' }, { createdAt: 'asc' }], select: { id: true } });
    const actor = { tenantId: operator?.id ?? 'platform', consoleAdmin: { name: 'set-switch on the server' } } as unknown as AuthUser;
    const change = { key, on: state === 'on', baseVersion: null, reason: 'Set on the server', message: message.trim().slice(0, 500) };
    const r = await controls.save(actor, change);
    if (r.outcome !== 'applied') throw new Error(r.message);
    process.stdout.write(`${key} is ${state}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
