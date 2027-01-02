import { Prisma } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';
import { IdentityService } from '../auth/identity.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { SsoError } from '../auth/sso-error';
import { PrismaService } from '../common/prisma.service';
import { emailProvider } from '../distribution/mailer';
import { ForbiddenException, HttpException } from '../http/errors';
import { ClientInvitationService } from '../platform/client-invitation.service';
import { BillingService } from '../plans/billing.service';
import { PlatformOidcService } from '../platform/platform-oidc.service';
import { AuditService } from '../common/audit.service';
import { EntitlementsService } from '../super-admin/entitlements.service';
import { PlanCatalogService } from '../super-admin/plan-catalog.service';
import { COMMANDS, type Command } from './commands';
import {
  checkParams,
  commandRequestSchema,
  type Change,
  type CommandResult,
  type Row,
  type Scalar,
  type TrialStart,
  type TrialStartResult,
} from './contract';
import { parseBody } from '../common/validation';
import { LISTS } from './manifest';
import { TrialOfferService } from '../platform/trial-offer.service';
import { createOrgSchema } from '../super-admin/super-admin.schemas';
import { SuperAdminService } from '../super-admin/super-admin.service';
import { MasterService } from './master.service';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Token = abstract new (...args: any[]) => any;
/* eslint-enable @typescript-eslint/no-explicit-any */
export type GetService = <T>(token: abstract new (...args: never[]) => T) => T;
/** Builds SampCode's services again, with some of them replaced. */
export type BuildServices = (overrides: Array<[Token, unknown]>) => GetService;

const DAY_MS = 86_400_000;
const TX = { maxWait: 10_000, timeout: 20_000 };
const byType = new Map(COMMANDS.map((c) => [c.def.type, c]));
const RUNNING = 'This change was started before and did not finish. Look at the record in SampCode before you try again.';
/** Fields that commands change but the lists do not show, for the preview. */
const HIDDEN: Record<string, string> = {
  notes: 'Notes',
  subscription: 'Subscription',
  description: 'Description',
  interval: 'Billed',
  sso: 'Single sign-on',
  scim: 'SCIM provisioning',
  webFeatures: 'Features on the web',
  mobileFeatures: 'Features in the mobile app',
  permissions: 'Permissions',
  siteUrl: 'Site address',
  ogImage: 'Sharing picture',
  twitterHandle: 'X (Twitter) name',
  googleVerification: 'Google Search Console code',
  bingVerification: 'Bing code',
  ga4Id: 'Google Analytics 4 id',
  gtmId: 'Google Tag Manager id',
  keywords: 'Keywords',
};

/** Carries the answer of a preview out of the transaction it undoes. */
class Undo extends Error {
  constructor(readonly result: CommandResult) {
    super('undo');
  }
}

/**
 * The database inside one transaction, in the shape the services expect. A transaction they start themselves joins
 * this one, because MongoDB has no transactions inside transactions.
 */
function joined(prisma: PrismaService, tx: Prisma.TransactionClient): PrismaService {
  return new Proxy(prisma, {
    get(target, prop) {
      if (prop === '$transaction')
        return async (work: unknown) => {
          if (typeof work === 'function') return (work as (t: unknown) => unknown)(joined(prisma, tx));
          const out: unknown[] = [];
          for (const w of work as Array<Promise<unknown>>) out.push(await w);
          return out;
        };
      const source = prop in tx ? tx : target;
      const value = Reflect.get(source, prop, source) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(source) : value;
    },
  });
}

/** Emails wait until the change is saved; a preview never sends them. */
class HeldResets extends PasswordResetService {
  readonly held: Array<() => Promise<unknown>> = [];
  constructor(
    prisma: PrismaService,
    private readonly live: PasswordResetService,
  ) {
    super(prisma);
  }
  override async email(...a: Parameters<PasswordResetService['email']>) {
    if (emailProvider()) this.held.push(() => this.live.email(...a));
    return !!emailProvider();
  }
  override async emailConsoleLink(...a: Parameters<PasswordResetService['emailConsoleLink']>) {
    if (emailProvider()) this.held.push(() => this.live.emailConsoleLink(...a));
    return !!emailProvider();
  }
}
class HeldInvitations extends ClientInvitationService {
  readonly held: string[] = [];
  override async deliver(tenantId: string) {
    this.held.push(tenantId);
    return false;
  }
}

