/**
 * Supply360 (Samp360 DIY) handoff (Kunal 2027-01-01, ADR 0096): every survey that goes live shows up in the Projects
 * section of Supply360, the way SampTrek projects do, and Supply360 runs the fieldwork from there.
 *
 * Supply360 already reads SampCode with an organization API key (its "SampCode" connection, in the Supply360new
 * repository): it lists the surveys and takes every survey that has the Supply360 vendor (vendor ID `S360` unless
 * chosen otherwise) as project `SC-…`, with the vendor's live link, the countries, targets and quotas. A signed
 * webhook makes it import a survey the moment it goes live instead of at its next sync.
 *
 * What this service adds is the automatic part, all set up on one page (Settings > Supply360):
 *   - the Supply360 vendor company (Companies page, with Supply360's four end links), the API key Supply360 reads
 *     with and the webhook that tells it at once, made here instead of in three places;
 *   - at a survey's first publish, the Supply360 vendor is put on the survey (every country of it) before the
 *     `survey.published` event goes out, with an offer per country (completes = the country target, LOI and IR
 *     from the other vendors' offers, CPI = the default CPI set here);
 *   - a log of every handoff with the webhook delivery's state, Send again, and Send all live surveys.
 *
 * A handoff never stops a publish: if it fails, the survey goes live anyway and the log says what to fix.
 */
import type { Prisma, Survey, Vendor } from '@zapx/db';
import { readOffers, vendorCompanyGaps, type VendorOfferRow } from '@zapx/survey-schema';
import { z } from 'zod';
import { Logger } from '../http/logger';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '../http/errors';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { parseBody } from '../common/validation';
import { config } from '../config';
import type { AuthUser } from '../auth/auth.types';
import { generateApiKey } from '../auth/api-keys';
import { type SecretBox } from '../platform/secret-box';
import { newWebhookSecret } from '../integrations/webhook-signing';
import { type WebhookService } from '../integrations/webhook.service';
import { type VendorsController } from '../vendors/vendors.controller';
import { addVendorToSurveyCountries, readCountries } from '../surveys/survey-countries';
import { vendorStatus } from '../vendors/vendor-status';

/** The events Supply360's SampCode connection listens to (its sources.controller.ts). */
export const SUPPLY360_EVENTS = ['survey.published', 'survey.status_changed', 'response.finished', 'response.review_decided'] as const;
export const SUPPLY360_KEY_NAME = 'Supply360 (Samp360 DIY)';

export interface Supply360Settings {
  enabled: boolean;
  /** The Supply360 vendor on the Companies page. */
  companyId: string | null;
  /** The webhook made here for Supply360 (Settings > Webhooks shows it too). */
  webhookId: string | null;
  /** The read-only API key made here for Supply360. */
  apiKeyId: string | null;
  /** CPI put in Supply360's offer for every country, or null (the offer then has no CPI). */
  defaultCpi: number | null;
}

/** Lenient reader for `Tenant.supply360`. */
export function readSupply360(raw: unknown): Supply360Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    enabled: o.enabled === true,
    companyId: str(o.companyId),
    webhookId: str(o.webhookId),
    apiKeyId: str(o.apiKeyId),
    defaultCpi: typeof o.defaultCpi === 'number' && o.defaultCpi >= 0 ? o.defaultCpi : null,
  };
}

const webhookUrl = z
  .string()
  .trim()
  .url()
  .max(2000)
  .refine((u) => {
    const p = new URL(u).protocol;
    return p === 'https:' || (p === 'http:' && config().CALLBACK_ALLOW_PRIVATE_HOSTS);
  }, 'Use the https:// webhook address Supply360 shows');

const saveSchema = z.object({
  enabled: z.boolean(),
  companyId: z.string().min(1).max(64).nullable(),
  /** Supply360's webhook address for this organization; null removes the webhook made here. Omit to keep it. */
  webhookUrl: webhookUrl.nullable().optional(),
  defaultCpi: z
    .number()
    .min(0)
    .max(100_000)
    .transform((v) => Math.round(v * 100) / 100)
    .nullable()
    .default(null),
});

export type HandoffTrigger = 'publish' | 'resend' | 'bulk';
type Outcome = 'SENT' | 'SYNC' | 'FAILED';

/** What the first part of a handoff (the vendor on the survey) found, before Supply360 is told. */
export interface Prepared {
  tenantId: string;
  survey: Pick<Survey, 'id' | 'name' | 'projectId'>;
  settings: Supply360Settings;
  vendorId: string | null;
  countries: string[];
  problem: string | null;
  note: string | null;
}

