/**
 * Security checks at survey entry (ADR 0075). Runs in InterviewService.start for new, real respondents of a
 * published survey only: test links, previews and resumed interviews never reach it.
 *
 * Each check is either enforced here (the respondent is turned away with a reason that lands in the audit
 * log), or lets the respondent in when the evidence it needs is missing (no location, no IPinfo, an
 * unknown time zone): a check never refuses on a guess.
 */
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { verifySignedParams } from '@zapx/redirect-core';
import {
  browserLanguageMatches,
  hasFinishedCookie,
  resolveSecurity,
  timezoneMatches,
  type ResolvedSecurity,
  type SecurityKey,
  type SecuritySetup,
} from '@zapx/quality-core';
import { config } from '../config';
import type { Survey, Vendor } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { signingKey } from '../common/signing-keys';
import { type NetworkReputationService } from '../quality/network-reputation.service';

export interface EntryEvidence {
  survey: Pick<Survey, 'id' | 'tenantId' | 'security'>;
  vendor: Pick<Vendor, 'id' | 'secret' | 'requireSignedEntry' | 'companyId' | 'security'> | null;
  /** What a captcha answer is tied to: the respondent id from the link ('' when the open link made one up). */
  captchaSubject: string;
  /** Link parameters exactly as they arrived (for the signature check). */
  signedParams: Record<string, string>;
  /** The respondent's country as the link says (cc=), when known. */
  linkCountry: string | null;
  /** The survey's countries (multi-country surveys). */
  surveyCountries: string[];
  /** Country from the edge network header, when configured. */
  geoCountry: string | null;
  /** The survey's languages: source and every offered translation. */
  surveyLanguages: string[];
  acceptLanguage?: string;
  ip?: string;
  client?: { automation?: boolean; cookies?: boolean; traits?: Record<string, string | number | boolean> };
  deviceHash: string | null;
  ipHash: string | null;
  cookieHeader?: string;
  captcha?: { token?: string; answer?: string };
}

export type EntryVerdict =
  | { ok: true; security: ResolvedSecurity; timeZone: string | null }
  | { ok: false; check: SecurityKey; status: 'security_reject' | 'duplicate'; reason: string }
  | { ok: 'captcha'; challenge: string; a: number; b: number; wrong: boolean };

const CAPTCHA_TTL_MS = 15 * 60_000;

function captchaKey(): Buffer {
  const k = signingKey('captcha', (legacy) => createHmac('sha256', legacy).update('zapx:captcha').digest());
  return Buffer.isBuffer(k) ? k : Buffer.from(k);
}

function captchaMac(body: string): string {
  return createHmac('sha256', captchaKey()).update(body).digest('base64url');
}

/** A signed challenge for this survey and respondent id: `<a>.<b>.<expires>.<mac>`. */
export function issueCaptcha(surveyId: string, uid: string, now = Date.now()) {
  const a = randomInt(1, 10);
  const b = randomInt(1, 10);
  const exp = now + CAPTCHA_TTL_MS;
  const body = `${a}.${b}.${exp}`;
  return { a, b, challenge: `${body}.${captchaMac(`${surveyId}:${uid}:${body}`)}` };
}

/** Whether the answer solves a challenge issued for this survey and respondent id, before it expired. */
export function solvesCaptcha(surveyId: string, uid: string, token: string | undefined, answer: string | undefined, now = Date.now()) {
  if (!token || answer === undefined) return false;
  const m = /^([1-9])\.([1-9])\.(\d{10,16})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return false;
  const [, a, b, exp, mac] = m;
  if (Number(exp) < now) return false;
  const want = Buffer.from(captchaMac(`${surveyId}:${uid}:${a}.${b}.${exp}`));
  const got = Buffer.from(mac!);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  return answer.trim() === String(Number(a) + Number(b));
}

const SCREENED_OUT = ['TERMINATE', 'QUOTA_FULL', 'QUALITY_FAIL', 'SECURITY_REJECT'] as const;