/** A preview makes nothing in Stripe. */
class PreviewBilling extends BillingService {
  protected override async createPrice() {
    return { id: 'preview' };
  }
}

/** Previews and makes the changes asked for by the Master Samp Console. See commands.ts for what they are. */
export class MasterCommandService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: GetService,
    private readonly build: BuildServices,
  ) {}

  async handle(actor: AuthUser, scope: string, body: unknown): Promise<CommandResult> {
    const req = parseBody(commandRequestSchema, body);
    const command = byType.get(req.type);
    if (!command || command.def.scope !== scope) throw new ForbiddenException('The request was signed for another scope');
    if (req.mode === 'execute') {
      const earlier = await this.prisma.masterCommand.findUnique({ where: { id: req.id } });
      if (earlier) return earlier.result as unknown as CommandResult;
    }
    const checked = checkParams(command.def, req.params);
    if (!checked.ok) return answer('refused', { message: Object.values(checked.errors).join('. ') });
    if (command.def.target && !req.targetId) return answer('refused', { message: 'Choose a record first' });
    const ask: Ask = { ...req, id: req.id, targetId: command.def.target ? req.targetId! : '', params: checked.params };
    return command.kind === 'undo' ? this.undoable(command, actor, ask) : this.direct(command, actor, ask);
  }

  /** SampCode's own services inside one transaction. Emails are held back, for after it is saved. */
  private async inside(tx: Prisma.TransactionClient, preview = false) {
    const db = joined(this.prisma, tx);
    const resets = new HeldResets(db, this.live(PasswordResetService));
    const invitations = new HeldInvitations(db, resets, new AuditService(db));
    const get = this.build([
      [PrismaService, db],
      [PasswordResetService, resets],
      [ClientInvitationService, invitations],
      ...(preview ? [[BillingService, new PreviewBilling(db, new AuditService(db))] as [Token, unknown]] : []),
    ]);
    await get(PlanCatalogService).refresh();
    return {
      get,
      emails: () => [...resets.held, ...invitations.held.map((id) => () => this.live(ClientInvitationService).deliver(id))],
    };
  }

  /**
   * A free trial for a visitor of a website, whose email address is confirmed: the ordinary new client, on trial. The
   * answer is saved with the client, so the same request can never start a second one.
   */
  async startTrial(actor: AuthUser, req: TrialStart): Promise<TrialStartResult> {
    const id = `trial:${req.id}`;
    for (let attempt = 1; ; attempt++) {
      const earlier = await this.prisma.masterCommand.findUnique({ where: { id } });
      if (earlier) return earlier.result as unknown as TrialStartResult;
      if (await this.prisma.user.findUnique({ where: { email: req.email }, select: { id: true } })) return { outcome: 'exists' };
      // The Sampledge account the person registered with. While sign-in with it is off here, they get an ordinary account
      // with a password, and link it later.
      const person = req.identity && { issuer: req.identity.issuer, subject: req.identity.sub };
      const linkTo = person && (await this.live(PlatformOidcService).live())?.issuer === person.issuer ? person : null;
      if (linkTo && (await this.live(IdentityService).linked(linkTo))) return { outcome: 'exists' };
      const { blocked } = await this.live(TrialOfferService).status();
      if (blocked) return { outcome: 'refused', message: blocked };
      try {
        const { result, emails } = await this.prisma.$transaction(async (tx) => {
          const { get, emails } = await this.inside(tx);
          const offer = await get(TrialOfferService).contents();
          const endsAt = new Date(Date.now() + offer.days * DAY_MS).toISOString();
          const admin = get(SuperAdminService);
          const { organization: client } = await admin.createOrganization(
            actor,
            parseBody(createOrgSchema, {
              organization: req.company,
              adminName: req.name,
              adminEmail: req.email,
              plan: offer.plan,
              subscriptionStatus: 'trialing',
              subscriptionEndsAt: endsAt,
              notes: [`Free trial from ${req.source}`, req.phone && `Phone: ${req.phone}`, req.country && `Country: ${req.country}`]
                .filter(Boolean)
                .join('\n'),
            }),
          );
          if (Object.keys(offer.overrides).length) {
            const { overrides } = await admin.setOrganizationFeatures(actor, client.id, offer.overrides);
            await tx.tenant.update({ where: { id: client.id }, data: { trialFeatures: overrides } });
          }
          await get(AuditService).record({ ...actor, tenantId: client.id }, 'super.trial_started', 'tenant', client.id, {
            source: req.source,
            plan: offer.plan,
            days: offer.days,
            endsAt,
            bySuperAdmin: actor.email,
          });
          if (linkTo) {
            const first = await tx.user.findUniqueOrThrow({ where: { email: req.email } });
            // Nobody chose or knows this password; the invitation leads to the Sampledge account instead.
            await this.live(IdentityService).linkIn(tx, linkTo, first.id, first.passwordHash);
          }
          const result: TrialStartResult = { outcome: 'started', client: { id: client.id, name: client.name }, endsAt };
          await tx.masterCommand.create({ data: { id, result } });
          return { result, emails: emails() };
        }, TX);
        for (const send of emails) void send().catch(() => undefined);
        return result;
      } catch (e) {
        // The same person or request at the same moment: look again at what the other one made.
        if (attempt < 4 && isCollision(e)) continue;
        if (e instanceof SsoError) return { outcome: 'refused', message: e.message };
        const refused = refusal(e);
        return { outcome: 'refused', message: (refused.message || 'SampCode refused the trial').slice(0, 500) };
      }
    }
  }

  /** Runs in one transaction with its saved result; a preview undoes it. */
  private async undoable(command: Command, actor: AuthUser, ask: Ask): Promise<CommandResult> {
    let after: Array<() => Promise<unknown>> = [];
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        // The same request may have been saved while this one waited.
        const earlier = ask.mode === 'execute' ? await tx.masterCommand.findUnique({ where: { id: ask.id } }) : null;
        if (earlier) return earlier.result as unknown as CommandResult;
        const { get, emails } = await this.inside(tx, ask.mode === 'preview');
        const { target } = command.def;
        const before = target ? await get(MasterService).find(target, ask.targetId) : null;
        const stop = check(command, ask, before);
        if (stop) return stop;
        const out = (await command.run({ get, actor, id: ask.targetId, p: ask.params })) ?? {};
        const now = target ? await get(MasterService).find(target, ask.targetId) : null;
        const result = answer(ask.mode === 'preview' ? 'preview' : 'applied', {
          ...common(command, before, now),
          ...out,
          changes: target ? differences(target, before!, now) : entered(command, ask.params),
          version: ask.mode === 'preview' ? (before?.version ?? null) : (now?.version ?? null),
        });
        if (ask.mode === 'preview') throw new Undo(result);
        await tx.masterCommand.create({ data: { id: ask.id, result: result as unknown as Prisma.InputJsonValue } });
        after = emails();
        return result;
      }, TX);
      if (result.outcome !== 'applied') return result;
      // Other parts of this process keep copies of plans and rights.
      await this.live(PlanCatalogService).refresh();
      this.live(EntitlementsService).changed();
      for (const send of after) void send().catch(() => undefined);
      return result;
    } catch (e) {
      if (e instanceof Undo) return e.result;
      if (isDuplicate(e)) {
        const earlier = await this.prisma.masterCommand.findUnique({ where: { id: ask.id } });
        if (earlier) return earlier.result as unknown as CommandResult;
      }
      return refusal(e);
    }
  }

  /** Sends something or starts work: noted first, so that the same request can never do it twice. */
  private async direct(command: Command, actor: AuthUser, ask: Ask): Promise<CommandResult> {
    const { target } = command.def;
    const find = () => (target ? this.live(MasterService).find(target, ask.targetId) : Promise.resolve(null));
    const before = await find();
    const stop = check(command, ask, before);
    if (stop) return stop;
    if (ask.mode === 'preview')
      return answer('preview', {
        ...common(command, before, null),
        changes: entered(command, ask.params),
        version: before?.version ?? null,
      });
    const where = { id: ask.id };
    try {
      await this.prisma.masterCommand.create({
        data: { ...where, result: answer('refused', { message: RUNNING }) as unknown as Prisma.InputJsonValue },
      });
    } catch (e) {
      if (!isDuplicate(e)) throw e;
      return (await this.prisma.masterCommand.findUniqueOrThrow({ where })).result as unknown as CommandResult;
    }
    let out;
    try {
      out = (await command.run({ get: this.live, actor, id: ask.targetId, p: ask.params })) ?? {};
    } catch (e) {
      const refused = refusal(e); // throws when it is not one of SampCode's own rules, and the note stays
      await this.prisma.masterCommand.delete({ where });
      return refused;
    }
    const now = await find();
    const result = answer('applied', {
      ...common(command, before, now),
      changes: entered(command, ask.params),
      ...out,
      version: now?.version ?? null,
    });
    await this.prisma.masterCommand.update({ where, data: { result: result as unknown as Prisma.InputJsonValue } });
    return result;
  }
}

