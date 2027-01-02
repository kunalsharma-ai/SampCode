import { z } from 'zod';
import type { AuthUser } from '../auth/auth.types';
import { type AuditService } from '../common/audit.service';
import { type PrismaService } from '../common/prisma.service';
import { emailProvider, emailService, plainMailError } from '../distribution/mailer';
import { HttpException } from '../http/errors';
import { type ClientInvitationService } from './client-invitation.service';
import { type IntegrationSettingsService } from './integration-settings.service';
import { integration, smtpHostProblem, storedIntegration } from './integrations';

export const CLIENT_INVITATION = 'client.invitation';
const TEST_TIMEOUT_MS = 15_000;
const ROW = { id: 'console' };

const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n<>"]*$/, 'Leave out quotes, angle brackets and line breaks');
const address = z.string().trim().max(254).pipe(z.email('Enter a full email address'));
const automatic = z.record(z.string().max(64), z.boolean());

/** The shapes of the Master Console's email contract; SampCode's own Console uses the same ones. */
export const emailSaveSchema = z.object({
  baseVersion: z.string().min(1).max(200),
  settings: z.object({
    host: z.string().trim().toLowerCase().min(1, 'Enter the server name').max(253),
    port: z.number().int(),
    security: z.enum(['tls', 'starttls']),
    username: z.string().trim().max(254).nullable(),
    password: z
      .string()
      .min(1, 'Enter the password')
      .max(300)
      .regex(/^[^\r\n]*$/, 'Leave out line breaks')
      .optional(),
    fromName: oneLine(100).min(1, 'Enter the sender name'),
    fromEmail: address,
    replyTo: address.nullable(),
    automatic,
  }),
});
export const emailSwitchSchema = z.object({ automatic });
export const emailTestSchema = z.object({ to: address });

/**
 * SampCode's own account email (ADR 0106), for its Console and for the Master Console. The settings are the shared
 * "smtp" integration that the Super admin pages show too, so there is one place. Mail servers that organizations set up
 * for themselves (ADR 0074) are not touched.
 */
export class PlatformEmailService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly integrations: IntegrationSettingsService,
    private readonly invitations: ClientInvitationService,
  ) {}

  async status() {
    await this.integrations.refresh();
    const [settings, recent] = await Promise.all([this.prisma.consoleSettings.findUnique({ where: ROW }), this.invitations.recent()]);
    const row = storedIntegration('smtp');
    const { values: v } = integration('smtp');
    const on = settings?.clientInvitation ?? true;
    // SendGrid may carry the account email instead; then there is no mail server to show.
    const grid = !row && emailService() === 'sendgrid' ? integration('sendgrid').values : null;
    return {
      version: `${row?.updatedAt.getTime() ?? 0}-${on ? 1 : 0}`,
      configured: !!emailProvider(),
      source: row || grid ? ('saved' as const) : ('none' as const),
      locked: null,
      host: row ? v.host! : null,
      port: row ? Number(v.port) : null,
      security: row ? (v.security === 'ssl' ? ('tls' as const) : ('starttls' as const)) : null,
      username: (row && v.user) || null,
      hasPassword: !!row && !!v.password,
      fromName: (grid ? grid.fromName : row && v.fromName) || null,
      fromEmail: (grid ? grid.fromEmail : row && (v.fromEmail || v.user)) || null,
      replyTo: (row && v.replyTo) || null,
      automatic: [
        {
          key: CLIENT_INVITATION,
          label: 'Invitation to a new client',
          description:
            'One email to the first administrator of each new organization, with the link to sign in. Existing clients are never mailed.',
          enabled: on,
          fixed: false,
        },
      ],
      lastTest: settings?.mailTestAt
        ? { at: settings.mailTestAt.toISOString(), ok: !!settings.mailTestOk, message: settings.mailTestMessage ?? '' }
        : null,
      recent,
    };
  }

  async save(actor: AuthUser, { baseVersion, settings: s }: z.infer<typeof emailSaveSchema>) {
    const now = await this.status();
    const answer = async (outcome: 'applied' | 'refused' | 'conflict', message?: string, fields?: Record<string, string>) => ({
      outcome,
      ...(message ? { message } : {}),
      ...(fields ? { fields } : {}),
      status: await this.status(),
    });
    const changed = 'Someone else changed the email settings. Look at the new ones and try again.';
    if (baseVersion !== now.version) return answer('conflict', changed);

    const fields: Record<string, string> = {};
    const host = smtpHostProblem(s.host);
    if (host) fields.host = `The server name ${host}`;
    if (s.port !== (s.security === 'tls' ? 465 : 587))
      fields.port = s.security === 'tls' ? 'Use port 465 with TLS' : 'Use port 587 with STARTTLS';
    if (!z.email().safeParse(s.username).success) fields.username = 'SampCode signs in with a mailbox: enter its full email address';
    const sameAccount = now.host === s.host && now.port === s.port && now.security === s.security && now.username === s.username;
    // A stored password may only go on being used with the server and account it was entered for.
    if (!s.password?.trim() && !(now.hasPassword && sameAccount))
      fields.password = now.hasPassword ? 'Enter the password again, because the server or the account changed' : 'Enter the password';
    if (Object.keys(fields).length) return answer('refused', 'Some values cannot be used', fields);

    try {
      await this.integrations.save(actor, 'smtp', {
        enabled: true,
        ifUnchangedSince: storedIntegration('smtp')?.updatedAt ?? null,
        values: {
          host: s.host,
          port: String(s.port),
          security: s.security === 'tls' ? 'ssl' : 'starttls',
          user: s.username!,
          password: s.password,
          fromName: s.fromName,
          fromEmail: s.fromEmail === s.username ? '' : s.fromEmail,
          replyTo: s.replyTo ?? '',
        },
      });
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      return e.getStatus() === 409 ? answer('conflict', changed) : answer('refused', e.message);
    }
    await this.switch(actor, s.automatic);
    return answer('applied');
  }

  /** Switches automatic emails on or off. Keys that are not known, or not given, change nothing. */
  async switch(actor: AuthUser, switches: Record<string, boolean>) {
    const next = switches[CLIENT_INVITATION];
    if (next === undefined || next === (await this.invitations.enabled())) return;
    await this.prisma.consoleSettings.upsert({
      where: ROW,
      create: { ...ROW, clientInvitation: next },
      update: { clientInvitation: next },
    });
    await this.audit.record(actor, 'platform.automatic_email_switched', 'integration', CLIENT_INVITATION, { enabled: next });
  }

  /** One real, short email with the saved settings. */
  async test(actor: AuthUser, to: string) {
    await this.integrations.refresh();
    const provider = emailProvider();
    let ok = false;
    let message = 'Email is not set up yet';
    if (provider) {
      const server = provider.name === 'smtp' ? integration('smtp').values.host! : 'SendGrid';
      try {
        await provider.send(
          {
            to: { email: to },
            subject: 'Test email from SampCode',
            text: 'This is a test. SampCode can send email with its current settings. You do not need to do anything.',
          },
          AbortSignal.timeout(TEST_TIMEOUT_MS),
        );
        [ok, message] = [true, `Accepted by ${server}`];
      } catch (e) {
        message = plainMailError(e);
      }
      const result = { mailTestAt: new Date(), mailTestOk: ok, mailTestMessage: message };
      await this.prisma.consoleSettings.upsert({ where: ROW, create: { ...ROW, ...result }, update: result });
    }
    await this.audit.record(actor, 'platform.test_email_sent', 'integration', 'smtp', { ok, message, to });
    return { ok, message, status: await this.status() };
  }
}
