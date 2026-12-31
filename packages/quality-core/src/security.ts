/**
 * Security checks at survey entry (ADR 0075). Thirteen checks an organization turns on or off as defaults
 * (Settings > Security checks), for a vendor company (Companies page), for one survey, and for one vendor
 * on one survey. The most specific saved choice wins:
 *
 *   vendor on this survey  >  survey  >  vendor company  >  organization  >  built-in default (off)
 *
 * The checks run only for real respondents of a published survey: test links, previews and the QA lab are
 * never refused. Pure: the API supplies the evidence (fingerprint matches, location, network lookups).
 */
import { TIMEZONE_COUNTRIES } from './timezones.js';
import { CAMERA_CHECKS, isCameraCheck } from './camera.js';

export * from './camera.js';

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
  {
    key: 'eyeTracking',
    label: 'Eye tracking',
    summary:
      "Experimental. With the respondent's consent, the webcam checks on their device that a face is looking at the screen before the first question, and the share of time looking at the screen is kept while answering. No picture is stored or sent.",
  },
  {
    key: 'faceCoding',
    label: 'Face coding',
    summary:
      'Experimental. With consent, the webcam checks on the device that exactly one real person (who blinks or moves) is in front of the screen, and codes facial expressions (smile, frown, surprise, raised brows) on each page as numbers. No picture is stored or sent.',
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

/**
 * What some checks need before they can work (Kunal, 2026-12-30): a check whose setup is missing cannot be
 * turned on, and a check that was turned on before its setup was removed counts as off at entry.
 */
export interface SecuritySetup {
  /** IPinfo is set up and switched on in Settings > Integrations. */
  ipinfo: boolean;
  /**
   * The organization's plan includes Camera checks (super admin feature `camera_checks`, ADR 0086). Missing
   * counts as included, so callers that do not know the plan do not grey the camera checks out.
   */
  cameraChecks?: boolean;
  /** The organization keeps data inside the deployment, so outside lookups (IPinfo) are not made. */
  externalBlocked?: boolean;
  /** The edge network passes the respondent's country (GEO_COUNTRY_HEADER), so location works without IPinfo. */
  edgeCountry?: boolean;
}

/** Where the missing setup is done, for the studio's link. */
export const SECURITY_SETUP_LINK = { href: '/settings/integrations', label: 'Settings > Integrations' } as const;
/** Where a check missing from the plan is looked at (the super admin adds it to the plan). */
export const SECURITY_PLAN_LINK = { href: '/settings/plan', label: 'Settings > Plan & billing' } as const;

// The camera checks must stay keys of SECURITY_CHECKS.
const _cameraKeys: readonly SecurityKey[] = CAMERA_CHECKS;
void _cameraKeys;

/** Where the setup a check is missing is done: Plan & billing for camera checks, else Integrations. */
export function securitySetupLink(key: SecurityKey) {
  return isCameraCheck(key) ? SECURITY_PLAN_LINK : SECURITY_SETUP_LINK;
}

/** Why a check cannot work with this setup, or null when it can. Checks not listed here need no setup. */
export function securityUnavailable(key: SecurityKey, setup: SecuritySetup | undefined): string | null {
  if (!setup) return null;
  if (isCameraCheck(key)) {
    return setup.cameraChecks === false ? 'Not included in your plan. Ask the super admin to add Camera checks to it.' : null;
  }
  const lookups = setup.ipinfo && !setup.externalBlocked;
  const why = setup.ipinfo
    ? 'This organization blocks outside data processors, so IPinfo lookups are not made.'
    : 'Needs IPinfo, which is not set up yet.';
  if (key === 'tor' && !lookups) return why;
  if (key === 'geolocation' && !lookups && !setup.edgeCountry) return why;
  return null;
}

/** Every check that cannot work with this setup, with the reason. */
export function unavailableSecurity(setup: SecuritySetup | undefined): Partial<Record<SecurityKey, string>> {
  const out: Partial<Record<SecurityKey, string>> = {};
  for (const k of SECURITY_KEYS) {
    const why = securityUnavailable(k, setup);
    if (why) out[k] = why;
  }
  return out;
}

/**
 * Each check's effective value and the level it came from. `wanted` is what the saved choices say; `on` is
 * false when the check's setup is missing (then `unavailable` says why), so the check does not run.
 */
export type ResolvedSecurity = Record<SecurityKey, { on: boolean; from: SecurityLevel; wanted: boolean; unavailable?: string }>;

/** Each check's effective value and the level it came from (off when its setup is missing). */
export function resolveSecurity(layers: SecurityLayers, setup?: SecuritySetup): ResolvedSecurity {
  const order: Array<[SecurityLevel, SecurityLayer]> = [
    ['vendor', readSecurityLayer(layers.vendor)],
    ['survey', readSecurityLayer(layers.survey)],
    ['company', readSecurityLayer(layers.company)],
    ['organization', readSecurityLayer(layers.organization)],
  ];
  const out = {} as ResolvedSecurity;
  for (const k of SECURITY_KEYS) {
    const hit = order.find(([, l]) => l[k] !== undefined);
    const [from, wanted] = hit ? [hit[0], hit[1][k]!] : (['default', SECURITY_BUILT_IN[k]] as const);
    const unavailable = securityUnavailable(k, setup);
    out[k] = unavailable ? { on: false, from, wanted, unavailable } : { on: wanted, from, wanted };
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