interface Ask {
  id: string;
  mode: 'preview' | 'execute';
  targetId: string;
  params: Record<string, Scalar>;
  baseVersion: string | null;
}

const answer = (outcome: CommandResult['outcome'], more: Partial<CommandResult> = {}): CommandResult => ({
  outcome,
  changes: [],
  warnings: [],
  version: null,
  client: null,
  targetLabel: null,
  ...more,
});

function check(command: Command, ask: Ask, before: Row | null): CommandResult | null {
  if (!command.def.target) return null;
  if (!before) return answer('refused', { message: 'The record no longer exists' });
  const same = common(command, before, null);
  if (ask.mode === 'execute' && ask.baseVersion !== before.version)
    return answer('conflict', { ...same, message: 'Someone changed this record in SampCode since your preview', version: before.version });
  if (before.commands && !before.commands.includes(command.def.type))
    return answer('refused', { ...same, message: 'This cannot be done with the record as it is now', version: before.version });
  return null;
}

function common(command: Command, before: Row | null, now: Row | null) {
  const r = now ?? before;
  const f = r?.fields ?? {};
  const client =
    command.def.target === 'organisations' && r
      ? { id: r.id, name: r.label }
      : f.clientId
        ? { id: String(f.clientId), name: String(f.client ?? f.organization ?? '') }
        : null;
  return { client, targetLabel: r?.label ?? null };
}

