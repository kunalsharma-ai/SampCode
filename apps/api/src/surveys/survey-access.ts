/**
 * Public link settings of a survey (stored in `Survey.access`).
 *
 * Every survey has a permanent public URL, `<runtime>/s/<survey id>`, and optionally a custom one,
 * `<runtime>/s/<slug>`. Neither changes when the survey is edited, saved, republished, paused or
 * reopened. Whether the URL lets people in is decided here:
 *
 * - `open`: anyone with the link can answer (each visitor gets their own anonymous respondent id).
 *   Off: only vendor links and test links work, as before (existing surveys keep their behaviour).
 * - `password`: visitors of the open link must type it first (kept as a scrypt hash).
 * - `startsAt` / `endsAt`: the link (and vendor links) only accept new respondents in this window.
 * - `responseLimit`: stop accepting new respondents after this many completes.
 * - `onePerDevice`: a device that already finished the survey through the open link is turned away.
 * - `completeRedirectUrl`: where open-link respondents go after completing (http/https only).
 */
import { randomBytes, scryptSync, timingSafeEqual, createHmac } from 'node:crypto';
import { z } from 'zod';
import { signingKey } from '../common/signing-keys';

export interface SurveyAccess {
  open: boolean;
  passwordHash?: string;
  startsAt?: string;
  endsAt?: string;
  responseLimit?: number;
  onePerDevice?: boolean;
  completeRedirectUrl?: string;
}

/** What the studio sees: never the password hash. */
export interface PublicAccess {
  open: boolean;
  hasPassword: boolean;
  startsAt: string | null;
  endsAt: string | null;
  responseLimit: number | null;
  onePerDevice: boolean;
  completeRedirectUrl: string | null;
}

/** Custom URL ending: lowercase letters, digits and dashes, 3-60 characters. */
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,58})[a-z0-9]$/;
/** Endings that look like a survey ID are refused, so a custom ending can never shadow another survey. */
const LOOKS_LIKE_ID = /^c[a-z0-9]{20,30}$/;

const httpUrl = z
  .string()
  .max(2000)
  .url()
  .refine((u) => /^https?:\/\//i.test(u), 'Use an http or https address');

export const accessUpdateSchema = z.object({
  open: z.boolean().optional(),
  /** A new password; null or '' removes it; leave out to keep the current one. */
  password: z.string().max(200).nullable().optional(),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  responseLimit: z.number().int().min(1).max(10_000_000).nullable().optional(),
  onePerDevice: z.boolean().optional(),
  completeRedirectUrl: z
    .union([httpUrl, z.literal('')])
    .nullable()
    .optional(),
  /** Custom URL ending; null or '' removes it. */
  slug: z.string().max(60).nullable().optional(),
});
export type AccessUpdate = z.infer<typeof accessUpdateSchema>;

/** Read the stored settings; anything unexpected falls back to "closed link" (the old behaviour). */
export function readAccess(raw: unknown): SurveyAccess {
  if (!raw || typeof raw !== 'object') return { open: false };
  const a = raw as Record<string, unknown>;
  const out: SurveyAccess = { open: a.open === true };
  if (typeof a.passwordHash === 'string') out.passwordHash = a.passwordHash;
  if (typeof a.startsAt === 'string' && !Number.isNaN(Date.parse(a.startsAt))) out.startsAt = a.startsAt;
  if (typeof a.endsAt === 'string' && !Number.isNaN(Date.parse(a.endsAt))) out.endsAt = a.endsAt;
  if (typeof a.responseLimit === 'number' && a.responseLimit > 0) out.responseLimit = a.responseLimit;
  if (a.onePerDevice === true) out.onePerDevice = true;
  if (typeof a.completeRedirectUrl === 'string' && /^https?:\/\//i.test(a.completeRedirectUrl))
    out.completeRedirectUrl = a.completeRedirectUrl;
  return out;
}

export function publicAccess(a: SurveyAccess): PublicAccess {
  return {
    open: a.open,
    hasPassword: !!a.passwordHash,
    startsAt: a.startsAt ?? null,
    endsAt: a.endsAt ?? null,
    responseLimit: a.responseLimit ?? null,
    onePerDevice: !!a.onePerDevice,
    completeRedirectUrl: a.completeRedirectUrl ?? null,
  };
}

/** Apply an update to stored settings. Returns the new settings (password hashed). */
export function applyAccessUpdate(current: SurveyAccess, u: AccessUpdate): SurveyAccess {
  const next: SurveyAccess = { ...current };
  if (u.open !== undefined) next.open = u.open;
  if (u.password !== undefined) {
    if (u.password === null || u.password === '') delete next.passwordHash;
    else next.passwordHash = hashPassword(u.password);
  }
  if (u.startsAt !== undefined) {
    if (u.startsAt) next.startsAt = new Date(u.startsAt).toISOString();
    else delete next.startsAt;
  }
  if (u.endsAt !== undefined) {
    if (u.endsAt) next.endsAt = new Date(u.endsAt).toISOString();
    else delete next.endsAt;
  }
  if (u.responseLimit !== undefined) {
    if (u.responseLimit) next.responseLimit = u.responseLimit;
    else delete next.responseLimit;
  }
  if (u.onePerDevice !== undefined) {
    if (u.onePerDevice) next.onePerDevice = true;
    else delete next.onePerDevice;
  }
  if (u.completeRedirectUrl !== undefined) {
    if (u.completeRedirectUrl) next.completeRedirectUrl = u.completeRedirectUrl;
    else delete next.completeRedirectUrl;
  }
  return next;
}

/** Problem with a custom URL ending, or null when it can be used. */
export function slugProblem(slug: string): string | null {
  if (!SLUG_PATTERN.test(slug)) return 'Use 3-60 lowercase letters, digits or dashes (not starting or ending with a dash)';
  if (LOOKS_LIKE_ID.test(slug)) return 'This ending looks like a survey ID; choose another one';
  return null;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function checkPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64url');
  const actual = scryptSync(password, Buffer.from(salt, 'base64url'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Why the window or the limit turns new respondents away right now (null: they may enter).
 * `completes` is only needed when a limit is set.
 */
export function entryBlocked(
  a: SurveyAccess,
  now: Date,
  completes: () => Promise<number>,
): Promise<'not_started' | 'ended' | 'limit' | null> {
  if (a.startsAt && now < new Date(a.startsAt)) return Promise.resolve('not_started');
  if (a.endsAt && now >= new Date(a.endsAt)) return Promise.resolve('ended');
  if (!a.responseLimit) return Promise.resolve(null);
  const limit = a.responseLimit;
  return completes().then((n) => (n >= limit ? 'limit' : null));
}

/**
 * Key of the survey's permanent test link. Unlike a single test link (bound to one test respondent),
 * it starts a fresh test respondent at each visit, so the same link can be kept and shared with testers.
 */
export function testLinkKey(surveyId: string): string {
  return createHmac(
    'sha256',
    signingKey('test-link', (legacy) => legacy),
  )
    .update(`test-open:${surveyId}`)
    .digest('hex')
    .slice(0, 32);
}

export function validTestLinkKey(surveyId: string, key: string | undefined): boolean {
  if (!key || !/^[0-9a-f]{32}$/.test(key)) return false;
  const a = Buffer.from(testLinkKey(surveyId), 'hex');
  const b = Buffer.from(key, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
