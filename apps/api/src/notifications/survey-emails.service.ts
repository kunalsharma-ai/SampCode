/**
 * Branded survey emails (ADR 0104): templates per panel brand and kind (Settings > Email > Survey emails), the
 * context a survey gives them (brand, audience, title, minutes), and notices sent to a wave (cancelled, new
 * date, closed, custom, reward approved). Rendering is done by the safe renderer in @zapx/survey-schema.
 */
import type { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import {
  SURVEY_EMAIL_BRANDS,
  SURVEY_EMAIL_KINDS,
  experienceSchema,
  renderSurveyEmail,
  sampleSurveyEmailValues,
  surveyEmailBrand,
  surveyEmailProblems,
  surveyEmailSetSchema,
  surveyEmailTemplate,
  surveyEmailTemplateSchema,
  type RenderedSurveyEmail,
  type SurveyEmailBrand,
  type SurveyEmailBrandInfo,
  type SurveyEmailKind,
  type SurveyEmailSet,
  type SurveyEmailValues,
} from '@zapx/survey-schema';
import { BadRequestException, ForbiddenException, NotFoundException } from '../http/errors';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { parseBody } from '../common/validation';
import { createManySkipDuplicates } from '../common/mongo-compat';
import { config } from '../config';
import type { AuthUser } from '../auth/auth.types';
import type { RouteKit } from '../http/routes';
import { EmailError, smtpErrorText } from '../distribution/mailer';
import { CAN_EDIT } from '../auth/decorators';
import { personalLink, unsubscribeLink } from '../distribution/distribution.service';
import { type EmailSettingsService } from './email-settings.service';

/** What a survey gives its emails. */
export interface SurveyEmailContext {
  brand: SurveyEmailBrand;
  info: SurveyEmailBrandInfo;
  set: SurveyEmailSet;
  values: SurveyEmailValues;
}

/** Statuses after which a respondent is not sent closing/cancel/new-date notices. */
const FINISHED = ['COMPLETE', 'TERMINATE', 'QUOTA_FULL', 'QUALITY_FAIL', 'SECURITY_REJECT', 'DUPLICATE', 'TECHNICAL_ERROR'] as const;
/** Kinds an admin can send to a wave by hand (invitations and reminders go out with the wave itself). */
export const NOTICE_KINDS = ['reward', 'cancellation', 'reschedule', 'expiry', 'custom'] as const;
const MAX_NOTICE = 20_000;

const assetBase = () => config().RUNTIME_BASE_URL.replace(/\/$/, '');

const valuesSchema = z
  .object({
    reward: z.string().trim().max(120).optional(),
    deadline: z.string().trim().max(60).optional(),
    new_date: z.string().trim().max(60).optional(),
  })
  .strict();
export type WaveEmailValues = z.infer<typeof valuesSchema>;
export const waveEmailValuesSchema = valuesSchema;

const saveSchema = z.object({ template: surveyEmailTemplateSchema });
const testSchema = z.object({
  brand: z.enum(SURVEY_EMAIL_BRANDS),
  kind: z.enum(SURVEY_EMAIL_KINDS),
  audience: z.string().max(40).optional(),
  /** Unsaved edits from the editor; the saved or built-in template when empty. */
  template: surveyEmailTemplateSchema.optional(),
  to: z.email().max(200).optional(),
});
const noticeSchema = z.object({
  kind: z.enum(NOTICE_KINDS),
  values: valuesSchema.default({}),
  /** Custom messages only: the text written for this send (else the saved custom template). */
  template: surveyEmailTemplateSchema.optional(),
});

export class SurveyEmailsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
    private readonly email: EmailSettingsService,
  ) {
    email.surveyEmails = this;
  }

  private async saved(tenantId: string): Promise<SurveyEmailSet> {
    const row = await this.prisma.emailSettings.findUnique({ where: { tenantId }, select: { surveyEmails: true } });
    const parsed = surveyEmailSetSchema.safeParse(row?.surveyEmails ?? {});
    return parsed.success ? parsed.data : {};
  }

  private async own(tenantId: string) {
    const [tenant, settings] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      this.prisma.emailSettings.findUnique({ where: { tenantId }, select: { replyTo: true, fromName: true } }),
    ]);
    return { name: settings?.fromName || tenant?.name || 'Our research team', supportEmail: settings?.replyTo ?? null };
  }

  /** Settings > Email > Survey emails: the saved templates (the studio knows the built-in ones). */
  async list(user: AuthUser) {
    return { saved: await this.saved(user.tenantId), own: await this.own(user.tenantId), assetBase: assetBase() };
  }

  async save(user: AuthUser, brand: string, kind: string, body: unknown) {
    const { b, k } = pickTemplate(brand, kind);
    const { template } = parseBody(saveSchema, body);
    const problems = surveyEmailProblems(template, k);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    const set = await this.saved(user.tenantId);
    set[b] = { ...(set[b] ?? {}), [k]: template };
    await this.store(user, set);
    await this.audit.record(user, 'survey_email.save', 'email_settings', user.tenantId, { brand: b, kind: k });
    return { saved: set };
  }

  async reset(user: AuthUser, brand: string, kind: string) {
    const { b, k } = pickTemplate(brand, kind);
    const set = await this.saved(user.tenantId);
    if (set[b]) {
      delete set[b]![k];
      if (!Object.keys(set[b]!).length) delete set[b];
    }
    await this.store(user, set);
    await this.audit.record(user, 'survey_email.reset', 'email_settings', user.tenantId, { brand: b, kind: k });
    return { saved: set };
  }

  private async store(user: AuthUser, set: SurveyEmailSet) {
    const json = set as unknown as Prisma.InputJsonValue;
    await this.prisma.emailSettings.upsert({
      where: { tenantId: user.tenantId },
      create: { tenantId: user.tenantId, surveyEmails: json, updatedById: user.id },
      update: { surveyEmails: json, updatedById: user.id },
    });
  }

  /** A test with sample values, sent now through the organization's mail server and logged. */
  async sendTest(user: AuthUser, body: unknown) {
    const input = parseBody(testSchema, body);
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true } });
    const to = input.to ?? me?.email;
    if (!to) throw new BadRequestException('Enter an address to send the test email to.');
    const template = input.template ?? surveyEmailTemplate(await this.saved(user.tenantId), input.brand, input.kind);
    const problems = surveyEmailProblems(template, input.kind);
    if (problems.length) throw new BadRequestException(problems.join(' '));
    const info = surveyEmailBrand(input.brand, input.audience, assetBase(), await this.own(user.tenantId));
    const r = renderSurveyEmail(template, input.kind, info, sampleSurveyEmailValues(info), {
      link: `${assetBase()}/s/sample?uid=test`,
      unsubscribeUrl: `${assetBase()}/api/public/unsubscribe/test`,
    });
    const subject = `[Test] ${r.subject}`;
    const message = await this.prisma.emailMessage.create({
      data: { tenantId: user.tenantId, event: 'test', toEmail: to, subject, text: r.text, html: r.html, state: 'PENDING', attempts: 1 },
    });
    let ok = true;
    let detail: string;
    try {
      const sender = await this.email.sender(user.tenantId);
      await sender.provider.send(
        { to: { email: to }, subject, text: r.text, html: r.html, fromName: sender.fromName, replyTo: sender.replyTo },
        AbortSignal.timeout(25_000),
      );
      detail = `Test email sent to ${to}. Check that inbox (and its spam folder).`;
    } catch (e) {
      ok = false;
      detail = e instanceof EmailError ? e.message : smtpErrorText(e);
    }
    await this.prisma.emailMessage.update({
      where: { id: message.id },
      data: ok ? { state: 'SENT', sentAt: new Date(), lastError: null } : { state: 'FAILED', lastError: detail.slice(0, 300) },
    });
    await this.audit.record(user, 'survey_email.send_test', 'email_settings', user.tenantId, {
      ok,
      to,
      brand: input.brand,
      kind: input.kind,
    });
    return { ok, message: detail };
  }

  // ---- Survey context ---------------------------------------------------------------------------

  /** Brand, templates and survey values for one survey (its live version, else its newest version). */
  async context(tenantId: string, surveyId: string): Promise<SurveyEmailContext | null> {
    const survey = await this.prisma.survey.findFirst({ where: { id: surveyId, tenantId }, select: { name: true, liveVersionId: true } });
    if (!survey) return null;
    const version = survey.liveVersionId
      ? await this.prisma.surveyVersion.findUnique({
          where: { id: survey.liveVersionId },
          select: { definition: true, presentation: true },
        })
      : await this.prisma.surveyVersion.findFirst({
          where: { surveyId },
          orderBy: { version: 'desc' },
          select: { definition: true, presentation: true },
        });
    const pres = (version?.presentation ?? {}) as { experience?: unknown };
    const exp = experienceSchema.safeParse(pres.experience ?? {});
    const e = exp.success ? exp.data : experienceSchema.parse({});
    const brand: SurveyEmailBrand = e.panel;
    const def = (version?.definition ?? {}) as { title?: string };
    const info = surveyEmailBrand(brand, e.audience, assetBase(), await this.own(tenantId));
    return {
      brand,
      info,
      set: await this.saved(tenantId),
      values: { survey_title: def.title || survey.name, minutes: e.minutes, panel_name: info.name, support_email: info.supportEmail },
    };
  }

  /** Whether a survey has a panel brand: then its completion email is the branded one. */
  static branded(ctx: SurveyEmailContext | null): ctx is SurveyEmailContext {
    return !!ctx && ctx.brand !== 'none';
  }

  render(
    ctx: SurveyEmailContext,
    kind: SurveyEmailKind,
    values: SurveyEmailValues,
    links: { link?: string; unsubscribeUrl?: string },
    template = surveyEmailTemplate(ctx.set, ctx.brand, kind),
  ): RenderedSurveyEmail {
    return renderSurveyEmail(template, kind, ctx.info, { ...ctx.values, ...values }, links);
  }

  // ---- Notices to a wave ------------------------------------------------------------------------

  /**
   * Send a notice to the people of a wave: cancelled / new date / closed go to people who have not finished;
   * custom goes to everyone invited; reward goes ONLY to people whose complete was reviewed and accepted, once
   * per response. Queued as notification emails (org mail server, retries, delivery log).
   */
  async notice(user: AuthUser, surveyId: string, waveId: string, body: unknown) {
    if (user.apiKeyId) throw new ForbiddenException('Sign in to the studio to email respondents.');
    const input = parseBody(noticeSchema, body);
    const survey = await this.prisma.survey.findFirst({ where: { id: surveyId, ...this.access.surveys(user) }, select: { id: true } });
    if (!survey) throw new NotFoundException('Survey not found');
    const wave = await this.prisma.distribution.findFirst({ where: { id: waveId, surveyId, tenantId: user.tenantId } });
    if (!wave || wave.channel !== 'EMAIL') throw new NotFoundException('Email wave not found');
    if (input.kind === 'reward' && !input.values.reward) throw new BadRequestException('Enter the reward text (for example "50 points").');
    if (input.kind === 'reschedule' && !input.values.new_date) throw new BadRequestException('Enter the new date.');
    const ctx = (await this.context(user.tenantId, surveyId))!;
    const template = input.kind === 'custom' && input.template ? input.template : surveyEmailTemplate(ctx.set, ctx.brand, input.kind);
    const problems = surveyEmailProblems(template, input.kind);
    if (problems.length) throw new BadRequestException(problems.join(' '));

    const invitations = await this.prisma.invitation.findMany({
      where: { distributionId: wave.id, state: 'SENT' },
      select: { id: true, uid: true, contactId: true },
      take: MAX_NOTICE,
    });
    const uids = invitations.map((i) => i.uid);
    const responses = uids.length
      ? await this.prisma.response.findMany({
          where: { surveyId, uid: { in: uids } },
          select: { id: true, uid: true, status: true, reviewState: true },
        })
      : [];
    const byUid = new Map(responses.map((r) => [r.uid, r]));
    const finished = new Set<string>(FINISHED);
    const pick = invitations.filter((inv) => {
      const r = byUid.get(inv.uid);
      if (input.kind === 'reward') return r?.status === 'COMPLETE' && r.reviewState === 'ACCEPTED';
      if (input.kind === 'custom') return true;
      return !r || !finished.has(r.status);
    });
    const contacts = await this.prisma.contact.findMany({
      where: { id: { in: pick.map((p) => p.contactId) }, unsubscribedAt: null, email: { not: null } },
    });
    const byContact = new Map(contacts.map((c) => [c.id, c]));
    const stamp = Date.now().toString(36);
    const rows: Prisma.EmailMessageCreateManyInput[] = [];
    for (const inv of pick) {
      const c = byContact.get(inv.contactId);
      if (!c?.email) continue;
      const links = { link: personalLink(surveyId, inv.uid, c), unsubscribeUrl: unsubscribeLink(inv.uid) };
      const r = this.render(ctx, input.kind, { ...input.values, first_name: firstName(c.name) }, links, template);
      const once =
        input.kind === 'reward'
          ? `reward:${byUid.get(inv.uid)!.id}`
          : `notice:${input.kind}:${inv.id}:${input.kind === 'custom' ? stamp : ''}`;
      rows.push({
        tenantId: user.tenantId,
        event: `survey_${input.kind}`,
        surveyId,
        toEmail: c.email,
        toName: c.name,
        subject: r.subject,
        text: r.text,
        html: r.html,
        dedupeKey: once,
      });
    }
    const queued = rows.length ? (await createManySkipDuplicates(this.prisma.emailMessage, 'EmailMessage', rows)).count : 0;
    await this.audit.record(user, 'survey_email.notice', 'survey', surveyId, { distributionId: wave.id, kind: input.kind, queued });
    return { queued, skipped: rows.length - queued };
  }
}