function differences(list: string, before: Row, now: Row | null): Change[] {
  if (!now) return [{ field: 'record', label: 'Record', from: before.label, to: 'Deleted' }];
  const labels = { ...HIDDEN, ...Object.fromEntries(LISTS.find((l) => l.resource === list)!.columns.map((c) => [c.key, c.label])) };
  return Object.entries(labels)
    .filter(([k]) => k in now.fields && (before.fields[k] ?? null) !== (now.fields[k] ?? null))
    .map(([k, label]) => ({ field: k, label, from: before.fields[k] ?? null, to: now.fields[k] ?? null }));
}

/** For a new record, or something that is sent: what was typed. */
const entered = (command: Command, p: Record<string, Scalar>): Change[] =>
  command.def.fields
    .filter((f) => p[f.key] !== undefined)
    .map((f) => ({ field: f.key, label: f.label, from: null, to: f.options?.find((o) => o.value === p[f.key])?.label ?? p[f.key]! }));

/** Another transaction made or changed the same record: MongoDB reports a duplicate or a write conflict. */
const isCollision = (e: unknown) =>
  (e instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(e.code)) ||
  (e instanceof HttpException && e.getStatus() === 409);
const isDuplicate = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** SampCode's own rules say no: an answer, not a failure. */
function refusal(e: unknown): CommandResult {
  if (!(e instanceof HttpException) || e.getStatus() >= 500) throw e;
  const body = e.toBody() as { issues?: Array<{ message: string }> };
  const why = body.issues?.length ? body.issues.map((i) => i.message).join('. ') : e.message;
  return answer('refused', { message: why.slice(0, 1000) });
}