export class EntrySecurity {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reputation: NetworkReputationService,
  ) {}

  /**
   * What the checks that need outside setup can use for this organization right now: IPinfo set up in
   * Settings > Integrations (and outside lookups allowed), and the edge network's country header.
   */
  setup(tenant: { blockExternalProcessors?: boolean | null } | null): SecuritySetup {
    return {
      ipinfo: this.reputation.enabled(),
      externalBlocked: !!tenant?.blockExternalProcessors,
      edgeCountry: !!config().GEO_COUNTRY_HEADER,
    };
  }

  /** setup() for an organization by id. */
  async setupFor(tenantId: string): Promise<SecuritySetup> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { blockExternalProcessors: true } });
    return this.setup(t);
  }

  /** The effective checks for a respondent of this survey (and vendor). A check whose setup is missing is off. */
  async resolve(survey: EntryEvidence['survey'], vendor: EntryEvidence['vendor']): Promise<ResolvedSecurity> {
    const [tenant, company] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: survey.tenantId }, select: { securityDefaults: true, blockExternalProcessors: true } }),
      vendor?.companyId
        ? this.prisma.company.findFirst({ where: { id: vendor.companyId, tenantId: survey.tenantId }, select: { security: true } })
        : null,
    ]);
    return resolveSecurity(
      {
        vendor: vendor?.security,
        survey: survey.security,
        company: company?.security,
        organization: tenant?.securityDefaults,
      },
      this.setup(tenant),
    );
  }

  async check(e: EntryEvidence): Promise<EntryVerdict> {
    const sec = await this.resolve(e.survey, e.vendor);
    const on = (k: SecurityKey) => sec[k].on;
    const refuse = (check: SecurityKey, reason: string, status: 'security_reject' | 'duplicate' = 'security_reject') =>
      ({ ok: false, check, status, reason: `security_${reason}` }) as const;
    const traits = e.client?.traits ?? {};
    const tz = typeof traits.tz === 'string' && traits.tz ? traits.tz.slice(0, 60) : null;

    // Gate survey: the entry came from the survey page, which reports the browser checks.
    if (on('gate') && (Object.keys(traits).length < 3 || e.client?.automation === true)) {
      return refuse('gate', e.client?.automation ? 'gate_automation' : 'gate_no_browser');
    }

    // URL protection: vendor links carry the vendor's signature. (The vendor's own "require signed entry"
    // switch is checked before this; the open link has no vendor secret, so it does not apply there.)
    if (on('urlProtection') && e.vendor && !e.vendor.requireSignedEntry) {
      const v = verifySignedParams(e.signedParams, e.vendor.secret);
      if (!v.ok) return refuse('urlProtection', `url_${v.reason}`);
    }

    // Cookie validation: cookies accepted, and this browser has not finished this survey before.
    if (on('cookies')) {
      if (e.client?.cookies === false) return refuse('cookies', 'cookies_disabled');
      if (hasFinishedCookie(e.cookieHeader, e.survey.id)) return refuse('cookies', 'cookie_finished', 'duplicate');
    }

    // Browser fingerprinting: block-listed devices and networks are turned away at entry.
    if (on('fingerprinting') && (e.deviceHash || e.ipHash)) {
      const hit = await this.prisma.fraudBlock.findFirst({
        where: {
          tenantId: e.survey.tenantId,
          OR: [
            ...(e.deviceHash ? [{ kind: 'device', hash: e.deviceHash }] : []),
            ...(e.ipHash ? [{ kind: 'network', hash: e.ipHash }] : []),
          ],
        },
        select: { kind: true },
      });
      if (hit) return refuse('fingerprinting', `blocked_${hit.kind}`);
    }

    // Duplicate detection and prescreening: the same device (browser fingerprint) in this survey, any vendor.
    if ((on('duplicates') || on('prescreening')) && e.deviceHash) {
      const earlier = await this.prisma.response.findMany({
        where: {
          surveyId: e.survey.id,
          isTest: false,
          deviceHash: e.deviceHash,
          status: { in: ['COMPLETE', ...SCREENED_OUT] },
        },
        select: { status: true },
        take: 20,
      });
      if (on('duplicates') && earlier.some((r) => r.status === 'COMPLETE')) return refuse('duplicates', 'duplicate_device', 'duplicate');
      if (on('prescreening') && earlier.some((r) => (SCREENED_OUT as readonly string[]).includes(r.status)))
        return refuse('prescreening', 'screened_out_before');
    }

    // Browser language.
    if (on('browserLanguage')) {
      const langs = typeof traits.langs === 'string' && traits.langs ? traits.langs : e.acceptLanguage;
      if (browserLanguageMatches(langs, e.surveyLanguages) === false) return refuse('browserLanguage', 'browser_language');
    }

    // The respondent's country: the edge header, else IPinfo (only when a check needs it).
    let located: string | null | undefined;
    const location = async () => {
      if (located === undefined) located = e.geoCountry ?? (await this.reputation.countryNow(e.survey.tenantId, e.ip));
      return located;
    };
    const expected = e.linkCountry ? [e.linkCountry] : e.surveyCountries;

    if (on('geolocation') && expected.length) {
      const cc = await location();
      if (cc && !expected.includes(cc)) return refuse('geolocation', `geolocation:${cc}`);
    }

    if (on('timezone') && tz) {
      const country = e.linkCountry ?? (await location()) ?? (e.surveyCountries.length === 1 ? e.surveyCountries[0]! : null);
      if (country && timezoneMatches(tz, [country]) === false) return refuse('timezone', 'timezone_mismatch');
    }

    if (on('tor')) {
      const kinds = await this.reputation.kindsNow(e.survey.tenantId, e.ip);
      if (kinds?.includes('tor')) return refuse('tor', 'tor');
    }

    // Captcha last, so nobody who would be turned away anyway is asked to solve it.
    if (on('captcha') && !solvesCaptcha(e.survey.id, e.captchaSubject, e.captcha?.token, e.captcha?.answer)) {
      const c = issueCaptcha(e.survey.id, e.captchaSubject);
      return { ok: 'captcha', ...c, wrong: !!e.captcha?.token };
    }

    return { ok: true, security: sec, timeZone: on('timezone') ? tz : null };
  }
}