function pickTemplate(brand: string, kind: string): { b: SurveyEmailBrand; k: SurveyEmailKind } {
  const b = z.enum(SURVEY_EMAIL_BRANDS).safeParse(brand);
  const k = z.enum(SURVEY_EMAIL_KINDS).safeParse(kind);
  if (!b.success) throw new BadRequestException(`Unknown panel brand "${brand.slice(0, 20)}"`);
  if (!k.success) throw new BadRequestException(`Unknown email kind "${kind.slice(0, 20)}"`);
  return { b: b.data, k: k.data };
}

/** First word of a contact's name, for "Hi Alex,". */
export const firstName = (name: string | null | undefined) => (name ?? '').trim().split(/\s+/)[0] ?? '';

/** Express routes: Settings > Email > Survey emails (admins), and wave notices (survey editors). */
export function surveyEmailsRoutes(r: Router, s: SurveyEmailsService, kit: RouteKit) {
  const admin = (
    handler: string,
    method: 'get' | 'put' | 'post' | 'delete',
    extra: { status?: number; throttle?: { limit: number; ttl: number } } = {},
  ) => ({
    controller: 'SurveyEmailsController',
    handler,
    method,
    roles: ['ADMIN' as const],
    ...extra,
  });
  const human = (u: AuthUser) => {
    if (u.apiKeyId) throw new ForbiddenException('API keys cannot change email templates. Sign in to the studio.');
    return u;
  };
  r.get('/api/survey-emails', ...kit.route(admin('list', 'get'), (req) => s.list(human(req.user as AuthUser))));
  r.put(
    '/api/survey-emails/:brand/:kind',
    ...kit.route(admin('save', 'put'), (req) =>
      s.save(human(req.user as AuthUser), req.params.brand as string, req.params.kind as string, req.body),
    ),
  );
  r.delete(
    '/api/survey-emails/:brand/:kind',
    ...kit.route(admin('reset', 'delete', { status: 200 }), (req) =>
      s.reset(human(req.user as AuthUser), req.params.brand as string, req.params.kind as string),
    ),
  );
  r.post(
    '/api/survey-emails/test',
    ...kit.route(admin('sendTest', 'post', { status: 200, throttle: { limit: 10, ttl: 60_000 } }), (req) =>
      s.sendTest(human(req.user as AuthUser), req.body),
    ),
  );
  r.post(
    '/api/surveys/:id/distributions/:waveId/notice',
    ...kit.route(
      {
        controller: 'SurveyEmailsController',
        handler: 'notice',
        method: 'post',
        status: 200,
        roles: [...CAN_EDIT],
        throttle: { limit: 10, ttl: 60_000 },
      },
      (req) => s.notice(req.user as AuthUser, req.params.id as string, req.params.waveId as string, req.body),
    ),
  );
}
