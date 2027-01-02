/**
 * Settings > Email (ADR 0074): each organization's mail server and its notification emails.
 *
 * - Mail server: SampCode's shared server (super admin > Integrations: SMTP or SendGrid), or the
 *   organization's own SMTP server. The password is sealed with SecretBox and never sent back (only its
 *   last four characters). From name and reply-to apply to both.
 * - Notifications: events (thank-you to the respondent, survey live/hold/closed, quota full, target and
 *   every-N completes) each switched on with recipients and an editable template. When an event happens,
 *   one EmailMessage row per recipient is written; the job worker sends them with retries. The rows are
 *   the delivery log and are deleted after 30 days.
 */
import { lookup } from 'node:dns/promises';
import { z } from 'zod';
import type { EmailMessage, EmailSettings, Prisma } from '@zapx/db';
import { BadRequestException } from '../http/errors';
import { Logger } from '../http/logger';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { parseBody } from '../common/validation';
import { claim, createManySkipDuplicates } from '../common/mongo-compat';
import { isPrivateAddress } from '../common/net-guard';
import { config } from '../config';
import type { AuthUser } from '../auth/auth.types';
import { type SecretBox } from '../platform/secret-box';
import { integration, secretHint, smtpHostProblem, SUPPORT_MAILBOX } from '../platform/integrations';
import { type IntegrationSettingsService } from '../platform/integration-settings.service';
import { allQuestions, type SurveyDefinition } from '@zapx/survey-schema';
import {
  EmailError,
  emailProvider,
  emailService,
  smtpErrorText,
  smtpTransport,
  SmtpProvider,
  type EmailProvider,
} from '../distribution/mailer';
import {
  EMAIL_EVENT_KEYS,
  EMAIL_EVENTS,
  SAMPLE_VALUES,
  STATUS_LABEL,
  eventFor,
  eventSettingSchema,
  isEmail,
  readEventSettings,
  renderEmail,
  unknownPlaceholders,
  type EmailEventKey,
  type EventSetting,
} from './email-events';
import { isOn, mayRun } from '../platform/controls';

export const SMTP_PORTS = ['465', '587', '2525'] as const;
const MAX_ATTEMPTS = 4;
const RETRY_MINUTES = [1, 5, 30];
const LEASE_MS = 120_000;
const BATCH = 25;
const MAX_TEAM_RECIPIENTS = 50;
/** Thank-you emails per organization per hour: stops a flood of fake completes from mailing strangers. */
export const RESPONDENT_EMAILS_PER_HOUR = 500;
export const KEEP_MESSAGES_DAYS = 30;

const smtpSchema = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .superRefine((v, ctx) => {
      const p = smtpHostProblem(v);
      if (p) ctx.addIssue({ code: 'custom', message: `SMTP server ${p}` });
    }),
  port: z.enum(SMTP_PORTS),
  security: z.enum(['ssl', 'starttls']),
  user: z.string().trim().min(1, 'Enter the SMTP user name').max(254),
  /** Empty or left out: keep the saved password. */
  password: z.string().max(300).optional(),
  fromEmail: z.string().trim().toLowerCase().max(254).email('From address is not an email address').nullable().optional().or(z.literal('')),
});

const saveSchema = z.object({
  mode: z.enum(['platform', 'own']),
  smtp: smtpSchema.optional(),
  fromName: z.string().trim().max(100).nullable().optional(),
  replyTo: z.string().trim().toLowerCase().max(254).email('Reply-to is not an email address').nullable().optional().or(z.literal('')),
  events: z.partialRecord(z.enum(EMAIL_EVENT_KEYS), eventSettingSchema).optional(),
});

const testSchema = z.object({ to: z.string().trim().toLowerCase().max(254).email('is not an email address').optional() });

export type EmailStatus = 'connected' | 'untested' | 'failed' | 'incomplete' | 'off';

/**
 * One mail account the organization can send with, wherever it was set up: its own SMTP server (this page)
 * or the shared SMTP / SendGrid accounts (Settings > Integrations). Secrets appear only as their last four
 * characters; the shared accounts' server details only to whoever manages Integrations.
 */
export interface MailAccount {
  id: 'own' | 'shared_smtp' | 'sendgrid' | 'support_mailbox';
  name: string;
  setUpIn: 'Email (SMTP)' | 'Integrations';
  state: EmailStatus | 'standby';
  stateText: string;
  details: Array<{ label: string; value: string }>;
  usedFor: string;
  /** Sends this organization's notification emails now. */
  inUse: boolean;
  /** Where it is changed, when the signed-in member may change it there. */
  editHref: string | null;
}

interface Sender {
  provider: EmailProvider;
  fromName: string | null;
  replyTo: string | null;
}

