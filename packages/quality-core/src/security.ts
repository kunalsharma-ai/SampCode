/**
 * Security checks at survey entry (ADR 0075). Eleven checks an organization turns on or off as defaults
 * (Settings > Security checks), for a vendor company (Companies page), for one survey, and for one vendor
 * on one survey. The most specific saved choice wins:
 *
 *   vendor on this survey  >  survey  >  vendor company  >  organization  >  built-in default (off)
 *
 * The checks run only for real respondents of a published survey: test links, previews and the QA lab are
 * never refused. Pure: the API supplies the evidence (fingerprint matches, location, network lookups).
 */
import { TIMEZONE_COUNTRIES } from './timezones.js';

export const SECURITY_CHECKS = [
  {
    key: 'gate',
    label: 'Gate survey',
    summary: 'Entry only through the survey page in a real browser: scripts on, checks reported, not driven by automation software.',
  },
  {
    key: 'prescreening',
    label: 'Prescreening',
    summary: 'A device already screened out of this survey (terminated, over quota, quality fail) cannot retry with another id.',
  },
  {
    key: 'urlProtection',
    label: 'URL protection',
    summary: "Vendor links must carry the vendor's signature (sig=), so ids and parameters cannot be changed. Not for the open link.",
  },
  {
    key: 'geolocation',
    label: 'Geolocation',
    summary: "The respondent's location must be one of the survey's countries (or the link's cc=). Unknown locations are let in.",
  },
  {
    key: 'fingerprinting',
    label: 'Browser fingerprinting',
    summary: "Devices and networks on the organization's block list are turned away at entry, not only flagged at the end.",
  },
  {
    key: 'captcha',
    label: 'Captcha',
    summary: 'Respondents answer a short challenge before the first question.',
  },
  {
    key: 'duplicates',
    label: 'Duplicate detection',
    summary: 'A device that already completed this survey (through any vendor or the open link) is turned away.',
  },
  {
    key: 'browserLanguage',
    label: 'Browser language',
    summary: "The browser's languages must include one of the survey's languages.",
  },
  {
    key: 'timezone',
    label: 'Timezone tracking',
    summary: "The browser's time zone is recorded and must belong to the respondent's country.",
  },
  {
    key: 'tor',
    label: 'TOR detection',
    summary: 'Respondents coming through the TOR network are turned away. Needs IPinfo in Settings > Integrations.',
  },
  {
    key: 'cookies',
    label: 'Cookie validation',
    summary: 'The browser must accept cookies, and a browser that already finished this survey is turned away.',
  },
] as const;

export type SecurityKey = (typeof SECURITY_CHECKS)[number]['key'];
export const SECURITY_KEYS = SECURITY_CHECKS.map((c) => c.key) as [SecurityKey, ...SecurityKey[]];

/** One level's saved choices: true = on, false = off, missing = inherit from the level below. */
export type SecurityLayer = Partial<Record<SecurityKey, boolean>>;

export type SecurityLevel = 'vendor' | 'survey' | 'company' | 'organization' | 'default';
export const SECURITY_LEVEL_LABEL: Record<SecurityLevel, string> = {
  vendor: 'this vendor on this survey',
  survey: 'this survey',
  company: 'the vendor company',
  organization: 'organization default',
  default: 'built-in default',
};

/** Built-in defaults when nothing is saved anywhere: every check off, so nothing changes for existing surveys. */
export const SECURITY_BUILT_IN: Record<SecurityKey, boolean> = Object.fromEntries(SECURITY_KEYS.map((k) => [k, false])) as Record<
  SecurityKey,
  boolean
>;

/** A stored layer, keeping only known keys with true/false (anything else counts as inherit). */
export function readSecurityLayer(raw: unknown): SecurityLayer {
  const out: SecurityLayer = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const k of SECURITY_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}

export interface SecurityLayers {
  vendor?: unknown;
  survey?: unknown;
  company?: unknown;
  organization?: unknown;
}

export type ResolvedSecurity = Record<SecurityKey, { on: boolean; from: SecurityLevel }>;

/** Each check's effective value and the level it came from. */
export function resolveSecurity(layers: SecurityLayers): ResolvedSecurity {
  const order: Array<[SecurityLevel, SecurityLayer]> = [
    ['vendor', readSecurityLayer(layers.vendor)],
    ['survey', readSecurityLayer(layers.survey)],
    ['company', readSecurityLayer(layers.company)],
    ['organization', readSecurityLayer(layers.organization)],
  ];
  const out = {} as ResolvedSecurity;
  for (const k of SECURITY_KEYS) {
    const hit = order.find(([, l]) => l[k] !== undefined);
    out[k] = hit ? { on: hit[1][k]!, from: hit[0] } : { on: SECURITY_BUILT_IN[k], from: 'default' };
  }
  return out;
}

/** Primary language subtag, lower case ("en-GB" -> "en"). */
function primary(tag: string): string {
  return tag.trim().split(/[-_;]/)[0]!.toLowerCase();
}

/**
 * Whether the browser's languages include one of the survey's languages (by primary subtag, so en-GB
 * matches en-US). `browser` is navigator.languages or an Accept-Language header. Null when the browser
 * reported no language (the check then lets the respondent in).
 */
export function browserLanguageMatches(browser: string | readonly string[] | undefined | null, surveyLanguages: readonly string[]) {
  const list = (typeof browser === 'string' ? browser.split(',') : (browser ?? []))
    .map((t) => primary(t))
    .filter((t) => /^[a-z]{2,3}$/.test(t));
  if (!list.length || !surveyLanguages.length) return null;
  const wanted = new Set(surveyLanguages.map(primary));
  return list.some((t) => wanted.has(t));
}

/** The countries that use a time zone (empty when the zone is unknown). */
export function timezoneCountries(tz: string | undefined | null): string[] {
  if (!tz) return [];
  const hit = Object.prototype.hasOwnProperty.call(TIMEZONE_COUNTRIES, tz) ? TIMEZONE_COUNTRIES[tz] : undefined;
  return hit ? hit.split(',') : [];
}

/**
 * Whether the browser's time zone belongs to one of the expected countries. Null when it cannot be told
 * (no time zone, a zone not in the tz database such as UTC, or no expected country).
 */
export function timezoneMatches(tz: string | undefined | null, expected: readonly string[]): boolean | null {
  const countries = timezoneCountries(tz);
  if (!countries.length || !expected.length) return null;
  const want = new Set(expected.map((c) => c.toUpperCase()));
  return countries.some((c) => want.has(c));
}

/** Name of the cookie the respondent page sets once a real interview of a survey has ended. */
export function finishedCookieName(surveyId: string): string {
  return `sc_done_${surveyId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`;
}

/** Whether a Cookie header holds the finished-survey cookie. */
export function hasFinishedCookie(cookieHeader: string | undefined | null, surveyId: string): boolean {
  if (!cookieHeader) return false;
  const name = finishedCookieName(surveyId);
  return cookieHeader.split(';').some((part) => part.trim().split('=')[0] === name);
}
