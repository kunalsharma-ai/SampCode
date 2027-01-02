// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** Sign-in through the company's own OpenID Connect server, and what a new person may do there. See docs/oidc-contract.md. */

/** In the manifest. Left out by an application that cannot be set up for this from the Master Console. */
export const oidcOfferSchema = z.object({
  /** A read scope of the area "settings". */
  readScope: z.string().max(64),
  /** A write scope of the area "settings". */
  writeScope: z.string().max(64),
});

/**
 * What happens when someone without an account signs in.
 * off: nothing is created. approval: a request waits for an admin. create: the account opens at once.
 */
export const NEW_ACCOUNTS = ['off', 'approval', 'create'] as const;
export type NewAccounts = (typeof NEW_ACCOUNTS)[number];

const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n<>"]*$/, 'Leave out quotes, angle brackets and line breaks');
const printable = (max: number) =>
  z
    .string()
    .max(max)
    .regex(/^[\x21-\x7e]*$/, 'Leave out spaces and special characters');
/** Kept as typed, because the server's own issuer has to be exactly the same. */
const issuer = z
  .string()
  .trim()
  .max(300)
  .pipe(z.url({ protocol: /^https?$/, message: 'Enter the full address, starting with https://' }))
  .refine((v) => {
    if (!URL.canParse(v)) return true;
    const u = new URL(v);
    return !u.search && !u.hash && !u.username && !u.password;
  }, 'Enter the address without a password or extra parameters');

/** One "Continue with ..." button. The id is the name of the provider on the OIDC server, such as google. */
export const oidcButtonSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/, 'Use letters, numbers, dots and dashes'),
  name: oneLine(40).min(1, 'Enter a name'),
});
export type OidcButton = z.infer<typeof oidcButtonSchema>;

export const oidcStatusSchema = z
  .object({
    /** Changes whenever the settings change. Sent back with a save, so a newer edit is never overwritten. */
    version: z.string().min(1).max(200),
    /** True only when the sign-in page shows the buttons now. */
    live: z.boolean(),
    enabled: z.boolean(),
    /** saved: entered in a console. server: from the server's own settings file. none: nothing is set up. */
    source: z.enum(['saved', 'server', 'none']),
    /** Why the settings cannot be changed from here, or null when they can. */
    locked: z.string().max(300).nullable().default(null),
    issuer: z.string().max(300).nullable(),
    clientId: z.string().max(200).nullable(),
    /** Whether a client secret is stored. The secret itself, or any part of it, is never sent. */
    hasSecret: z.boolean(),
    buttons: z.array(oidcButtonSchema).max(12),
    /** True when the application reads the buttons from the OIDC server, so they cannot be edited here. */
    buttonsFromServer: z.boolean().default(false),
    newAccounts: z.enum(NEW_ACCOUNTS),
    /** What this application can do for a new person, in its own words. "off" is always among them. */
    newAccountChoices: z
      .array(z.object({ value: z.enum(NEW_ACCOUNTS), label: z.string().min(1).max(120), description: z.string().max(400).default('') }))
      .min(1)
      .max(3),
    /** The addresses to enter on the OIDC server for this application. */
    redirectUris: z.array(z.string().max(500)).min(1).max(10),
    /** The last check with the settings as they are now, or null. */
    lastTest: z.object({ at: z.string().max(40), ok: z.boolean(), message: z.string().max(500) }).nullable(),
    /** The newest sign-ins through the OIDC server, newest first. */
    recent: z
      .array(
        z.object({
          at: z.string().max(40),
          email: z.string().max(254).nullable(),
          button: z.string().max(64).nullable().default(null),
          result: z.enum(['signed-in', 'account-created', 'approval-requested', 'refused']),
          detail: z.string().max(500).nullable().default(null),
        }),
      )
      .max(20)
      .default([]),
  })
  .refine(
    (s) => s.newAccountChoices.some((c) => c.value === 'off') && s.newAccountChoices.some((c) => c.value === s.newAccounts),
    'newAccountChoices must contain "off" and the current choice',
  );
export type OidcStatus = z.infer<typeof oidcStatusSchema>;

export const oidcSettingsSchema = z.object({
  enabled: z.boolean(),
  issuer,
  clientId: printable(200).min(1, 'Enter the client ID'),
  /** Left out to keep the stored secret. That is allowed only while issuer and clientId stay the same. */
  clientSecret: printable(500).min(1, 'Enter the client secret').optional(),
  /** Empty: one button that opens the OIDC server's own sign-in page. */
  buttons: z
    .array(oidcButtonSchema)
    .max(12)
    .refine((b) => new Set(b.map((x) => x.id)).size === b.length, 'A provider is listed twice'),
  newAccounts: z.enum(NEW_ACCOUNTS),
});
export type OidcSettings = z.infer<typeof oidcSettingsSchema>;

export const oidcSaveSchema = z.object({ baseVersion: z.string().min(1).max(200), settings: oidcSettingsSchema });
export const oidcSaveResultSchema = z.object({
  outcome: z.enum(['applied', 'refused', 'conflict']),
  message: z.string().max(1000).optional(),
  /** Messages for single inputs, such as { issuer: "..." }. */
  fields: z.record(z.string().max(64), z.string().max(300)).optional(),
  /** The settings after this request. */
  status: oidcStatusSchema,
});
export type OidcSaveResult = z.infer<typeof oidcSaveResultSchema>;
export const oidcTestResultSchema = z.object({ ok: z.boolean(), message: z.string().min(1).max(500), status: oidcStatusSchema });
export type OidcTestResult = z.infer<typeof oidcTestResultSchema>;

/** A stored secret may only go on being used with the OIDC server and client it was entered for. */
export const needsClientSecret = (
  now: Pick<OidcStatus, 'issuer' | 'clientId'>,
  next: Pick<OidcSettings, 'issuer' | 'clientId' | 'clientSecret'>,
): boolean => !next.clientSecret && (now.issuer !== next.issuer || now.clientId !== next.clientId);
