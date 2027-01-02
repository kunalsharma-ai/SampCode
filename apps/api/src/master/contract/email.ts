// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** An application's own account email: its mail server, a test send and the emails it sends by itself. See docs/email-contract.md. */

/** The automatic email every application with email setup offers: sent once to the contact of each new client account. */
export const CLIENT_INVITATION = 'client.invitation';

const host = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(/^(?=.*[a-z0-9])[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, 'Enter the server name only, such as smtp.example.com');
const port = z.number().int('Enter a port number').min(1, 'Enter a port number').max(65535, 'Enter a port number');
const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n<>"]*$/, 'Leave out quotes, angle brackets and line breaks');
const address = z.string().trim().max(254).pipe(z.email('Enter a full email address'));
const autoKey = z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/);

/** In the manifest. Left out by an application that has no email setup for the Master Console. */
export const emailOfferSchema = z.object({
  /** A read scope of the area "settings". */
  readScope: z.string().max(64),
  /** A write scope of the area "settings". */
  writeScope: z.string().max(64),
});

export const emailStatusSchema = z.object({
  /** Changes whenever the settings change. Sent back with a save, so a newer edit is never overwritten. */
  version: z.string().min(1).max(200),
  /** True only when the application would really send its account email with these settings now. */
  configured: z.boolean(),
  /** saved: entered in a console. server: from the server's own settings file. none: nothing is set up. */
  source: z.enum(['saved', 'server', 'none']),
  /** Why the settings cannot be changed from here, or null when they can. */
  locked: z.string().max(300).nullable().default(null),
  host: z.string().max(253).nullable(),
  port: z.number().int().nullable(),
  security: z.enum(['tls', 'starttls', 'none']).nullable(),
  username: z.string().max(254).nullable(),
  /** Whether a password is stored. The password itself, or any part of it, is never sent. */
  hasPassword: z.boolean(),
  fromName: z.string().max(200).nullable(),
  fromEmail: z.string().max(254).nullable(),
  replyTo: z.string().max(254).nullable(),
  automatic: z
    .array(
      z.object({
        key: autoKey,
        label: z.string().min(1).max(120),
        description: z.string().max(400).default(''),
        enabled: z.boolean(),
        /** True when people cannot get in without this email, so it is always sent. */
        fixed: z.boolean().default(false),
      }),
    )
    .max(20),
  /** The last test with the settings as they are now, or null. */
  lastTest: z.object({ at: z.string().max(40), ok: z.boolean(), message: z.string().max(500) }).nullable(),
  /** The newest automatic emails, newest first. */
  recent: z
    .array(
      z.object({
        at: z.string().max(40),
        label: z.string().max(120),
        to: z.string().max(254),
        status: z.enum(['queued', 'sent', 'failed', 'skipped']),
        detail: z.string().max(500).nullable().default(null),
      }),
    )
    .max(20)
    .default([]),
});
export type EmailStatus = z.infer<typeof emailStatusSchema>;

export const emailSettingsSchema = z.object({
  host,
  port,
  security: z.enum(['tls', 'starttls']),
  username: z
    .string()
    .trim()
    .max(254)
    .regex(/^[^\r\n]*$/, 'Leave out line breaks')
    .nullable(),
  /** Left out to keep the stored password. That is allowed only while host, port, security and username stay the same. */
  password: z
    .string()
    .min(1, 'Enter the password')
    .max(500)
    .regex(/^[^\r\n]*$/, 'Leave out line breaks')
    .optional(),
  fromName: oneLine(100).min(1, 'Enter the sender name'),
  fromEmail: address,
  replyTo: address.nullable(),
  /** The switches, by key. Ones left out stay as they are. */
  automatic: z.record(autoKey, z.boolean()),
});
export type EmailSettings = z.infer<typeof emailSettingsSchema>;

export const emailSaveSchema = z.object({ baseVersion: z.string().min(1).max(200), settings: emailSettingsSchema });
export const emailSaveResultSchema = z.object({
  outcome: z.enum(['applied', 'refused', 'conflict']),
  message: z.string().max(1000).optional(),
  /** Messages for single inputs, such as { host: "..." }. */
  fields: z.record(z.string().max(64), z.string().max(300)).optional(),
  /** The settings after this request. */
  status: emailStatusSchema,
});
export type EmailSaveResult = z.infer<typeof emailSaveResultSchema>;

export const emailTestSchema = z.object({ to: address });
export const emailTestResultSchema = z.object({ ok: z.boolean(), message: z.string().min(1).max(500), status: emailStatusSchema });
export type EmailTestResult = z.infer<typeof emailTestResultSchema>;

/** A stored password may only go on being used with the server and account it was entered for. */
export const needsPassword = (
  now: Pick<EmailStatus, 'host' | 'port' | 'security' | 'username' | 'hasPassword'>,
  next: Omit<EmailSettings, 'automatic'>,
): boolean =>
  !!next.username &&
  !next.password &&
  (!now.hasPassword ||
    now.host?.toLowerCase() !== next.host ||
    now.port !== next.port ||
    now.security !== next.security ||
    now.username !== next.username);
