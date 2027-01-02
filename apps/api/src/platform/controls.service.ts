import { createHash } from 'node:crypto';
import { Prisma } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { ForbiddenException, UnauthorizedException } from '../http/errors';
import type { OnModuleDestroy, OnModuleInit } from '../http/lifecycle';
import { Logger } from '../http/logger';
import type { ControlChange, ControlResult, ControlsStatus } from '../master/contract';
import { FEATURES } from '../super-admin/features';
import { assertLoginOpen, changedSince, isOn, setSwitches, stateIn, switchMessage, type Switches } from './controls';
import { type IntegrationSettingsService } from './integration-settings.service';

const ROW = { id: 'controls' };
const REFRESH_MS = 3_000;

const SHARED: Array<[key: string, description: string]> = [
  [
    'application',
    'Off also closes the surveys for respondents and stops API keys, webhooks, emails and automation. Nothing that waits is lost.',
  ],
  ['maintenance', 'On: members cannot work or sign in. Surveys stay open for respondents, and jobs go on.'],
  ['login', 'Password, single sign-on, Sampledge login, and the mobile and interviewer apps.'],
  ['registration', '"Create an organization" on the sign-in page. Members whom a client adds are not affected.'],
  ['client-access', 'Everybody outside the organization that runs SampCode, with their API keys. Surveys stay open for respondents.'],
  ['admin-access', 'Members of clients with the role Administrator, with their API keys.'],
  [
    'notifications',
    'Emails about surveys, automation and support tickets. The bell, and invitations that a client sends to respondents, go on.',
  ],
];
/** Where more than the pages of a feature closes. */
const ALSO: Record<string, string> = {
  api_keys: 'Off: the keys themselves stop working too.',
  sso: 'Off: nobody can sign in this way either.',
  automation: 'Off: rules wait.',
  distribution: 'Off: waves and reminders wait.',
  webhooks: 'Off: webhooks wait.',
  integrations: 'Off: the interface for vendors closes too. Redirects go on.',
};
const CONTROLS = [
  ...SHARED.map(([key, description]) => ({ key, description })),
  ...FEATURES.map((f) => ({
    key: `feature.${f.key}`,
    label: f.label,
    description: [f.description, ALSO[f.key]].filter(Boolean).join(' '),
  })),
];

/** Shows and sets the switches for the whole application (ADR 0109), and keeps this process's copy fresh. */
export class ControlsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Controls');
  private timer?: NodeJS.Timeout;
  private revision = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly integrations: IntegrationSettingsService,
  ) {}

  /** Starting without knowing the switches could open what was closed on purpose, so a failure here stops the start. */
  async onModuleInit() {
    await this.refresh();
    this.timer = setInterval(
      () => void this.refresh().catch((e) => this.log.warn(`Could not read the switches: ${(e as Error).message}`)),
      REFRESH_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async read() {
    const row = await this.prisma.platformControls.findUnique({ where: ROW });
    return { revision: row?.revision ?? 0, switches: (row?.switches ?? {}) as unknown as Switches };
  }

  async refresh() {
    const { revision, switches } = await this.read();
    if (revision === this.revision) return;
    this.revision = revision;
    setSwitches(switches);
  }

  private show({ revision, switches }: { revision: number; switches: Switches }): ControlsStatus {
    const controls = CONTROLS.map((c) => {
      const message = switches[c.key]?.message;
      return { ...c, on: stateIn(switches, c.key), locked: null, note: message ? `Message: ${message}`.slice(0, 300) : null };
    });
    const version = createHash('sha256')
      .update(JSON.stringify([revision, controls]))
      .digest('hex')
      .slice(0, 32);
    return { version, controls };
  }

  async status() {
    return this.show(await this.read());
  }

  async save(actor: AuthUser, change: ControlChange): Promise<ControlResult> {
    const { key, on, baseVersion, reason, message } = change;
    // In an emergency (no version) a change that lands in between is no reason to give up.
    for (let tries = 0; ; tries++) {
      const row = await this.read();
      const status = this.show(row);
      const now = status.controls.find((c) => c.key === key);
      if (!now) return { outcome: 'refused', message: 'SampCode has no such switch.', status };
      const before = row.switches[key]?.message ?? '';
      if (now.on === on && (!message || message === before)) return { outcome: 'applied', status };
      const conflict = {
        outcome: 'conflict' as const,
        message: 'Someone else changed a switch. Look at the new state and try again.',
        status,
      };
      if (baseVersion !== null && baseVersion !== status.version) return conflict;
      const switches = { ...row.switches, [key]: { on, message, at: new Date().toISOString() } };
      if (await this.write(actor, row.revision, switches, { key, before: now.on, after: on, reason, message })) {
        await this.refresh();
        return { outcome: 'applied', status: await this.status() };
      }
      if (tries >= 20) return { ...conflict, status: await this.status() };
    }
  }

  /** False when another change came first. */
  private async write(actor: AuthUser, revision: number, switches: Switches, entry: { key: string } & Record<string, unknown>) {
    const json = switches as unknown as Prisma.InputJsonValue;
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (!revision) await tx.platformControls.create({ data: { ...ROW, switches: json } });
        else {
          const { count } = await tx.platformControls.updateMany({
            where: { ...ROW, revision },
            data: { switches: json, revision: { increment: 1 } },
          });
          if (!count) return false;
        }
        await this.audit.record(actor, 'platform.switch_changed', 'switch', entry.key, entry, tx);
        return true;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code)) return false;
      throw e;
    }
  }

  // ---- Who may come in -------------------------------------------------------------------------

  /** On every way to sign in, once the person proved who they are. */
  async assertMaySignIn(user: Member) {
    assertLoginOpen();
    await this.assertAccess(user, null);
  }

  /** On every request of a member. `since`: when the session began; null for an API key and at sign-in. */
  async assertAccess(user: Member, since: number | null) {
    const over = (key: string) => since !== null && changedSince(key, since);
    if (over('application')) throw new UnauthorizedException('Session expired');
    for (const key of ['client-access', ...(user.role === 'ADMIN' ? ['admin-access'] : [])] as const) {
      if (isOn(key) && !over(key)) continue;
      // Kunal's own people are no client.
      if (user.superAdmin || (await this.integrations.isOperator(user.tenantId))) return;
      if (isOn(key)) throw new UnauthorizedException('Session expired');
      const body = { message: switchMessage(key as 'client-access'), code: 'ACCESS_OFF' };
      // 401 signs the browser and the apps out; at sign-in it would read as a wrong password.
      throw since === null ? new ForbiddenException(body) : new UnauthorizedException(body);
    }
  }

  /** The interface for a client's own identity provider (SCIM) goes with the client. */
  async clientClosed(tenantId: string) {
    return !isOn('client-access') && !(await this.integrations.isOperator(tenantId));
  }
}

interface Member {
  tenantId: string;
  role: string;
  superAdmin: boolean;
}