export class Supply360Service {
  private readonly log = new Logger('Supply360');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly box: SecretBox,
    private readonly webhooks: WebhookService,
    private readonly vendors: VendorsController,
  ) {}

  private static adminOnly(user: AuthUser) {
    if (user.role !== 'ADMIN' || user.apiKeyId)
      throw new ForbiddenException('Only administrators set up Supply360, signed in to the studio.');
  }

  async settings(tenantId: string): Promise<Supply360Settings> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { supply360: true } });
    return readSupply360(t?.supply360);
  }

  private async store(tenantId: string, s: Supply360Settings) {
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { supply360: s as unknown as Prisma.InputJsonValue } });
  }

  private async company(tenantId: string, id: string | null) {
    if (!id) return null;
    return this.prisma.company.findFirst({ where: { id, tenantId, kind: { in: ['VENDOR', 'BOTH'] }, deletedAt: null } });
  }

  /** Why the vendor company cannot be put on surveys yet, or null. */
  private static companyProblem(c: Awaited<ReturnType<Supply360Service['company']>>): string | null {
    if (!c) return 'Choose the Supply360 vendor from your Companies list.';
    if (!c.code) return `${c.name} has no vendor ID on the Companies page. Give it the vendor ID Supply360 uses (S360).`;
    const gaps = vendorCompanyGaps({ ...c, staticUrls: (c.staticUrls ?? {}) as Record<string, string> });
    return gaps.length ? `${c.name}'s details are not complete on the Companies page. Add: ${gaps.join(', ')}.` : null;
  }

  // ---- Settings > Supply360 -------------------------------------------------------------------------------

  async view(user: AuthUser) {
    Supply360Service.adminOnly(user);
    const s = await this.settings(user.tenantId);
    const [company, hook, key, vendorCompanies, handoffs] = await Promise.all([
      this.company(user.tenantId, s.companyId),
      s.webhookId ? this.prisma.webhook.findFirst({ where: { id: s.webhookId, tenantId: user.tenantId } }) : null,
      s.apiKeyId
        ? this.prisma.apiKey.findFirst({
            where: { id: s.apiKeyId, tenantId: user.tenantId },
            select: { id: true, prefix: true, revokedAt: true, lastUsedAt: true, createdAt: true, expiresAt: true },
          })
        : null,
      this.prisma.company.findMany({
        where: { tenantId: user.tenantId, kind: { in: ['VENDOR', 'BOTH'] }, deletedAt: null },
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
        take: 500,
      }),
      this.log_(user.tenantId),
    ]);
    const counts = hook
      ? await this.prisma.webhookDelivery.groupBy({ by: ['state'], where: { webhookId: hook.id }, _count: { _all: true } })
      : [];
    const problem = Supply360Service.companyProblem(company);
    return {
      settings: s,
      /** On and able to put the vendor on surveys. */
      ready: s.enabled && !problem,
      problem,
      company: company && {
        id: company.id,
        name: company.name,
        code: company.code,
        endLinks: company.staticUrls,
      },
      vendorCompanies,
      webhook: hook && {
        id: hook.id,
        url: hook.url,
        active: hook.active,
        events: hook.events,
        counts: Object.fromEntries(counts.map((c) => [c.state, c._count._all])),
      },
      apiKey: key && !key.revokedAt ? key : null,
      events: SUPPLY360_EVENTS,
      studioUrl: config().STUDIO_URL ?? null,
      apiBaseUrl: publicApiBase(),
      handoffs,
    };
  }

  /** The newest handoff of each survey (up to 100 surveys), with the state of the delivery that told Supply360. */
  private async log_(tenantId: string) {
    const rows = await this.prisma.supply360Handoff.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, take: 300 });
    const newest = new Map<string, (typeof rows)[number] & { attempts: number }>();
    for (const r of rows) {
      const seen = newest.get(r.surveyId);
      if (seen) seen.attempts++;
      else newest.set(r.surveyId, { ...r, attempts: 1 });
    }
    const list = [...newest.values()].slice(0, 100);
    const ids = list.map((r) => r.deliveryId).filter((x): x is string => !!x);
    const deliveries = ids.length
      ? await this.prisma.webhookDelivery.findMany({
          where: { id: { in: ids } },
          select: { id: true, state: true, attempts: true, lastHttpStatus: true, lastError: true, deliveredAt: true, nextAttemptAt: true },
        })
      : [];
    const surveys = await this.prisma.survey.findMany({
      where: { tenantId, id: { in: list.map((r) => r.surveyId) } },
      select: { id: true, name: true, status: true, deletedAt: true, archivedAt: true },
    });
    return list.map((r) => {
      const d = deliveries.find((x) => x.id === r.deliveryId) ?? null;
      const s = surveys.find((x) => x.id === r.surveyId);
      return {
        id: r.id,
        surveyId: r.surveyId,
        surveyName: s?.name ?? r.surveyName,
        surveyStatus: s ? (s.deletedAt ? 'DELETED' : s.archivedAt ? 'ARCHIVED' : s.status) : 'DELETED',
        trigger: r.trigger,
        outcome: r.outcome,
        message: r.message,
        countries: r.countries,
        attempts: r.attempts,
        at: r.createdAt,
        delivery: d,
      };
    });
  }

  async save(user: AuthUser, body: unknown) {
    Supply360Service.adminOnly(user);
    const input = parseBody(saveSchema, body);
    const before = await this.settings(user.tenantId);
    const company = await this.company(user.tenantId, input.companyId);
    if (input.companyId && !company) throw new NotFoundException('That vendor is not in your company list');
    if (input.enabled) {
      const problem = Supply360Service.companyProblem(company);
      if (problem) throw new BadRequestException(problem);
    }
    const next: Supply360Settings = { ...before, enabled: input.enabled, companyId: input.companyId, defaultCpi: input.defaultCpi };
    let secret: string | null = null;
    if (input.webhookUrl !== undefined) {
      const hook = before.webhookId
        ? await this.prisma.webhook.findFirst({ where: { id: before.webhookId, tenantId: user.tenantId } })
        : null;
      if (input.webhookUrl === null) {
        if (hook) await this.prisma.webhook.delete({ where: { id: hook.id } });
        next.webhookId = null;
      } else if (hook) {
        await this.prisma.webhook.update({
          where: { id: hook.id },
          data: { url: input.webhookUrl, events: [...SUPPLY360_EVENTS], active: true },
        });
      } else {
        secret = newWebhookSecret();
        const made = await this.prisma.webhook.create({
          data: {
            tenantId: user.tenantId,
            url: input.webhookUrl,
            description: 'Supply360 (Samp360 DIY): surveys and completes',
            events: [...SUPPLY360_EVENTS],
            secretEnc: this.box.seal(secret),
            createdById: user.id,
          },
        });
        next.webhookId = made.id;
      }
    }
    await this.store(user.tenantId, next);
    await this.audit.record(user, 'supply360.settings', 'tenant', user.tenantId, {
      enabled: next.enabled,
      companyId: next.companyId,
      webhook: next.webhookId ? (input.webhookUrl ?? 'kept') : null,
      defaultCpi: next.defaultCpi,
    });
    // The webhook's signing secret is shown only now, to be pasted into Supply360.
    return { ...(await this.view(user)), webhookSecret: secret };
  }

  /** A new read-only key for Supply360's connection; the old one stops working. Shown once. */
  async newKey(user: AuthUser) {
    Supply360Service.adminOnly(user);
    const s = await this.settings(user.tenantId);
    if (s.apiKeyId)
      await this.prisma.apiKey.updateMany({
        where: { id: s.apiKeyId, tenantId: user.tenantId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    const { key, prefix, secretHash } = generateApiKey();
    const made = await this.prisma.apiKey.create({
      data: { tenantId: user.tenantId, createdById: user.id, name: SUPPLY360_KEY_NAME, role: 'VIEWER', prefix, secretHash },
    });
    await this.store(user.tenantId, { ...s, apiKeyId: made.id });
    await this.audit.record(user, 'api_key.create', 'api_key', made.id, { name: made.name, prefix, role: 'VIEWER', for: 'supply360' });
    return { key, prefix };
  }

  /** A new signing secret for the Supply360 webhook. Shown once. */
  async rotateSecret(user: AuthUser) {
    Supply360Service.adminOnly(user);
    const s = await this.settings(user.tenantId);
    const hook = s.webhookId ? await this.prisma.webhook.findFirst({ where: { id: s.webhookId, tenantId: user.tenantId } }) : null;
    if (!hook) throw new NotFoundException('Add Supply360 webhook address first');
    const secret = newWebhookSecret();
    await this.prisma.webhook.update({ where: { id: hook.id }, data: { secretEnc: this.box.seal(secret) } });
    await this.audit.record(user, 'webhook.rotate_secret', 'webhook', hook.id, { for: 'supply360' });
    return { secret };
  }

  // ---- The handoff -----------------------------------------------------------------------------------------

  /**
   * First part, before Supply360 hears about the survey: put the Supply360 vendor on it. Returns null when Supply360
   * is off for the organization. Never throws.
   */
  async prepare(user: AuthUser, survey: Pick<Survey, 'id' | 'name' | 'projectId' | 'countries'>): Promise<Prepared | null> {
    let settings: Supply360Settings;
    try {
      settings = await this.settings(user.tenantId);
    } catch {
      return null;
    }
    if (!settings.enabled) return null;
    const base: Prepared = {
      tenantId: user.tenantId,
      survey,
      settings,
      vendorId: null,
      countries: readCountries(survey.countries).list.map((c) => c.code),
      problem: null,
      note: null,
    };
    try {
      const company = await this.company(user.tenantId, settings.companyId);
      const problem = Supply360Service.companyProblem(company);
      if (problem || !company?.code) return { ...base, problem: problem ?? 'No Supply360 vendor' };
      const vendor = await this.putVendorOn(user, survey, company as typeof company & { code: string }, settings);
      const held = vendorStatus(vendor) !== 'ACTIVE';
      return {
        ...base,
        vendorId: vendor.id,
        note: held
          ? `Supply360 is on ${vendorStatus(vendor) === 'HOLD' ? 'Hold' : 'Closed'} for this survey, so it gets no new sample.`
          : null,
      };
    } catch (e) {
      this.log.warn(`Could not put Supply360 on survey ${survey.id}: ${(e as Error).message}`);
      return { ...base, problem: (e as Error).message || 'Could not add Supply360 to the survey' };
    }
  }

  /** The Supply360 vendor on the survey's project and in every country of the survey, added or brought back. */
  private async putVendorOn(
    user: AuthUser,
    survey: Pick<Survey, 'id' | 'projectId' | 'countries'>,
    company: { id: string; name: string; code: string; contactName: string | null; uidParam: string | null },
    settings: Supply360Settings,
  ): Promise<Vendor> {
    const existing = await this.prisma.vendor.findUnique({
      where: { projectId_code: { projectId: survey.projectId, code: company.code } },
    });
    if (existing && !existing.deletedAt) {
      if (existing.companyId && existing.companyId !== company.id)
        throw new ConflictException(`Vendor ID ${company.code} is already used on this survey by another vendor.`);
      // Already a vendor (added by hand): it only needs to be in every country of this survey.
      await addVendorToSurveyCountries(this.prisma, user.tenantId, survey.projectId, existing.id);
      return existing;
    }
    const offers = await this.offersFor(survey, settings);
    // The same path as "+ Add vendor" (re-adding a removed vendor brings its record back), audited under the publisher.
    const made = (await this.vendors.create(user, survey.projectId, {
      name: company.name,
      code: company.code,
      companyId: company.id,
      contactPerson: company.contactName ?? null,
      ...(company.uidParam ? { uidParam: company.uidParam } : {}),
      offers,
      offerNotes: 'Added automatically when the survey went live (Settings > Supply360).',
    })) as { id: string };
    const vendor = await this.prisma.vendor.findUnique({ where: { id: made.id } });
    if (!vendor) throw new NotFoundException('Vendor not found');
    return vendor;
  }

  /**
   * Supply360's offer, one row per survey country: completes = the country target, target group, language, LOI and
   * IR as the other vendors were offered there, CPI = the default CPI of Settings > Supply360.
   */
  private async offersFor(survey: Pick<Survey, 'projectId' | 'countries'>, settings: Supply360Settings): Promise<VendorOfferRow[]> {
    const countries = readCountries(survey.countries).list;
    const others = await this.prisma.vendor.findMany({ where: { projectId: survey.projectId, deletedAt: null }, select: { offers: true } });
    const rows = others.flatMap((v) => readOffers(v.offers));
    const like = (cc: string) => rows.find((r) => r.country === cc) ?? rows.find((r) => r.country === '') ?? null;
    const row = (country: string, target: number | null): VendorOfferRow => {
      const o = like(country);
      return {
        country,
        language: o?.language ?? null,
        targetGroup: o?.targetGroup ?? null,
        loi: o?.loi ?? null,
        ir: o?.ir ?? null,
        cpi: settings.defaultCpi,
        completes: target,
      };
    };
    return countries.length ? countries.map((c) => row(c.code, c.target)) : [row('', null)];
  }

  /**
   * Second part: write the log row. `deliveryId` is the delivery queued for the Supply360 webhook by the event that
   * followed (the first publish's `survey.published`), if any. Never throws.
   */
  async finish(user: AuthUser, p: Prepared, trigger: HandoffTrigger, deliveries: Array<{ webhookId: string; deliveryId: string }>) {
    const deliveryId = (p.settings.webhookId && deliveries.find((d) => d.webhookId === p.settings.webhookId)?.deliveryId) || null;
    const outcome: Outcome = p.problem ? 'FAILED' : deliveryId ? 'SENT' : 'SYNC';
    const message = p.problem
      ? `Not sent: ${p.problem}`
      : [
          deliveryId
            ? 'Supply360 was told at once and imports it as a project.'
            : 'Supply360 picks it up at its next sync (every few minutes). Add its webhook address here to send it at once.',
          p.note,
        ]
          .filter(Boolean)
          .join(' ');
    try {
      await this.prisma.supply360Handoff.create({
        data: {
          tenantId: p.tenantId,
          surveyId: p.survey.id,
          surveyName: p.survey.name,
          trigger,
          outcome,
          message,
          vendorId: p.vendorId,
          deliveryId,
          countries: p.countries,
          createdById: user.apiKeyId ? null : user.id,
        },
      });
      await this.audit.record(user, 'supply360.handoff', 'survey', p.survey.id, { trigger, outcome, vendorId: p.vendorId, deliveryId });
    } catch (e) {
      this.log.error(`Could not log the Supply360 handoff of ${p.survey.id}: ${(e as Error).message}`);
    }
    return { outcome, message };
  }

  /** Send again (or part of Send all live surveys): the vendor back on the survey, then Supply360 told once more. */
  async resend(user: AuthUser, surveyId: string, trigger: HandoffTrigger = 'resend') {
    Supply360Service.adminOnly(user);
    const survey = await this.prisma.survey.findFirst({ where: { id: surveyId, tenantId: user.tenantId, deletedAt: null } });
    if (!survey) throw new NotFoundException('Survey not found');
    if (!survey.liveVersionId) throw new ConflictException('Publish the survey first. Supply360 gets it when it goes live.');
    const p = await this.prepare(user, survey);
    if (!p) throw new ConflictException('Turn Supply360 on first (Settings > Supply360).');
    let deliveries: Array<{ webhookId: string; deliveryId: string }> = [];
    if (!p.problem && p.settings.webhookId) {
      const hook = await this.prisma.webhook.findFirst({ where: { id: p.settings.webhookId, tenantId: user.tenantId, active: true } });
      if (hook) {
        // The survey's status as it is now: Supply360 reads the survey again and imports or updates the project.
        const d = await this.webhooks.sendTo(user.tenantId, hook.id, 'survey.status_changed', {
          surveyId: survey.id,
          projectId: survey.projectId,
          from: survey.status,
          to: survey.status,
          resent: true,
        });
        deliveries = [{ webhookId: hook.id, deliveryId: d.id }];
      }
    }
    return { surveyId, ...(await this.finish(user, p, trigger, deliveries)) };
  }

  /** Every Live or Hold survey of the organization that was published before Supply360 was turned on. */
  async sendAllLive(user: AuthUser) {
    Supply360Service.adminOnly(user);
    const s = await this.settings(user.tenantId);
    if (!s.enabled) throw new ConflictException('Turn Supply360 on first (Settings > Supply360).');
    const surveys = await this.prisma.survey.findMany({
      where: {
        tenantId: user.tenantId,
        deletedAt: null,
        archivedAt: null,
        status: { in: ['LIVE', 'PAUSED'] },
        liveVersionId: { not: null },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    const results = [];
    for (const sv of surveys) results.push(await this.resend(user, sv.id, 'bulk'));
    return {
      total: results.length,
      sent: results.filter((r) => r.outcome === 'SENT').length,
      sync: results.filter((r) => r.outcome === 'SYNC').length,
      failed: results.filter((r) => r.outcome === 'FAILED').length,
    };
  }
}

/** The address Supply360's connection takes as "SampCode's address" (it adds /api itself). */
function publicApiBase(): string | null {
  const studio = config().STUDIO_URL;
  return studio ? studio.replace(/\/+$/, '') : null;
}