const hint = (s: string) => (s.length >= 8 ? s.slice(-4) : null);
const dateText = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Resolves an SMTP server name to a public address, so an organization cannot point SampCode at its own network. */
async function publicAddress(host: string): Promise<string> {
  let list: Array<{ address: string }>;
  try {
    list = await lookup(host, { all: true });
  } catch {
    throw new EmailError(`Could not find the SMTP server ${host}. Check the server name.`);
  }
  if (!list.length || list.some((a) => isPrivateAddress(a.address))) throw new EmailError(`${host} is not a public mail server.`);
  return list[0]!.address;
}

export class EmailSettingsService {
  private readonly log = new Logger('Email');
  /** One pooled SMTP connection per organization with its own server, rebuilt when its settings change. */
  private readonly own = new Map<string, { fingerprint: string; provider: SmtpProvider }>();
  private running: Promise<{ sent: number; failed: number; retrying: number }> | null = null;

  /** Set by SurveyEmailsService (ADR 0104): branded completion emails for surveys with a panel brand. */
  surveyEmails?: import('./survey-emails.service').SurveyEmailsService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly box: SecretBox,
    private readonly audit: AuditService,
    private readonly integrations?: IntegrationSettingsService,
  ) {}

  // ---- Settings -------------------------------------------------------------------------------------

  private row(tenantId: string) {
    return this.prisma.emailSettings.findUnique({ where: { tenantId } });
  }

  private ownComplete(s: EmailSettings | null): boolean {
    return !!(s?.smtpHost && s.smtpPort && s.smtpSecurity && s.smtpUser && s.smtpPasswordEnc && (s.fromEmail || isEmail(s.smtpUser)));
  }

  /** The connection status shown at the top of the page. */
  status(s: EmailSettings | null): { state: EmailStatus; message: string } {
    const mode = s?.mode === 'own' ? 'own' : 'platform';
    if (mode === 'platform') {
      const service = emailService();
      if (!service)
        return {
          state: 'off',
          message: "SampCode's shared mail server is not set up yet. Ask your platform administrator, or use your own SMTP server.",
        };
      if (s?.lastTestAt && s.lastTestOk === false && s.lastTestAt >= s.serverChangedAt)
        return { state: 'failed', message: s.lastTestMessage ?? '' };
      return {
        state: 'connected',
        message: `Emails go through SampCode's shared mail server (${service === 'smtp' ? 'SMTP' : 'SendGrid'}).`,
      };
    }
    if (!this.ownComplete(s))
      return { state: 'incomplete', message: 'Fill in the SMTP server, port, user name, password and From address.' };
    const tested = s!.lastTestAt && s!.lastTestAt >= s!.serverChangedAt;
    if (tested && s!.lastTestOk) return { state: 'connected', message: s!.lastTestMessage ?? 'Connected.' };
    if (tested && s!.lastTestOk === false) return { state: 'failed', message: s!.lastTestMessage ?? 'The last test failed.' };
    return { state: 'untested', message: 'Saved. Press "Test connection" or "Send test email" to check it.' };
  }

  /** Whether the member manages Settings > Integrations (and so may see the shared accounts' details). */
  private async managesIntegrations(user: AuthUser): Promise<boolean> {
    if (user.superAdmin) return true;
    if (user.role !== 'ADMIN' || !this.integrations) return false;
    return this.integrations.isOperator(user.tenantId).catch(() => false);
  }

  /** Every mail account, own and shared, with its status and what it sends (Kunal 2026-12-30: one list). */
  accounts(s: EmailSettings | null, manages: boolean): MailAccount[] {
    const mode = s?.mode === 'own' ? 'own' : 'platform';
    const service = emailService();
    const out: MailAccount[] = [];

    const own = this.status(s?.mode === 'own' ? s : s ? { ...s, mode: 'own' } : null);
    const ownSet = !!s?.smtpHost;
    out.push({
      id: 'own',
      name: 'Your own SMTP server',
      setUpIn: 'Email (SMTP)',
      state: !ownSet ? 'off' : own.state,
      stateText: !ownSet
        ? 'Not set up'
        : own.state === 'connected'
          ? 'Connected'
          : own.state === 'failed'
            ? 'Not working'
            : own.state === 'incomplete'
              ? 'Incomplete'
              : 'Not tested yet',
      details: ownSet
        ? [
            { label: 'Server', value: `${s!.smtpHost}:${s!.smtpPort ?? ''} (${s!.smtpSecurity === 'ssl' ? 'SSL/TLS' : 'STARTTLS'})` },
            { label: 'User', value: s!.smtpUser ?? '' },
            { label: 'From', value: s!.fromEmail || s!.smtpUser || '' },
            {
              label: 'Password',
              value: s!.smtpPasswordEnc ? (s!.smtpPasswordHint ? `saved, ends in ${s!.smtpPasswordHint}` : 'saved') : 'not set',
            },
          ]
        : [],
      usedFor:
        mode === 'own' ? "This organization's notification and automation emails." : 'Not used: the shared mail server is selected below.',
      inUse: mode === 'own',
      editHref: '/settings/email',
    });

    const shared = (key: 'smtp' | 'sendgrid') => {
      const eff = integration(key);
      const v = eff.values;
      const on = eff.enabled;
      const standby = key === 'sendgrid' && on && service === 'smtp';
      const details: MailAccount['details'] = [];
      if (eff.switchedOn || on) {
        if (key === 'smtp') {
          if (manages) details.push({ label: 'Server', value: `${v.host}:${v.port} (${v.security === 'ssl' ? 'SSL/TLS' : 'STARTTLS'})` });
          details.push({ label: 'From', value: v.user || 'not set' });
          if (manages)
            details.push({
              label: 'Password',
              value: v.password ? (secretHint(v.password) ? `saved, ends in ${secretHint(v.password)!.slice(1)}` : 'saved') : 'not set',
            });
        } else {
          details.push({ label: 'From', value: v.fromEmail || 'not set' });
          if (manages)
            details.push({
              label: 'API key',
              value: v.apiKey ? (secretHint(v.apiKey) ? `saved, ends in ${secretHint(v.apiKey)!.slice(1)}` : 'saved') : 'not set',
            });
        }
        if (v.fromName) details.push({ label: 'From name', value: v.fromName });
      }
      const inUse = mode === 'platform' && service === key;
      out.push({
        id: key === 'smtp' ? 'shared_smtp' : 'sendgrid',
        name: key === 'smtp' ? "SampCode's shared SMTP server" : "SampCode's shared SendGrid account",
        setUpIn: 'Integrations',
        state: standby ? 'standby' : on ? 'connected' : eff.switchedOn ? 'incomplete' : 'off',
        stateText: standby
          ? 'Standby'
          : on
            ? 'On'
            : eff.switchedOn
              ? `Incomplete${eff.missing.length ? ` (missing ${eff.missing.join(', ')})` : ''}`
              : 'Not set up',
        details,
        usedFor: standby
          ? 'Standby: the shared SMTP server is used while both are on.'
          : on
            ? `Invitations, reminders and "forgot password" emails${inUse ? ", and this organization's notification emails" : ''}.`
            : 'Nothing until it is set up and switched on.',
        inUse,
        editHref: manages ? '/settings/integrations' : null,
      });
    };
    shared('smtp');
    shared('sendgrid');

    // The support mailbox (ADR 0087): SampCode's own support address, the same for every organization.
    const box = integration('support_mailbox');
    const bv = box.values;
    const boxDetails: MailAccount['details'] = [{ label: 'Address', value: bv.user || SUPPORT_MAILBOX }];
    if (manages && (box.switchedOn || box.enabled)) {
      boxDetails.unshift({ label: 'Server', value: `${bv.host}:${bv.port} (${bv.security === 'ssl' ? 'SSL/TLS' : 'STARTTLS'})` });
      boxDetails.push({
        label: 'Password',
        value: bv.password ? (secretHint(bv.password) ? `saved, ends in ${secretHint(bv.password)!.slice(1)}` : 'saved') : 'not set',
      });
    }
    out.push({
      id: 'support_mailbox',
      name: `SampCode support mailbox (${bv.user || SUPPORT_MAILBOX})`,
      setUpIn: 'Integrations',
      state: box.enabled ? 'connected' : box.switchedOn ? 'incomplete' : 'off',
      stateText: box.enabled
        ? 'On'
        : box.switchedOn
          ? `Incomplete${box.missing.length ? ` (missing ${box.missing.join(', ')})` : ''}`
          : 'Not set up',
      details: boxDetails,
      usedFor: box.enabled
        ? 'Support tickets to the support address, and support emails to members: ticket received, status updates and chat replies.'
        : 'Nothing yet: support emails use the platform mail server until it is set up.',
      inUse: false,
      editHref: manages ? '/settings/integrations' : null,
    });
    return out;
  }

  private async present(user: AuthUser, s: EmailSettings | null) {
    return { ...this.view(s), accounts: this.accounts(s, await this.managesIntegrations(user)) };
  }

  private view(s: EmailSettings | null) {
    const events = readEventSettings(s?.notifications);
    const platformService = emailService();
    const platformFrom =
      platformService === 'smtp'
        ? (integration('smtp').values.user ?? null)
        : platformService === 'sendgrid'
          ? (integration('sendgrid').values.fromEmail ?? null)
          : null;
    return {
      mode: s?.mode === 'own' ? 'own' : 'platform',
      smtp: {
        host: s?.smtpHost ?? '',
        port: s?.smtpPort ? String(s.smtpPort) : '465',
        security: s?.smtpSecurity ?? 'ssl',
        user: s?.smtpUser ?? '',
        passwordSet: !!s?.smtpPasswordEnc,
        passwordHint: s?.smtpPasswordHint ?? null,
        fromEmail: s?.fromEmail ?? '',
      },
      fromName: s?.fromName ?? '',
      replyTo: s?.replyTo ?? '',
      platform: { service: platformService, fromEmail: platformFrom },
      status: this.status(s),
      lastTest: s?.lastTestAt ? { ok: !!s.lastTestOk, message: s.lastTestMessage ?? '', at: s.lastTestAt.toISOString() } : null,
      updatedAt: s?.updatedAt?.toISOString() ?? null,
      events: EMAIL_EVENT_KEYS.map((k) => ({
        key: k,
        label: EMAIL_EVENTS[k].label,
        description: EMAIL_EVENTS[k].description,
        audience: EMAIL_EVENTS[k].audience,
        placeholders: EMAIL_EVENTS[k].placeholders,
        defaultSubject: EMAIL_EVENTS[k].subject,
        defaultBody: EMAIL_EVENTS[k].body,
        setting: events[k],
      })),
      sampleValues: SAMPLE_VALUES,
      ports: SMTP_PORTS,
      respondentEmailsPerHour: RESPONDENT_EMAILS_PER_HOUR,
    };
  }

  async get(user: AuthUser) {
    await this.integrations?.refresh();
    return this.present(user, await this.row(user.tenantId));
  }

  async save(user: AuthUser, body: unknown) {
    const input = parseBody(saveSchema, body);
    const before = await this.row(user.tenantId);
    const data: Prisma.EmailSettingsUncheckedCreateInput = { tenantId: user.tenantId, mode: input.mode, updatedById: user.id };
    if (input.fromName !== undefined) data.fromName = input.fromName || null;
    if (input.replyTo !== undefined) data.replyTo = input.replyTo || null;
    if (input.smtp) {
      const s = input.smtp;
      if ((s.port === '465') !== (s.security === 'ssl'))
        throw new BadRequestException('Use port 465 with SSL/TLS, or port 587 or 2525 with STARTTLS.');
      if (!s.fromEmail && !isEmail(s.user))
        throw new BadRequestException('Enter the From address: the SMTP user name is not an email address.');
      Object.assign(data, {
        smtpHost: s.host,
        smtpPort: Number(s.port),
        smtpSecurity: s.security,
        smtpUser: s.user,
        fromEmail: s.fromEmail || null,
      });
      if (s.password) {
        data.smtpPasswordEnc = this.box.seal(s.password);
        data.smtpPasswordHint = hint(s.password);
      }
    }
    const server = (r: Record<string, unknown>) =>
      JSON.stringify(['mode', 'smtpHost', 'smtpPort', 'smtpSecurity', 'smtpUser', 'fromEmail'].map((k) => r[k] ?? null));
    if (!before || server(before) !== server({ ...before, ...data }) || data.smtpPasswordEnc) data.serverChangedAt = new Date();
    if (input.mode === 'own' && !input.smtp && !before?.smtpHost) throw new BadRequestException('Fill in your SMTP server.');
    if (input.mode === 'own' && !data.smtpPasswordEnc && !before?.smtpPasswordEnc)
      throw new BadRequestException('Enter the SMTP password.');
    if (input.events) {
      const current = readEventSettings(before?.notifications);
      for (const [k, v] of Object.entries(input.events) as Array<[EmailEventKey, EventSetting]>) {
        const bad = [...new Set([...unknownPlaceholders(k, v.subject), ...unknownPlaceholders(k, v.body)])];
        if (bad.length)
          throw new BadRequestException(
            `"${EMAIL_EVENTS[k].label}": unknown placeholder ${bad.map((b) => (b.startsWith('{{') ? b : `{{${b}}}`)).join(', ')}. You can use ${EMAIL_EVENTS[k].placeholders.map((p) => `{{${p}}}`).join(', ')}.`,
          );
        // Templates equal to the default are stored empty, so a later better default reaches them.
        current[k] = {
          ...v,
          subject: v.subject.trim() === EMAIL_EVENTS[k].subject ? '' : v.subject,
          body: v.body.trim() === EMAIL_EVENTS[k].body ? '' : v.body,
        };
      }
      data.notifications = current as unknown as Prisma.InputJsonValue;
    }
    const { tenantId: _t, ...update } = data;
    const saved = await this.prisma.emailSettings.upsert({ where: { tenantId: user.tenantId }, create: data, update });
    await this.audit.record(user, 'email_settings.save', 'email_settings', saved.id, {
      mode: saved.mode,
      smtpHost: saved.smtpHost,
      smtpUser: saved.smtpUser,
      passwordChanged: !!input.smtp?.password,
      events: EMAIL_EVENT_KEYS.filter((k) => readEventSettings(saved.notifications)[k].enabled),
    });
    return this.present(user, saved);
  }

  /** Forgets the organization's own server (password included) and goes back to the shared one. */
  async resetServer(user: AuthUser) {
    const before = await this.row(user.tenantId);
    if (!before) return this.present(user, null);
    const saved = await this.prisma.emailSettings.update({
      where: { tenantId: user.tenantId },
      data: {
        mode: 'platform',
        smtpHost: null,
        smtpPort: null,
        smtpSecurity: null,
        smtpUser: null,
        smtpPasswordEnc: null,
        smtpPasswordHint: null,
        fromEmail: null,
        lastTestAt: null,
        lastTestOk: null,
        lastTestMessage: null,
        serverChangedAt: new Date(),
        updatedById: user.id,
      },
    });
    this.closeOwn(user.tenantId);
    await this.audit.record(user, 'email_settings.reset_server', 'email_settings', saved.id);
    return this.present(user, saved);
  }

  private async recordTest(tenantId: string, ok: boolean, message: string) {
    const test = { lastTestOk: ok, lastTestMessage: message.slice(0, 500), lastTestAt: new Date() };
    await this.prisma.emailSettings.upsert({ where: { tenantId }, create: { tenantId, ...test }, update: test });
  }

  /** Connects and signs in to the organization's own server; nothing is sent. */
  async testConnection(user: AuthUser) {
    const s = await this.row(user.tenantId);
    let result: { ok: boolean; message: string };
    if (s?.mode !== 'own') {
      const service = emailService();
      result = service
        ? {
            ok: true,
            message: `SampCode's shared mail server (${service === 'smtp' ? 'SMTP' : 'SendGrid'}) is on. Send a test email to check delivery.`,
          }
        : { ok: false, message: "SampCode's shared mail server is not set up yet." };
    } else if (!this.ownComplete(s)) {
      result = { ok: false, message: this.status(s).message };
    } else {
      const settings = await this.ownSettings(s).catch((e: Error) => e);
      if (settings instanceof Error) result = { ok: false, message: settings.message };
      else {
        const transport = smtpTransport(settings);
        try {
          await transport.verify();
          result = {
            ok: true,
            message: `Connected to ${s.smtpHost}:${s.smtpPort} (${s.smtpSecurity === 'ssl' ? 'SSL/TLS' : 'STARTTLS'}) and signed in as ${s.smtpUser}.`,
          };
        } catch (e) {
          result = { ok: false, message: smtpErrorText(e) };
        } finally {
          transport.close();
        }
      }
    }
    await this.recordTest(user.tenantId, result.ok, result.message);
    await this.audit.record(user, 'email_settings.test', 'email_settings', s?.id ?? user.tenantId, { ok: result.ok });
    return { ...result, testedAt: new Date().toISOString(), status: this.status(await this.row(user.tenantId)) };
  }

  /** Sends a test email now (to the signed-in member unless another address is given) and logs it. */
  async sendTest(user: AuthUser, body: unknown) {
    const input = parseBody(testSchema, body ?? {});
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { email: true, name: true } });
    const to = input.to ?? me?.email;
    if (!to) throw new BadRequestException('Enter an address to send the test email to.');
    const s = await this.row(user.tenantId);
    const tenant = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } });
    const subject = `Test email from ${tenant?.name ?? 'SampCode'}`;
    const text = `This is a test email from SampCode (Settings > Email).\n\nIf you can read this, ${tenant?.name ?? 'your organization'}'s survey notifications and acknowledgement emails will be delivered.\n\nSent by ${me?.name ?? 'an administrator'} on ${dateText(new Date())}.`;
    const message = await this.prisma.emailMessage.create({
      data: {
        tenantId: user.tenantId,
        event: 'test',
        toEmail: to,
        subject,
        text,
        state: 'PENDING',
        attempts: 1,
        nextAttemptAt: new Date(Date.now() + LEASE_MS),
      },
    });
    let ok = true;
    let detail: string;
    try {
      const sender = await this.sender(user.tenantId, s);
      await sender.provider.send(
        { to: { email: to }, subject, text, fromName: sender.fromName, replyTo: sender.replyTo },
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
    await this.recordTest(user.tenantId, ok, detail);
    await this.audit.record(user, 'email_settings.send_test', 'email_settings', s?.id ?? user.tenantId, { ok, to });
    return { ok, message: detail, testedAt: new Date().toISOString(), status: this.status(await this.row(user.tenantId)) };
  }

  /** The newest emails (delivery log), without their text. */
  async messages(user: AuthUser) {
    return this.prisma.emailMessage.findMany({
      where: { tenantId: user.tenantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        event: true,
        surveyId: true,
        toEmail: true,
        subject: true,
        state: true,
        attempts: true,
        lastError: true,
        sentAt: true,
        createdAt: true,
      },
    });
  }

  /** Sends a failed email again. */
  async resend(user: AuthUser, id: string) {
    const r = await this.prisma.emailMessage.updateMany({
      where: { id, tenantId: user.tenantId, state: 'FAILED', event: { not: 'test' } },
      data: { state: 'PENDING', attempts: 0, nextAttemptAt: new Date(), lastError: null },
    });
    if (!r.count) throw new BadRequestException('Only a failed notification email can be sent again.');
    await this.audit.record(user, 'email_settings.resend', 'email_message', id);
    return { ok: true };
  }

  // ---- Sending --------------------------------------------------------------------------------------

  private async ownSettings(s: EmailSettings) {
    const test = config().SMTP_TEST_ENDPOINT;
    const pass = this.box.open(s.smtpPasswordEnc!);
    const base = {
      port: s.smtpPort!,
      secure: s.smtpSecurity === 'ssl',
      user: s.smtpUser!,
      pass,
      fromName: s.fromName || 'SampCode surveys',
      fromEmail: s.fromEmail || s.smtpUser!,
    };
    if (test) {
      // Tests: the local stand-in plays the organization's server (plain SMTP on 127.0.0.1).
      const u = new URL(test);
      return { ...base, host: u.hostname, port: Number(u.port), secure: false, testServer: true };
    }
    return { ...base, host: s.smtpHost!, address: await publicAddress(s.smtpHost!) };
  }

  private closeOwn(tenantId: string) {
    this.own.get(tenantId)?.provider.close();
    this.own.delete(tenantId);
  }

  /** How this organization's emails are sent now. Throws EmailError with the reason when they cannot be. */
  async sender(tenantId: string, row?: EmailSettings | null): Promise<Sender> {
    const s = row === undefined ? await this.row(tenantId) : row;
    const extras = { fromName: s?.fromName || null, replyTo: s?.replyTo || null };
    if (s?.mode === 'own') {
      if (!this.ownComplete(s)) throw new EmailError('Your own SMTP server is not completely set up (Settings > Email).');
      const fingerprint = `${s.serverChangedAt.getTime()}|${s.fromName ?? ''}|${config().SMTP_TEST_ENDPOINT ?? ''}`;
      const cached = this.own.get(tenantId);
      if (cached?.fingerprint === fingerprint) return { provider: cached.provider, ...extras };
      this.closeOwn(tenantId);
      let settings;
      try {
        settings = await this.ownSettings(s);
      } catch (e) {
        if (e instanceof EmailError) throw e;
        throw new EmailError('The SMTP password cannot be decrypted (was SECRETS_KEY changed?). Enter it again in Settings > Email.');
      }
      const provider = new SmtpProvider(settings);
      if (this.own.size >= 200) {
        const [oldest] = this.own.keys();
        if (oldest) this.closeOwn(oldest);
      }
      this.own.set(tenantId, { fingerprint, provider });
      return { provider, ...extras };
    }
    const provider = emailProvider();
    if (!provider) throw new EmailError("SampCode's shared mail server is not set up yet (super admin > Integrations).");
    return { provider, ...extras };
  }

  /** Called for every platform event (WebhookService.emit). Never throws. */
  async enqueue(tenantId: string, event: string, data: Record<string, unknown>): Promise<number> {
    try {
      const key = eventFor(event, data);
      // Not kept for later: nobody wants old notices all at once when they are switched on again (ADR 0109).
      if (!key || !isOn('notifications')) return 0;
      const s = await this.row(tenantId);
      if (!s) return 0;
      const settings = readEventSettings(s.notifications);
      const surveyId = typeof data.surveyId === 'string' ? data.surveyId : null;
      if (!surveyId) return 0;
      if (key === 'response_complete') {
        const on = (['respondent_complete', 'target_reached', 'completes_milestone'] as const).filter((k) => settings[k].enabled);
        if (!on.length) return 0;
        return this.responseComplete(tenantId, surveyId, data, settings, on);
      }
      if (!settings[key].enabled) return 0;
      const ctx = await this.context(tenantId, surveyId);
      if (!ctx) return 0;
      const values: Record<string, string | number | null> = { ...ctx.values };
      if (typeof data.to === 'string') values.status = STATUS_LABEL[data.to] ?? data.to;
      if (key === 'survey_live') values.status = 'Live';
      if (key === 'survey_closed') values.completes = await this.completes(tenantId, surveyId);
      if (key === 'quota_full') {
        values['quota.label'] = typeof data.label === 'string' ? data.label : '';
        values['quota.target'] = typeof data.target === 'number' ? data.target : '';
      }
      return this.toTeam(tenantId, key, settings[key], ctx.projectId, surveyId, values, null);
    } catch (e) {
      this.log.error(`Could not queue notification emails for ${event}: ${(e as Error).message}`);
      return 0;
    }
  }

  private completes(tenantId: string, surveyId: string) {
    return this.prisma.response.count({
      where: { tenantId, surveyId, isTest: false, status: 'COMPLETE', reviewState: { not: 'REJECTED' } },
    });
  }

  private async context(tenantId: string, surveyId: string) {
    const survey = await this.prisma.survey.findFirst({
      where: { id: surveyId, tenantId },
      select: { id: true, name: true, projectId: true, targetCompletes: true, project: { select: { name: true } } },
    });
    if (!survey) return null;
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
    return {
      projectId: survey.projectId,
      target: survey.targetCompletes,
      values: {
        'organization.name': tenant?.name ?? '',
        'survey.title': survey.name,
        'survey.id': survey.id,
        'survey.url': `${config().STUDIO_URL.replace(/\/$/, '')}/surveys/${survey.id}`,
        'project.name': survey.project.name,
        date: dateText(new Date()),
      } as Record<string, string | number | null>,
    };
  }

  private async responseComplete(
    tenantId: string,
    surveyId: string,
    data: Record<string, unknown>,
    settings: Record<EmailEventKey, EventSetting>,
    on: Array<'respondent_complete' | 'target_reached' | 'completes_milestone'>,
  ): Promise<number> {
    const ctx = await this.context(tenantId, surveyId);
    if (!ctx) return 0;
    let queued = 0;
    if (on.includes('respondent_complete') && typeof data.responseId === 'string')
      queued += await this.thankYou(tenantId, surveyId, data.responseId, settings.respondent_complete, ctx.values);
    if (on.includes('target_reached') || on.includes('completes_milestone')) {
      const n = await this.completes(tenantId, surveyId);
      const values = { ...ctx.values, completes: n };
      if (on.includes('target_reached') && ctx.target && n >= ctx.target)
        queued += await this.toTeam(
          tenantId,
          'target_reached',
          settings.target_reached,
          ctx.projectId,
          surveyId,
          { ...values, target: ctx.target },
          `target:${surveyId}`,
        );
      const every = settings.completes_milestone.every;
      if (on.includes('completes_milestone') && n >= every)
        queued += await this.toTeam(
          tenantId,
          'completes_milestone',
          settings.completes_milestone,
          ctx.projectId,
          surveyId,
          values,
          `milestone:${surveyId}:${Math.floor(n / every) * every}`,
        );
    }
    return queued;
  }

  /** The respondent's address: their answer to the first email question, else the link's "email" variable. */
  static respondentEmail(def: SurveyDefinition | null, answers: unknown, entryParams: unknown): string | null {
    const a = answers && typeof answers === 'object' ? (answers as Record<string, unknown>) : {};
    if (def)
      for (const q of allQuestions(def))
        if (q.type === 'open' && q.format === 'email' && isEmail(a[q.id])) return (a[q.id] as string).trim().toLowerCase();
    const p = entryParams && typeof entryParams === 'object' ? (entryParams as Record<string, unknown>) : {};
    return isEmail(p.email) ? p.email.trim().toLowerCase() : null;
  }

  private async thankYou(
    tenantId: string,
    surveyId: string,
    responseId: string,
    setting: EventSetting,
    values: Record<string, string | number | null>,
  ) {
    const r = await this.prisma.response.findFirst({
      where: { id: responseId, tenantId, surveyId },
      select: { uid: true, answers: true, entryParams: true, version: { select: { definition: true } } },
    });
    if (!r) return 0;
    const to = EmailSettingsService.respondentEmail((r.version?.definition ?? null) as SurveyDefinition | null, r.answers, r.entryParams);
    if (!to) return 0;
    const lastHour = await this.prisma.emailMessage.count({
      where: { tenantId, event: 'respondent_complete', createdAt: { gte: new Date(Date.now() - 3_600_000) } },
    });
    if (lastHour >= RESPONDENT_EMAILS_PER_HOUR) {
      this.log.warn(`Thank-you email skipped for ${tenantId}: ${RESPONDENT_EMAILS_PER_HOUR} sent in the last hour`);
      return 0;
    }
    // A survey with a panel brand sends the panel's branded completion email (ADR 0104); others keep this event's text.
    const ctx = this.surveyEmails ? await this.surveyEmails.context(tenantId, surveyId) : null;
    const branded = ctx && ctx.brand !== 'none' ? this.surveyEmails!.render(ctx, 'completion', {}, {}) : null;
    const { subject, text } = branded ?? renderEmail('respondent_complete', setting, { ...values, 'respondent.id': r.uid });
    return (
      await createManySkipDuplicates(this.prisma.emailMessage, 'EmailMessage', [
        {
          tenantId,
          event: 'respondent_complete',
          surveyId,
          toEmail: to,
          subject,
          text,
          ...(branded ? { html: branded.html } : {}),
          dedupeKey: `respondent:${responseId}`,
        },
      ])
    ).count;
  }

  private async toTeam(
    tenantId: string,
    key: EmailEventKey,
    setting: EventSetting,
    projectId: string,
    surveyId: string,
    values: Record<string, string | number | null>,
    dedupe: string | null,
  ): Promise<number> {
    const active = { tenantId, disabledAt: null };
    const select = { email: true, name: true } as const;
    const people: Array<{ email: string; name: string | null }> = [];
    if (setting.team)
      people.push(
        ...(await this.prisma.user.findMany({
          where: {
            ...active,
            role: { in: ['ADMIN', 'PROGRAMMER', 'VIEWER'] },
            // Viewers (ADR 0080, ADR 0085) only count for the surveys ticked for them, never for the rest of the project.
            OR: [
              { role: 'ADMIN' },
              { projectScope: 'ALL', role: { not: 'VIEWER' } },
              { role: { not: 'VIEWER' }, projects: { some: { projectId } } },
              { role: 'VIEWER', viewerSurveys: { some: { surveyId } } },
            ],
          },
          select,
          take: MAX_TEAM_RECIPIENTS,
        })),
      );
    if (setting.admins)
      people.push(...(await this.prisma.user.findMany({ where: { ...active, role: 'ADMIN' }, select, take: MAX_TEAM_RECIPIENTS })));
    people.push(...setting.extra.map((email) => ({ email, name: null })));
    const seen = new Set<string>();
    const to = people.filter((p) => {
      const e = p.email.toLowerCase();
      if (!isEmail(e) || seen.has(e)) return false;
      seen.add(e);
      return true;
    });
    if (!to.length) return 0;
    const { subject, text } = renderEmail(key, setting, values);
    const rows = to.slice(0, MAX_TEAM_RECIPIENTS).map((p) => ({
      tenantId,
      event: key,
      surveyId,
      toEmail: p.email.toLowerCase(),
      toName: p.name,
      subject,
      text,
      dedupeKey: dedupe ? `${dedupe}:${p.email.toLowerCase()}` : null,
    }));
    return (await createManySkipDuplicates(this.prisma.emailMessage, 'EmailMessage', rows)).count;
  }

  /** One pass of the sender (job worker). Concurrent calls share the pass in progress. */
  deliverDue(): Promise<{ sent: number; failed: number; retrying: number }> {
    if (!this.running)
      this.running = this.pass().finally(() => {
        this.running = null;
      });
    return this.running;
  }

  private async pass() {
    const out = { sent: 0, failed: 0, retrying: 0 };
    const senders = new Map<string, Sender | EmailError>();
    const open = () => mayRun() && isOn('notifications');
    for (let round = 0; round < 4 && open(); round++) {
      const now = new Date();
      const ids = await claim(
        this.prisma.emailMessage,
        { state: 'PENDING', nextAttemptAt: { lte: now } },
        { nextAttemptAt: 'asc' },
        BATCH,
        {
          nextAttemptAt: new Date(now.getTime() + LEASE_MS),
        },
      );
      if (!ids.length) break;
      for (const m of await this.prisma.emailMessage.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: 'asc' } })) {
        if (!senders.has(m.tenantId))
          senders.set(
            m.tenantId,
            await this.sender(m.tenantId).catch((e: unknown) => (e instanceof EmailError ? e : new EmailError(String(e)))),
          );
        if (!open()) return out;
        out[await this.deliver(m, senders.get(m.tenantId)!)]++;
      }
    }
    return out;
  }

  private async deliver(m: EmailMessage, sender: Sender | EmailError): Promise<'sent' | 'failed' | 'retrying'> {
    const attempts = m.attempts + 1;
    let error: string;
    if (sender instanceof EmailError) error = sender.message;
    else {
      try {
        await sender.provider.send(
          {
            to: { email: m.toEmail, name: m.toName },
            subject: m.subject,
            text: m.text,
            ...(m.html ? { html: m.html } : {}),
            fromName: sender.fromName,
            replyTo: sender.replyTo,
          },
          AbortSignal.timeout(25_000),
        );
        await this.prisma.emailMessage.update({
          where: { id: m.id },
          data: { state: 'SENT', attempts, sentAt: new Date(), lastError: null },
        });
        return 'sent';
      } catch (e) {
        error = e instanceof EmailError ? e.message : smtpErrorText(e);
      }
    }
    const retry = attempts < MAX_ATTEMPTS;
    await this.prisma.emailMessage.update({
      where: { id: m.id },
      data: {
        state: retry ? 'PENDING' : 'FAILED',
        attempts,
        lastError: error.slice(0, 300),
        nextAttemptAt: new Date(Date.now() + (RETRY_MINUTES[attempts - 1] ?? 30) * 60_000),
      },
    });
    return retry ? 'retrying' : 'failed';
  }

  /** Housekeeping: the delivery log keeps 30 days. */
  async prune(now = new Date()) {
    return this.prisma.emailMessage.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - KEEP_MESSAGES_DAYS * 86_400_000) } } });
  }

  async onModuleDestroy() {
    await this.running?.catch(() => undefined);
    for (const t of [...this.own.keys()]) this.closeOwn(t);
  }
}
