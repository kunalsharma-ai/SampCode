import { ConflictException, HttpException, NotFoundException, UnprocessableEntityException } from '../http/errors';
import { Logger } from '../http/logger';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Prisma, Response, Survey, Vendor } from '@zapx/db';
import {
  firstMatchingTermination,
  nextPageIndex,
  prevPageIndex,
  prepareSurvey,
  contextFor,
  hasNoOptions,
  withDynamicOptions,
  exposureKey,
  leastFillSeed,
  pickedPages,
  parseCached,
  progressPercent,
  references,
  renderQuestion,
  pipeText,
  validatePage,
  conditionHolds,
  chooseLanguage,
  classifyDevice,
  fillMessage,
  localizeDefinition,
  localizeMessages,
  SYSTEM_MESSAGES,
  type DeviceHints,
  type FieldError,
  type SystemMessages,
} from '@zapx/logic-engine';
import {
  defaultPresentation,
  introPageOf,
  outroPageOf,
  panelEndCopy,
  parsePresentation,
  qualitySettingsOf,
  urlVariableAnswers,
  type Answers,
  type AnswerValue,
  type DeviceType,
  type EndPageVariant,
  type Experience,
  type OutcomeStatus,
  type Page,
  type Presentation,
  type Question,
  type SurveyDefinition,
  type Theme,
} from '@zapx/survey-schema';
import { firstFullSlot, takeQuotaPlaces } from '../quotas/quota-places';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import {
  DEFAULT_END_REDIRECT_URL,
  END_PAGE_FALLBACK_SECONDS,
  END_PAGE_VENDOR_SECONDS,
  isAllowedReturnUrl,
  verifySignedParams,
} from '@zapx/redirect-core';
import { type RedirectService } from '../integrations/redirect.service';
import { MAX_PAGE_MS, type QualityService, type DeviceTraits } from '../quality/quality.service';
import { type NetworkReputationService } from '../quality/network-reputation.service';
import { type CaptureService } from '../captures/capture.service';
import { isCameraCheck, mergeCameraSummaries, readCameraSummary, type BrowserSignals, type CameraCheck } from '@zapx/quality-core';
import { type PlanService } from '../plans/plan.service';
import { signingKey } from '../common/signing-keys';
import { checkPassword, entryBlocked, readAccess, validTestLinkKey, withEndVariable } from '../surveys/survey-access';
import { countryEntry, readCountries } from '../surveys/survey-countries';
import { vendorStatus } from '../vendors/vendor-status';
import { type CameraConsent, type CameraEvidence, type EntrySecurity } from '../security/entry-security';
import { buildTelemetry, type Telemetry, type TelemetryHints } from './telemetry';

/** Messages for the public link settings (shown when a visitor is turned away). */
const ACCESS_MESSAGE = {
  not_started: 'This survey is not open yet. Please come back later.',
  ended: 'This survey has closed. Thank you for your interest.',
  limit: 'This survey has received all the responses it needs. Thank you for your interest.',
  archived: 'This survey is no longer available.',
  already: 'You have already taken this survey on this device. Thank you!',
  usedId: 'This respondent ID has already been used for this survey. Thank you!',
} as const;

const MAX_PARAMS = 30;
const MAX_PARAM_LENGTH = 2000;
const UID_PATTERN = /^[\x21-\x7e]{1,200}$/; // printable ASCII, no spaces
const RESERVED = new Set(['vid', 'uid', 'cc', 'sig', 'exp', 'test', 'tsig', 'tk', 'lang']);

/** The welcome page as the respondent screens get it (no `enabled` flag: present means shown). */
function introFor(def: SurveyDefinition): PublicIntro | undefined {
  const intro = introPageOf(def);
  if (!intro) return undefined;
  return {
    title: intro.title || undefined,
    instructions: intro.instructions || undefined,
    startLabel: intro.startLabel || undefined,
    ...(intro.content ? { content: intro.content } : {}),
    ...(intro.background ? { background: intro.background } : {}),
  };
}

/** The Thank you page of a complete (issue #264), as the respondent screens get it. */
function thanksFor(def: SurveyDefinition): PublicThanks | undefined {
  const outro = outroPageOf(def);
  if (!outro) return undefined;
  return {
    ...(outro.title ? { title: outro.title } : {}),
    ...(outro.content ? { content: outro.content } : {}),
    ...(outro.buttonUrl ? { button: { label: outro.buttonLabel || outro.buttonUrl, url: outro.buttonUrl } } : {}),
    ...(outro.background ? { background: outro.background } : {}),
  };
}

type PageBackgroundOut = { color?: string; textColor?: string; image?: string };
export interface PublicIntro {
  title?: string;
  instructions?: string;
  startLabel?: string;
  /** Designed content (HTML; the respondent screens keep only the safe part). */
  content?: string;
  background?: PageBackgroundOut;
}
export interface PublicThanks {
  title?: string;
  content?: string;
  button?: { label: string; url: string };
  background?: PageBackgroundOut;
}

export type PublicQuestion = Question & {
  renderedText: string;
  /** Present only when visibility depends on other answers on the same page. */
  condition?: string;
};

/** How the respondent screens look: theme, grid layout, button labels and the language menu. */
export interface Look {
  theme: Theme;
  gridOnMobile: 'cards' | 'scroll';
  language: string;
  languages: Array<{ tag: string; name: string }>;
  ui: Pick<
    SystemMessages,
    | 'start'
    | 'next'
    | 'back'
    | 'autoAdvancing'
    | 'stayHere'
    | 'sectionKicker'
    | 'sectionStart'
    | 'saving'
    | 'language'
    | 'fixErrors'
    | 'rankUp'
    | 'rankDown'
    | 'sumRemaining'
    | 'playToEnd'
    | 'readAloud'
    | 'stopReading'
    | 'takePhoto'
    | 'retakePhoto'
    | 'photoUploading'
    | 'photoFailed'
    | 'photoSaved'
    | 'unsorted'
    | 'eyeIntro'
    | 'eyeAgree'
    | 'eyeSkip'
    | 'eyeStarting'
    | 'eyePosition'
    | 'eyeStartCalibration'
    | 'eyeCalibrate'
    | 'eyeDot'
    | 'eyeRetry'
    | 'eyeLook'
    | 'eyeStop'
    | 'eyeDone'
    | 'eyeSkipped'
    | 'eyeUnavailable'
    | 'eyeNoFace'
    | 'eyeCalibrationFailed'
    | 'eyeExperimental'
  >;
  /** Offer "Read aloud" on each question (the respondent's own device voices). */
  readAloud: boolean;
  /** Panel brand, audience and topic design (ADR 0102). */
  experience: Experience;
}

export type InterviewState =
  | {
      state: 'in_progress';
      token?: string;
      look: Look;
      survey: {
        title: string;
        welcome?: string;
        welcomeImage?: { kind: 'image'; id: string; alt: string; caption?: string };
        /** Welcome page before the first question (first page only); the runtime shows it until Start. */
        intro?: PublicIntro;
        showProgress: boolean;
        allowBack: boolean;
        language: string;
      };
      page: {
        id: string;
        title?: string;
        description?: string;
        image?: { kind: 'image'; id: string; alt: string; caption?: string };
        /** Section cover (ADR 0105). */
        section?: { cover: boolean; icon?: string; kicker?: string };
        questions: PublicQuestion[];
      };
      /** Answers already given for this page (when resuming or going back). */
      answers: Answers;
      /** Earlier answers referenced by same-page conditions. */
      context: Answers;
      progress: number;
      isFirstPage: boolean;
      isTest: boolean;
      /** Camera checks the respondent agreed to (ADR 0088): the page keeps sampling on the device while answering. */
      camera?: { checks: CameraCheck[]; on: string };
    }
  | {
      state: 'finished';
      status: OutcomeStatus;
      message: string;
      redirectUrl: string | null;
      isTest: boolean;
      /** Set when a real interview was recorded: the respondent page then keeps a finished cookie (ADR 0075). */
      surveyId?: string;
      look?: Look;
      /** What the end page shows: its heading, the countdown before redirectUrl and its button labels. */
      end: EndPage;
      /** Thank you page (issue #264), completes only, when the survey has one. */
      thanks?: PublicThanks;
    }
  | { state: 'unavailable'; message: string }
  /** The open link is password protected: ask for it (wrong: the last one did not match). */
  | { state: 'password'; title: string; wrong: boolean; look?: Look }
  /** Captcha security check (ADR 0075): answer the challenge and enter again with it. */
  | {
      state: 'captcha';
      title: string;
      prompt: string;
      answerLabel: string;
      continueLabel: string;
      wrongText: string;
      challenge: string;
      wrong: boolean;
      look?: Look;
    }
  /** Camera checks (ADR 0088): ask for consent, look for a few seconds on the device, then enter again. */
  | {
      state: 'camera';
      challenge: string;
      checks: CameraCheck[];
      text: CameraText;
      look?: Look;
    };

/** The respondent-facing words of the camera checks, in the survey's language. */
export interface CameraText {
  title: string;
  intro: string;
  eye: string;
  face: string;
  privacy: string;
  experimental: string;
  agree: string;
  decline: string;
  starting: string;
  look: string;
  on: string;
}

export class InterviewValidationError extends UnprocessableEntityException {
  constructor(public readonly errors: FieldError[]) {
    super({ message: 'Some answers need attention', errors });
  }
}

/** Quality on with fraud checks (the default): the only case where a network lookup is worth making. */
function wantsFraudChecks(def: SurveyDefinition) {
  const q = qualitySettingsOf(def);
  return q.enabled && q.fraud;
}

/** The response's page-order seed: its id, or the seed least-fill balancing chose. */
const seedOf = (r: Pick<Response, 'id' | 'orderSeed'>) => r.orderSeed ?? r.id;
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const toEnum = (s: OutcomeStatus) => s.toUpperCase() as Response['status'];
const fromEnum = (s: Response['status']) => s.toLowerCase() as OutcomeStatus;

const OUTCOME_MESSAGE: Record<OutcomeStatus, keyof SystemMessages> = {
  complete: 'outcomeComplete',
  terminate: 'outcomeTerminate',
  quota_full: 'outcomeQuotaFull',
  quality_fail: 'outcomeQualityFail',
  security_reject: 'outcomeSecurityReject',
  duplicate: 'outcomeDuplicate',
  partial: 'outcomePartial',
  technical_error: 'outcomeTechnicalError',
};

const END_TITLE: Record<OutcomeStatus, keyof SystemMessages> = {
  complete: 'endTitleComplete',
  terminate: 'endTitleTerminate',
  quota_full: 'endTitleQuotaFull',
  quality_fail: 'endTitleQualityFail',
  security_reject: 'endTitleSecurityReject',
  duplicate: 'endTitleDuplicate',
  partial: 'endTitlePartial',
  technical_error: 'endTitleTechnicalError',
};

/** The interactive end page (ADR 0060). */
export interface EndPage {
  title: string;
  /** Seconds before the browser goes to redirectUrl (0 when there is no redirect). */
  delaySeconds: number;
  /** true: no end link was set for this status, so redirectUrl is the Sampledge site. */
  fallback: boolean;
  redirecting: string;
  continueLabel: string;
  stayLabel: string;
  paused: string;
}

/** A survey version as one respondent sees it: localized definition, messages and look. */
interface Ctx {
  /** Definition in the respondent's language. Ids, codes and logic are identical to the source. */
  def: SurveyDefinition;
  presentation: Presentation;
  msg: SystemMessages;
  look: Look;
}

export function interviewContext(version: { definition: unknown; presentation: unknown }, requested: string | null | undefined): Ctx {
  const source = version.definition as SurveyDefinition;
  const parsed = parsePresentation(version.presentation);
  const presentation = parsed.ok ? parsed.presentation : defaultPresentation();
  const offered = presentation.languages.filter((l) => l.enabled);
  const lang = offered.find((l) => l.tag === requested);
  const msg = localizeMessages(presentation, lang);
  return {
    def: prepareSurvey(localizeDefinition(source, lang)),
    presentation,
    msg,
    look: {
      theme: presentation.theme,
      experience: presentation.experience,
      gridOnMobile: presentation.devices.gridOnMobile,
      language: lang?.tag ?? source.language,
      languages: offered.length
        ? [
            { tag: source.language, name: presentation.sourceLanguageName ?? source.language },
            ...offered.map((l) => ({ tag: l.tag, name: l.name })),
          ]
        : [],
      ui: {
        start: msg.start,
        next: msg.next,
        back: msg.back,
        autoAdvancing: msg.autoAdvancing,
        stayHere: msg.stayHere,
        sectionKicker: msg.sectionKicker,
        sectionStart: msg.sectionStart,
        saving: msg.saving,
        language: msg.language,
        fixErrors: msg.fixErrors,
        rankUp: msg.rankUp,
        rankDown: msg.rankDown,
        sumRemaining: msg.sumRemaining,
        playToEnd: msg.playToEnd,
        readAloud: msg.readAloud,
        stopReading: msg.stopReading,
        takePhoto: msg.takePhoto,
        retakePhoto: msg.retakePhoto,
        photoUploading: msg.photoUploading,
        photoFailed: msg.photoFailed,
        photoSaved: msg.photoSaved,
        unsorted: msg.unsorted,
        eyeIntro: msg.eyeIntro,
        eyeAgree: msg.eyeAgree,
        eyeSkip: msg.eyeSkip,
        eyeStarting: msg.eyeStarting,
        eyePosition: msg.eyePosition,
        eyeStartCalibration: msg.eyeStartCalibration,
        eyeCalibrate: msg.eyeCalibrate,
        eyeDot: msg.eyeDot,
        eyeRetry: msg.eyeRetry,
        eyeLook: msg.eyeLook,
        eyeStop: msg.eyeStop,
        eyeDone: msg.eyeDone,
        eyeSkipped: msg.eyeSkipped,
        eyeUnavailable: msg.eyeUnavailable,
        eyeNoFace: msg.eyeNoFace,
        eyeCalibrationFailed: msg.eyeCalibrationFailed,
        eyeExperimental: msg.eyeExperimental,
      },
      readAloud: presentation.readAloud,
    },
  };
}

export interface EntryMeta {
  userAgent?: string;
  /** Network address, used only as a keyed hash for same-network quality checks. */
  ip?: string;
  acceptLanguage?: string;
  client?: DeviceHints & { automation?: boolean; cookies?: boolean; traits?: DeviceTraits; telemetry?: TelemetryHints };
  /** Country from the edge network header (GEO_COUNTRY_HEADER), when configured. */
  geoCountry?: string;
  /** Password typed by a visitor of a password-protected open link. */
  password?: string;
  /** Cookie header (Cookie validation security check). */
  cookieHeader?: string;
  /** Answer to the captcha security check: the challenge it answers and the answer. */
  captcha?: { token?: string; answer?: string };
  /** Camera checks (ADR 0088): consent and what the camera saw on the device. */
  camera?: CameraEvidence;
}

/** What the runtime reports with each page (Milestone 12 fraud signals). */
export interface PageSignals {
  /** The hidden honeypot field was filled in. */
  hp?: boolean;
  /** Keyboard, pointer and touch events on the page. */
  interactions?: number;
  /** Questions whose answer was pasted in. */
  pasted?: string[];
  /** Camera checks (ADR 0088): frame counts and expression averages for this page, worked out on the device. */
  camera?: unknown;
}

function addSignals(prior: unknown, page: Page, answered: Answers, s: PageSignals | undefined): BrowserSignals {
  const out: BrowserSignals = { ...((prior ?? {}) as BrowserSignals) };
  if (!s) return out;
  if (s.hp) out.honeypot = (out.honeypot ?? 0) + 1;
  const gaveAnswers = page.questions.some((q) => q.type !== 'info' && answered[q.id] !== null && answered[q.id] !== undefined);
  if (s.interactions === 0 && gaveAnswers) out.quietPages = (out.quietPages ?? 0) + 1;
  const open = new Set(page.questions.filter((q) => q.type === 'open').map((q) => q.id));
  const pasted = (s.pasted ?? []).filter((id) => open.has(id) && typeof answered[id] === 'string');
  if (pasted.length) out.pasted = [...new Set([...(out.pasted ?? []), ...pasted])].slice(0, 50);
  return out;
}

/** Test links are signed with a server key so that only the studio can create them. */
export function testSignature(surveyId: string, uid: string): string {
  return createHmac(
    'sha256',
    signingKey('test-link', (legacy) => legacy),
  )
    .update(`test:${surveyId}:${uid}`)
    .digest('hex');
}

function validTestSignature(surveyId: string, uid: string, sig: string | undefined): boolean {
  if (!sig || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const a = Buffer.from(testSignature(surveyId, uid), 'hex');
  const b = Buffer.from(sig, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

interface Timing {
  durationMs: number;
  lastPageId: string;
  signals?: Prisma.InputJsonValue;
  camera?: Prisma.InputJsonValue;
}

/**
 * Camera checks (ADR 0088): the numbers the browser worked out on the device while this page was on screen
 * are added to the page's entry, only when the respondent agreed to the camera at entry. Null when nothing
 * changes (no consent, nothing sent, or a summary that does not add up).
 */
/** The camera part of a page's state: only when the respondent agreed to the camera at entry. */
function cameraOn(stored: unknown, on: string): { camera?: { checks: CameraCheck[]; on: string } } {
  if (!stored || typeof stored !== 'object' || (stored as { consent?: unknown }).consent !== true) return {};
  const checks = (stored as { checks?: unknown }).checks;
  const list = Array.isArray(checks) ? checks.filter((k): k is CameraCheck => typeof k === 'string' && isCameraCheck(k)) : [];
  return list.length ? { camera: { checks: list, on } } : {};
}

function addCamera(prior: unknown, pageId: string, raw: unknown): Prisma.InputJsonValue | null {
  if (!prior || typeof prior !== 'object' || (prior as { consent?: unknown }).consent !== true) return null;
  const page = readCameraSummary(raw);
  if (!page || !page.frames) return null;
  const c = prior as { pages?: Record<string, unknown> };
  const pages = { ...(c.pages && typeof c.pages === 'object' ? c.pages : {}) };
  const before = readCameraSummary(pages[pageId]);
  pages[pageId] = before ? mergeCameraSummaries(before, page) : page;
  return { ...(prior as object), pages } as Prisma.InputJsonValue;
}

class QuotaFull extends Error {
  constructor(public readonly quotaId: string) {
    super(quotaId);
  }
}

export class InterviewService {
  private readonly log = new Logger('Interview');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redirects: RedirectService,
    private readonly quality: QualityService,
    private readonly plans: PlanService,
    private readonly captures: CaptureService,
    private readonly reputation: NetworkReputationService,
    private readonly security: EntrySecurity,
  ) {}

  // ---- Entry --------------------------------------------------------------------------------

  async start(
    surveyIdOrSlug: string,
    rawQuery: Record<string, unknown>,
    meta: EntryMeta = {},
  ): Promise<InterviewState & { token?: string }> {
    // The permanent URL carries the survey ID; a custom URL carries its ending (slug). The ID wins.
    const survey =
      (await this.prisma.survey.findFirst({ where: { id: surveyIdOrSlug, deletedAt: null } })) ??
      (/^[a-z0-9-]{3,60}$/.test(surveyIdOrSlug)
        ? await this.prisma.survey.findFirst({ where: { slug: surveyIdOrSlug, deletedAt: null } })
        : null);
    if (!survey) return { state: 'unavailable', message: 'This survey is not available.' };
    // Respondents get the published version. Before the first publish there is none: the test link
    // then runs the current draft, so a survey can be tried as soon as it has questions (2026-12-16).
    const versionId =
      survey.liveVersionId ??
      (
        await this.prisma.surveyVersion.findFirst({
          where: { surveyId: survey.id },
          orderBy: { version: 'desc' },
          select: { id: true },
        })
      )?.id;
    if (!versionId) return { state: 'unavailable', message: 'This survey is not available.' };
    const surveyId = survey.id;
    const access = readAccess(survey.access);

    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawQuery).slice(0, MAX_PARAMS)) {
      if (typeof v === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(k)) params[k] = v.slice(0, MAX_PARAM_LENGTH);
    }

    const version = await this.prisma.surveyVersion.findUniqueOrThrow({ where: { id: versionId } });
    const sourceDef = version.definition as unknown as SurveyDefinition;
    const sourcePresentation = parsePresentation(version.presentation);
    const offered = sourcePresentation.ok ? sourcePresentation.presentation.languages.filter((l) => l.enabled).map((l) => l.tag) : [];
    const language = chooseLanguage(sourceDef.language, offered, params.lang, meta.acceptLanguage);
    const ctx = interviewContext(version, language);

    // Signed vendor links are checked against the parameters exactly as they arrived.
    const signedParams = { ...params };

    let vendor: Vendor | null = null;
    if (params.vid) {
      vendor = await this.prisma.vendor.findUnique({ where: { projectId_code: { projectId: survey.projectId, code: params.vid } } });
      if (vendor?.deletedAt) vendor = null;
      if (!vendor) return { state: 'unavailable', message: ctx.msg.outcomeSecurityReject };
      // The vendor may name the respondent id differently (pid=, rid=…). Older links with uid= still work.
      const idParam = vendor.uidParam || 'uid';
      if (idParam !== 'uid' && params[idParam]) params.uid = params[idParam];
    }

    // Custom end variable of the survey link (`…?pid=`, 2026-12-16): its value is kept as a variable of
    // the same name. On a test link it is also the respondent id, as uid= would be.
    const endParam = access.endParam;
    const endValue = endParam ? params[endParam] : undefined;
    if (endParam && endValue && !vendor && !params.uid) params.uid = endValue;

    // The survey's permanent test link starts a fresh test respondent at each visit. Since 2026-12-11 it is
    // the live link plus `test=<key>` (before the respondent id); `test=1&tk=<key>` links still work.
    const permanentTest = validTestLinkKey(surveyId, params.test === '1' ? params.tk : params.test);
    if (permanentTest) {
      // A respondent id typed into a test link is kept apart from real respondents with the same id.
      if (!params.uid) params.uid = `TEST-${randomBytes(6).toString('hex')}`;
      else if (!params.uid.startsWith('TEST-')) params.uid = `TEST-${params.uid}`.slice(0, 200);
    }
    const isTest = permanentTest || (params.test === '1' && !!params.uid && validTestSignature(surveyId, params.uid, params.tsig));

    // A test link whose key or signature does not match is refused, not let in as a real respondent.
    if (params.test !== undefined && !isTest) return { state: 'unavailable', message: ctx.msg.outcomeSecurityReject };
    // Only a test may run an unpublished draft. Real respondents wait for the first publish.
    if (!survey.liveVersionId && !isTest) return { state: 'unavailable', message: 'This survey is not live yet.' };

    /** What a captcha answer is tied to: the respondent id the link brought ('' when none). */
    const captchaSubject = params.uid ?? '';
    /** Entered through the survey's open public link (no vendor, not a test). */
    let openLink = false;
    if (!vendor && !isTest) {
      if (!access.open) return { state: 'unavailable', message: ctx.msg.outcomeSecurityReject };
      openLink = true;
      // A respondent id in the address (`?uid=SAMP123`, or the survey's end variable such as `?pid=`)
      // is kept as the response's respondent id, so the data can be matched to a panel's own ids
      // (Kunal, 2026-12-28). Without one, each visitor gets their own anonymous id.
      const given = params.uid;
      params.uid = given && UID_PATTERN.test(given) ? given : `P-${randomBytes(9).toString('base64url')}`;
      // The open link never resumes by id: anyone could type someone else's id and take over their
      // unfinished interview. An id that was already used is turned away instead.
      if (given && params.uid === given) {
        const used = await this.prisma.response.findFirst({ where: { surveyId, vendorId: null, uid: given }, select: { id: true } });
        if (used) return { state: 'unavailable', message: ACCESS_MESSAGE.usedId };
      }
    }

    if (!isTest) {
      if (survey.archivedAt) return { state: 'unavailable', message: ACCESS_MESSAGE.archived };
      const blocked = await entryBlocked(access, new Date(), () =>
        this.prisma.response.count({ where: { surveyId, isTest: false, status: 'COMPLETE' } }),
      );
      if (blocked) return { state: 'unavailable', message: ACCESS_MESSAGE[blocked] };
    }
    if (openLink && access.passwordHash) {
      const typed = meta.password;
      if (!typed || !checkPassword(typed, access.passwordHash)) {
        return { state: 'password', title: sourceDef.title, wrong: !!typed, look: ctx.look };
      }
    }

    const uid = params.uid;
    // The panel did not put its respondent id in place of its placeholder (`uid=[%RID%]` arrived as is):
    // every such respondent would share one id, so the entry is refused.
    const unreplaced = !!vendor?.uidMacro && uid === vendor.uidMacro;
    if (!uid || !UID_PATTERN.test(uid) || unreplaced) {
      return this.rejectWithoutRecord(
        survey,
        vendor,
        uid ?? '',
        params,
        'security_reject',
        unreplaced ? 'uid_placeholder_not_replaced' : 'missing_or_invalid_uid',
        ctx,
      );
    }

    if (vendor?.requireSignedEntry && !isTest) {
      const check = verifySignedParams(signedParams, vendor.secret);
      if (!check.ok) return this.rejectWithoutRecord(survey, vendor, uid, params, 'security_reject', check.reason, ctx);
    }

    if (survey.status !== 'LIVE' && !isTest) {
      return this.rejectWithoutRecord(survey, vendor, uid, params, 'quota_full', `survey_${survey.status.toLowerCase()}`, ctx);
    }

    // Dynamic return URL (only stored when it points at an allowed host).
    let returnUrl: string | null = null;
    if (vendor && vendor.integration === 'DIRECT' && vendor.redirectMode !== 'STATIC') {
      const candidate = params[vendor.dynamicParam];
      if (candidate && isAllowedReturnUrl(candidate, vendor.dynamicAllowedHosts)) returnUrl = candidate;
    }

    const entryParams: Record<string, string> = {};
    for (const [k, v] of Object.entries(params)) {
      if (!RESERVED.has(k) && k !== vendor?.dynamicParam && k !== vendor?.uidParam) entryParams[k] = v;
    }

    const existing = vendor
      ? await this.prisma.response.findUnique({ where: { surveyId_vendorId_uid: { surveyId, vendorId: vendor.id, uid } } })
      : openLink
        ? null
        : await this.prisma.response.findFirst({ where: { surveyId, vendorId: null, uid } });
    if (existing) return this.reenter(existing, vendor);

    // Vendor on Hold or Closed (ADR 0067): new respondents from it are turned away like a full survey (its
    // over-quota end link, else the end page). Respondents already in the survey (above) can finish.
    const sampling = vendor ? vendorStatus(vendor) : 'ACTIVE';
    if (sampling !== 'ACTIVE' && !isTest) {
      return this.rejectWithoutRecord(
        survey,
        vendor,
        uid,
        params,
        'quota_full',
        `vendor_${sampling.toLowerCase()}`,
        ctx,
        ctx.msg.vendorOnHold,
      );
    }

    // Multi-country survey (ADR 0061): the respondent's country must be one of the survey's countries and
    // the vendor must send to it. The country comes from the link (cc=) or the respondent's location.
    // Respondents resuming an interview (above) are not cut off when the countries change.
    const countries = readCountries(survey.countries);
    const geoCountry = meta.geoCountry && /^[A-Za-z]{2}$/.test(meta.geoCountry) ? meta.geoCountry.toUpperCase() : null;
    const countryCheck = countryEntry(countries, params.cc, geoCountry, vendor?.id ?? null);
    if (countries.list.length && countryCheck.country) params.cc = countryCheck.country;
    if (!countryCheck.ok && !isTest) {
      return this.rejectWithoutRecord(survey, vendor, uid, params, 'terminate', `${countryCheck.reason}:${countryCheck.country}`, ctx);
    }

    // Security checks (ADR 0075): defaults from Settings, overridden for the vendor company, the survey and the
    // vendor on this survey. Only real respondents of the published survey: test links are never checked.
    let timeZone: string | null = null;
    let camera: CameraConsent | null = null;
    if (!isTest) {
      const verdict = await this.security.check({
        survey,
        vendor,
        captchaSubject,
        signedParams,
        linkCountry: params.cc && /^[A-Za-z]{2}$/.test(params.cc) ? params.cc.toUpperCase() : null,
        surveyCountries: countries.list.map((c) => c.code),
        geoCountry,
        surveyLanguages: [sourceDef.language, ...offered],
        acceptLanguage: meta.acceptLanguage,
        ip: meta.ip,
        client: meta.client,
        deviceHash: this.quality.deviceHash(survey.tenantId, meta.userAgent, meta.client?.traits),
        ipHash: this.quality.networkHash(survey.tenantId, meta.ip),
        cookieHeader: meta.cookieHeader,
        captcha: meta.captcha,
        camera: meta.camera,
      });
      if (verdict.ok === false) {
        // A camera check that ends the interview gets a kind message instead of "link not valid".
        const cameraMessage = verdict.reason.startsWith('security_camera_declined')
          ? ctx.msg.cameraDeclined
          : isCameraCheck(verdict.check)
            ? ctx.msg.cameraFailed
            : undefined;
        return this.rejectWithoutRecord(survey, vendor, uid, params, verdict.status, verdict.reason, ctx, cameraMessage);
      }
      if (verdict.ok === 'camera') {
        const m = ctx.msg;
        return {
          state: 'camera',
          challenge: verdict.challenge,
          checks: verdict.checks,
          text: {
            title: m.cameraTitle,
            intro: m.cameraIntro,
            eye: m.cameraEye,
            face: m.cameraFace,
            privacy: m.cameraPrivacy,
            experimental: m.cameraExperimental,
            agree: m.cameraAgree,
            decline: m.cameraDecline,
            starting: m.cameraStarting,
            look: m.cameraLook,
            on: m.cameraOn,
          },
          look: ctx.look,
        };
      }
      if (verdict.ok === 'captcha') {
        return {
          state: 'captcha',
          title: ctx.msg.captchaTitle,
          prompt: fillMessage(ctx.msg.captchaPrompt, { a: verdict.a, b: verdict.b }),
          answerLabel: ctx.msg.captchaAnswer,
          continueLabel: ctx.msg.captchaContinue,
          wrongText: ctx.msg.captchaWrong,
          challenge: verdict.challenge,
          wrong: verdict.wrong,
          look: ctx.look,
        };
      }
      timeZone = verdict.timeZone;
      camera = verdict.camera;
    }

    // One response per device (open link): a device that already finished is turned away.
    if (openLink && access.onePerDevice) {
      const deviceHash = this.quality.deviceHash(survey.tenantId, meta.userAgent, meta.client?.traits);
      if (deviceHash) {
        const done = await this.prisma.response.findFirst({
          where: { surveyId, vendorId: null, isTest: false, deviceHash, status: { not: 'IN_PROGRESS' } },
          select: { id: true },
        });
        if (done) return { state: 'unavailable', message: ACCESS_MESSAGE.already };
      }
    }

    // The organization has used this month's completes on its plan: new interviews are turned away
    // like a closed survey. Respondents resuming an interview (above) can still finish.
    if (!isTest && (await this.plans.completesExhausted(survey.tenantId))) {
      return this.rejectWithoutRecord(survey, vendor, uid, params, 'quota_full', 'plan_completes_exhausted', ctx);
    }

    // Device rules apply to new interviews; a respondent resuming elsewhere is not cut off.
    const device: DeviceType = classifyDevice(meta.userAgent, meta.client);
    if (!ctx.presentation.devices.allowed.includes(device)) {
      const preferred = ctx.presentation.devices.allowed[0]!;
      const deviceWord = { desktop: ctx.msg.deviceDesktop, tablet: ctx.msg.deviceTablet, mobile: ctx.msg.deviceMobile }[preferred];
      return this.rejectWithoutRecord(
        survey,
        vendor,
        uid,
        params,
        'terminate',
        `device_not_allowed:${device}`,
        ctx,
        fillMessage(ctx.msg.deviceNotAllowed, { device: deviceWord }),
      );
    }

    const def = ctx.def;
    const token = randomBytes(32).toString('base64url');
    // The response id also seeds this respondent's randomized block order, so it is chosen here.
    const responseId = randomUUID();
    const orderSeed = await this.orderSeedFor(surveyId, def, responseId, isTest);
    const urlAnswers = urlVariableAnswers(withEndVariable(def, endParam), entryParams);
    // On a vendor link the end variable gets the vendor's respondent id (uid=, pid=…) when it has no value of its own.
    if (endParam && vendor && urlAnswers[endParam] === undefined) urlAnswers[endParam] = uid.slice(0, 500);
    const firstPage = nextPageIndex(def, urlAnswers, -1, orderSeed);
    try {
      const response = await this.prisma.response.create({
        data: {
          id: responseId,
          orderSeed: orderSeed === responseId ? null : orderSeed,
          answers: urlAnswers as Prisma.InputJsonValue,
          tenantId: survey.tenantId,
          surveyId,
          versionId: version.id,
          vendorId: vendor?.id ?? null,
          uid,
          country: params.cc?.slice(0, 10) ?? null,
          isTest,
          currentPage: firstPage,
          lastPageId: def.pages[firstPage]?.id ?? null,
          pageShownAt: new Date(),
          durationMs: 0,
          ipHash: this.quality.networkHash(survey.tenantId, meta.ip),
          deviceHash: this.quality.deviceHash(survey.tenantId, meta.userAgent, meta.client?.traits),
          geoCountry,
          timeZone,
          ...(camera ? { camera: { ...camera, pages: {} } as unknown as Prisma.InputJsonValue } : {}),
          signals: (meta.client?.automation ? { automation: true } : {}) as Prisma.InputJsonValue,
          entryParams: entryParams as Prisma.InputJsonValue,
          returnUrl,
          sessionTokenHash: hashToken(token),
          userAgent: meta.userAgent?.slice(0, 500),
          language: ctx.look.language,
          device,
          telemetry: buildTelemetry(
            meta.userAgent,
            device,
            meta.client?.traits,
            meta.client?.telemetry,
          ) as unknown as Prisma.InputJsonValue,
        },
      });
      // Network reputation runs in the background; it never delays or fails the start.
      if (!isTest && wantsFraudChecks(def)) void this.reputation.check(response.id, meta.ip);
      return { ...(await this.stateOf(response, ctx, vendor)), token };
    } catch (e) {
      // Two simultaneous entries with the same UID: the second one is a re-entry.
      const again = vendor
        ? await this.prisma.response.findUnique({ where: { surveyId_vendorId_uid: { surveyId, vendorId: vendor.id, uid } } })
        : null;
      if (again) return this.reenter(again, vendor);
      // On the open link the second of two simultaneous entries with the same id is turned away.
      if (openLink && (await this.prisma.response.findFirst({ where: { surveyId, vendorId: null, uid }, select: { id: true } })))
        return { state: 'unavailable' as const, message: ACCESS_MESSAGE.usedId };
      throw e;
    }
  }

  /**
   * The page-order seed for a new respondent. With least-fill blocks it is chosen so the picked
   * pages are the ones shown least so far, and the exposure counts are increased (test interviews
   * read them but are not counted).
   */
  private async orderSeedFor(surveyId: string, def: SurveyDefinition, responseId: string, isTest: boolean): Promise<string> {
    if (!def.blocks?.some((b) => b.balance === 'least_fill')) return responseId;
    const rows = await this.prisma.blockExposure.findMany({ where: { surveyId } });
    const exposure = Object.fromEntries(rows.map((r) => [exposureKey(r.blockId, r.pageId), r.count]));
    const seed = leastFillSeed(def, responseId, exposure);
    if (!isTest)
      for (const [blockId, pages] of Object.entries(pickedPages(def, seed)))
        for (const pageId of pages)
          await this.prisma.blockExposure.upsert({
            where: { surveyId_blockId_pageId: { surveyId, blockId, pageId } },
            create: { surveyId, blockId, pageId, count: 1 },
            update: { count: { increment: 1 } },
          });
    return seed;
  }

  /**
   * Start or resume a telephone (CATI) interview for a call-list case (Milestone 9). The interviewer
   * reads the questions from the same runtime respondents use; the response records mode CATI and
   * the interviewer. Resuming an unfinished interview issues a new session token.
   */
  async startCati(input: {
    surveyId: string;
    uid: string;
    interviewerId: string;
    entryParams: Record<string, string>;
    /** CAPI: an interviewer runs the survey on their own phone in the interviewer app (ADR 0082). */
    mode?: 'CATI' | 'CAPI';
    telemetry?: Telemetry;
    /** CAPI: whether the interview is voice-recorded (stored like the offline app's `location.audio`). */
    audio?: 'recorded' | 'declined';
  }) {
    const survey = await this.prisma.survey.findFirst({ where: { id: input.surveyId, deletedAt: null } });
    if (!survey?.liveVersionId || survey.status !== 'LIVE') throw new ConflictException('This survey is not live');
    const existing = await this.prisma.response.findFirst({ where: { surveyId: survey.id, vendorId: null, uid: input.uid } });
    const token = randomBytes(32).toString('base64url');
    if (existing) {
      if (existing.status !== 'IN_PROGRESS') throw new ConflictException('This person has already been interviewed');
      const updated = await this.prisma.response.update({
        where: { id: existing.id },
        data: { sessionTokenHash: hashToken(token), pageShownAt: new Date(), interviewerId: input.interviewerId },
      });
      return { token, responseId: updated.id, resumed: true };
    }
    if (await this.plans.completesExhausted(survey.tenantId)) {
      throw new ConflictException("Your organization has used this month's completes on its plan");
    }
    const version = await this.prisma.surveyVersion.findUniqueOrThrow({ where: { id: survey.liveVersionId } });
    const ctx = interviewContext(version, (version.definition as unknown as SurveyDefinition).language);
    const def = ctx.def;
    const responseId = randomUUID();
    const orderSeed = await this.orderSeedFor(survey.id, def, responseId, false);
    const urlAnswers = urlVariableAnswers(def, input.entryParams);
    const firstPage = nextPageIndex(def, urlAnswers, -1, orderSeed);
    const response = await this.prisma.response.create({
      data: {
        id: responseId,
        orderSeed: orderSeed === responseId ? null : orderSeed,
        answers: urlAnswers as Prisma.InputJsonValue,
        tenantId: survey.tenantId,
        surveyId: survey.id,
        versionId: version.id,
        uid: input.uid,
        mode: input.mode ?? 'CATI',
        interviewerId: input.interviewerId,
        currentPage: firstPage,
        lastPageId: def.pages[firstPage]?.id ?? null,
        pageShownAt: new Date(),
        durationMs: 0,
        entryParams: input.entryParams as Prisma.InputJsonValue,
        sessionTokenHash: hashToken(token),
        language: ctx.look.language,
        device: input.telemetry?.device ?? 'desktop',
        ...(input.telemetry ? { telemetry: input.telemetry as unknown as Prisma.InputJsonValue } : {}),
        ...(input.audio ? { location: { audio: input.audio } } : {}),
      },
    });
    return { token, responseId: response.id, resumed: false };
  }

  /** Same UID again: resume an unfinished interview, otherwise it is a duplicate. */
  private async reenter(existing: Response, vendor: Vendor | null) {
    if (existing.status === 'IN_PROGRESS') {
      const token = randomBytes(32).toString('base64url');
      // Time away is not interview time: the clock restarts when the page is shown again.
      const updated = await this.prisma.response.update({
        where: { id: existing.id },
        data: { sessionTokenHash: hashToken(token), pageShownAt: new Date() },
      });
      return { ...(await this.stateOf(updated, await this.ctxOf(updated), vendor)), token };
    }
    return this.outcomeState(vendor, existing, 'duplicate', await this.ctxOf(existing), undefined, 'reentry');
  }

  private async rejectWithoutRecord(
    survey: Survey,
    vendor: Vendor | null,
    uid: string,
    params: Record<string, string>,
    status: OutcomeStatus,
    reason: string,
    ctx: Ctx,
    message?: string,
  ): Promise<InterviewState> {
    await this.audit.record({ tenantId: survey.tenantId }, `interview.${status}`, 'survey', survey.id, {
      reason,
      vid: vendor?.code ?? null,
      uid: uid.slice(0, 200),
    });
    const pseudo = {
      id: 'none',
      tenantId: survey.tenantId,
      surveyId: survey.id,
      uid,
      country: params.cc ?? null,
      returnUrl: null,
      entryParams: {},
      isTest: false,
    } as unknown as Response;
    return this.outcomeState(vendor, pseudo, status, ctx, message, reason);
  }

  // ---- Session ------------------------------------------------------------------------------

  private async byToken(token: string): Promise<Response> {
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new NotFoundException('Session not found');
    const r = await this.prisma.response.findUnique({ where: { sessionTokenHash: hashToken(token) } });
    if (!r) throw new NotFoundException('Session not found');
    return r;
  }

  private async ctxOf(r: Response): Promise<Ctx> {
    const v = await this.prisma.surveyVersion.findUniqueOrThrow({ where: { id: r.versionId } });
    return interviewContext(v, r.language);
  }

  private vendorOf(r: Response) {
    return r.vendorId ? this.prisma.vendor.findUnique({ where: { id: r.vendorId } }) : Promise.resolve(null);
  }

  async state(token: string): Promise<InterviewState> {
    const r = await this.byToken(token);
    return this.stateOf(r, await this.ctxOf(r), await this.vendorOf(r));
  }

  /** Switch the respondent's language (only to a language the survey offers). */
  async setLanguage(token: string, language: string): Promise<InterviewState> {
    const r = await this.byToken(token);
    const ctx = await this.ctxOf(r);
    if (!ctx.look.languages.some((l) => l.tag === language)) throw new NotFoundException('Language not available');
    const updated = await this.prisma.response.update({ where: { id: r.id }, data: { language } });
    return this.stateOf(updated, await this.ctxOf(updated), await this.vendorOf(updated));
  }

  private async outcomeState(
    vendor: Vendor | null,
    r: Response,
    status: OutcomeStatus,
    ctx: Ctx,
    message?: string,
    reason?: string,
  ): Promise<InterviewState> {
    const redirect = vendor
      ? await this.redirects.resolve(
          vendor,
          {
            responseId: r.id,
            uid: r.uid,
            country: r.country,
            returnUrl: r.returnUrl,
            entryParams: (r.entryParams ?? {}) as Record<string, string>,
          },
          status,
          { tenantId: r.tenantId, surveyId: r.surveyId, isTest: r.isTest, reason: reason ?? r.outcomeReason },
        )
      : { url: await this.openLinkRedirect(r, status) };
    let text = message ?? ctx.msg[OUTCOME_MESSAGE[status]];
    if (status === 'complete' && !message && ctx.def.thankYou) text = ctx.def.thankYou;
    // End page variants (ADR 0105), in the survey's own language only: the survey's wording, else the panel's
    // wording where the standard message was not changed. Rule messages and the survey thank-you text still win.
    let title = ctx.msg[END_TITLE[status]];
    const exp = ctx.presentation.experience;
    if (exp && ctx.look.language === (ctx.look.languages[0]?.tag ?? ctx.look.language)) {
      const own = exp.endPages?.[status as EndPageVariant];
      const panel = panelEndCopy(exp, status);
      const untouched = (k: keyof SystemMessages) => ctx.msg[k] === SYSTEM_MESSAGES[k];
      if (!message && !(status === 'complete' && ctx.def.thankYou)) {
        if (own?.message?.trim()) text = own.message.trim();
        else if (panel && untouched(OUTCOME_MESSAGE[status])) text = panel.message;
      }
      if (own?.title?.trim()) title = own.title.trim();
      else if (panel && untouched(END_TITLE[status])) title = panel.title;
    }
    // Live respondents always leave the end page: to the end link when one is set, otherwise to the Sampledge
    // site. Test responses stay on the end page so testers can read the outcome.
    // Issue #264: a designed Thank you page is the last screen for completes that have no end link of their
    // own, so it is not replaced by the Sampledge site after 5 s (its own button links onwards).
    const thanks = status === 'complete' ? thanksFor(ctx.def) : undefined;
    const stay = !r.isTest && !redirect.url && !!thanks;
    const fallback = !r.isTest && !redirect.url && !stay;
    const redirectUrl = r.isTest || stay ? null : (redirect.url ?? DEFAULT_END_REDIRECT_URL);
    const end: EndPage = {
      title,
      delaySeconds: redirectUrl ? (fallback ? END_PAGE_FALLBACK_SECONDS : END_PAGE_VENDOR_SECONDS) : 0,
      fallback,
      redirecting: ctx.msg.endRedirecting,
      continueLabel: ctx.msg.endContinue,
      stayLabel: ctx.msg.endStay,
      paused: ctx.msg.endPaused,
    };
    return {
      state: 'finished',
      status,
      message: text,
      redirectUrl,
      isTest: r.isTest,
      ...(!r.isTest && r.id !== 'none' ? { surveyId: r.surveyId } : {}),
      look: ctx.look,
      end,
      ...(thanks ? { thanks } : {}),
    };
  }

  /** Open-link respondents who complete go to the survey's redirect address, when one is set. */
  private async openLinkRedirect(r: Response, status: OutcomeStatus): Promise<string | null> {
    if (status !== 'complete' || r.isTest || r.id === 'none') return null;
    const s = await this.prisma.survey.findUnique({ where: { id: r.surveyId }, select: { access: true } });
    return readAccess(s?.access).completeRedirectUrl ?? null;
  }

  private async stateOf(r: Response, ctx: Ctx, vendor: Vendor | null): Promise<InterviewState> {
    const def = ctx.def;
    if (r.status !== 'IN_PROGRESS' || r.currentPage < 0) {
      const status = fromEnum(r.status === 'IN_PROGRESS' ? 'COMPLETE' : r.status);
      // A termination rule with its own message (e.g. why the respondent does not qualify) shows that message.
      const rule = status === 'terminate' || status === 'quality_fail' ? def.terminations.find((t) => t.id === r.outcomeReason) : undefined;
      return this.outcomeState(vendor, r, status, ctx, rule?.message?.trim() || undefined);
    }
    const answers = (r.answers ?? {}) as Answers;
    const page = def.pages[r.currentPage]!;
    const samePage = new Set(page.questions.map((q) => q.id));
    const questions: PublicQuestion[] = [];
    const contextVars = new Set<string>();
    for (const q of page.questions) {
      let dynamic = false;
      // A dynamic list fed by an earlier page that leaves nothing to choose is skipped.
      const listFromSamePage =
        (q.type === 'single' || q.type === 'multi' || q.type === 'ranking') && !!q.optionsFrom && samePage.has(q.optionsFrom.question);
      if (!listFromSamePage && hasNoOptions(withDynamicOptions(q, def, answers))) continue;
      if (q.condition) {
        const refs = references(parseCached(q.condition)).map((x) => x.name);
        dynamic = refs.some((n) => samePage.has(n));
        if (dynamic) refs.filter((n) => !samePage.has(n)).forEach((n) => contextVars.add(n));
        else if (!conditionHolds(q.condition, def, answers)) continue;
      }
      const rendered = renderQuestion(q, def, answers, r.id) as PublicQuestion;
      if (!dynamic) delete rendered.condition;
      questions.push(rendered);
    }
    const pageAnswers: Answers = {};
    for (const q of page.questions) if (answers[q.id] !== undefined) pageAnswers[q.id] = answers[q.id]!;
    const context: Answers = {};
    const lookup = contextFor(def, answers);
    // Calculated variables are worked out here; the browser only sees their current values.
    for (const v of contextVars) context[v] = (answers[v] ?? (lookup.lookup(v) as AnswerValue | undefined) ?? null) as AnswerValue;
    const first = nextPageIndex(def, answers, -1, seedOf(r));
    return {
      state: 'in_progress',
      look: ctx.look,
      survey: {
        title: def.title,
        welcome: r.currentPage === first ? def.welcome : undefined,
        welcomeImage: r.currentPage === first ? def.welcomeImage : undefined,
        intro: r.currentPage === first ? introFor(def) : undefined,
        showProgress: def.settings.showProgress,
        allowBack: def.settings.allowBack,
        language: def.language,
      },
      page: {
        id: page.id,
        title: page.title ? pipeText(page.title, def, answers) : undefined,
        description: page.description ? pipeText(page.description, def, answers) : undefined,
        image: page.image,
        ...(page.section?.cover ? { section: page.section } : {}),
        questions,
      },
      answers: pageAnswers,
      context,
      progress: progressPercent(def, r.currentPage, seedOf(r)),
      isFirstPage: r.currentPage === first,
      isTest: r.isTest,
      ...cameraOn(r.camera, ctx.msg.cameraOn),
    };
  }

  // ---- Answering ----------------------------------------------------------------------------

  async submit(token: string, pageId: string, submitted: Record<string, unknown>, signals?: PageSignals): Promise<InterviewState> {
    const r = await this.byToken(token);
    try {
      return await this.submitFor(r, pageId, submitted, signals);
    } catch (e) {
      if (e instanceof HttpException) throw e;
      return this.technicalError(r, e as Error);
    }
  }

  /**
   * An unexpected server error while answering: the interview ends as technical_error, the
   * respondent is sent back to the vendor (who can compensate them) and the vendor is told.
   * If even that fails (e.g. the database is down), the original error is rethrown.
   */
  private async technicalError(r: Response, error: Error): Promise<InterviewState> {
    const errorId = randomBytes(6).toString('hex');
    this.log.error(`Interview ${r.id} failed (error ${errorId}): ${error.message}`, error.stack);
    try {
      const n = await this.prisma.response.updateMany({
        where: { id: r.id, status: 'IN_PROGRESS' },
        data: { status: 'TECHNICAL_ERROR', outcomeReason: `error:${errorId}`, currentPage: -1, completedAt: new Date() },
      });
      if (n.count === 1) await this.redirects.outcomeRecorded(r, 'technical_error');
      const fresh = await this.prisma.response.findUniqueOrThrow({ where: { id: r.id } });
      return await this.stateOf(fresh, await this.ctxOf(fresh), await this.vendorOf(fresh));
    } catch {
      throw error;
    }
  }

  /** A photo answer: stored privately, the reference is then submitted with the page. */
  async uploadPhoto(token: string, questionId: string, data: Buffer) {
    const r = await this.byToken(token);
    const ctx = await this.ctxOf(r);
    return this.captures.uploadForResponse(r, ctx.def, questionId, data);
  }

  private async submitFor(
    r: Response,
    pageId: string,
    submitted: Record<string, unknown>,
    pageSignals?: PageSignals,
  ): Promise<InterviewState> {
    const ctx = await this.ctxOf(r);
    const def = ctx.def;
    const vendor = await this.vendorOf(r);
    if (r.status !== 'IN_PROGRESS') return this.stateOf(r, ctx, vendor);
    const page = def.pages[r.currentPage];
    if (!page || page.id !== pageId) throw new ConflictException('This page is out of date. Reload to continue.');

    const prior = (r.answers ?? {}) as Answers;
    const result = validatePage(def, page, prior, submitted, ctx.msg);
    if (!result.ok) throw new InterviewValidationError(result.errors);
    const noFile = await this.captures.missingPhotos(def, result.answers, { responseId: r.id });
    if (noFile.length) throw new InterviewValidationError(noFile.map((questionId) => ({ questionId, message: ctx.msg.photoFailed })));
    const answers: Answers = { ...prior, ...result.answers };
    const signals = addSignals(r.signals, page, result.answers, pageSignals);
    r = { ...r, signals: signals as Prisma.JsonValue };
    const now = new Date();
    const onPage = r.pageShownAt ? Math.min(MAX_PAGE_MS, Math.max(0, now.getTime() - r.pageShownAt.getTime())) : 0;
    const camera = addCamera(r.camera, page.id, pageSignals?.camera);
    const timing: Timing = {
      durationMs: (r.durationMs ?? 0) + onPage,
      lastPageId: page.id,
      signals: signals as Prisma.InputJsonValue,
      ...(camera ? { camera } : {}),
    };

    const termination = firstMatchingTermination(def, answers);
    if (termination) return this.finish(r, ctx, vendor, answers, termination.status, termination.id, timing);

    if (!r.isTest) {
      const full = await this.firstFullQuota(r.surveyId, def, answers);
      if (full) return this.finish(r, ctx, vendor, answers, 'quota_full', full, timing);
    }

    const next = nextPageIndex(def, answers, r.currentPage, seedOf(r));
    if (next === -1) return this.complete(r, ctx, vendor, answers, timing);

    const moved = await this.prisma.response.updateMany({
      where: { id: r.id, status: 'IN_PROGRESS', currentPage: r.currentPage },
      data: {
        answers: answers as Prisma.InputJsonValue,
        currentPage: next,
        pageShownAt: now,
        durationMs: timing.durationMs,
        lastPageId: def.pages[next]!.id,
        signals: timing.signals,
        ...(timing.camera ? { camera: timing.camera } : {}),
      },
    });
    if (moved.count === 0) throw new ConflictException('This page was already submitted. Reload to continue.');
    return this.stateOf({ ...r, answers: answers as Prisma.JsonValue, currentPage: next }, ctx, vendor);
  }

  async back(token: string): Promise<InterviewState> {
    const r = await this.byToken(token);
    const ctx = await this.ctxOf(r);
    const def = ctx.def;
    const vendor = await this.vendorOf(r);
    if (r.status !== 'IN_PROGRESS' || !def.settings.allowBack) return this.stateOf(r, ctx, vendor);
    const answers = (r.answers ?? {}) as Answers;
    const prev = prevPageIndex(def, answers, r.currentPage, seedOf(r));
    if (prev === -1) return this.stateOf(r, ctx, vendor);
    await this.prisma.response.update({
      where: { id: r.id },
      data: { currentPage: prev, pageShownAt: new Date(), lastPageId: def.pages[prev]!.id },
    });
    return this.stateOf({ ...r, currentPage: prev }, ctx, vendor);
  }

  private firstFullQuota(surveyId: string, def: SurveyDefinition, answers: Answers): Promise<string | null> {
    return firstFullSlot(this.prisma, surveyId, def, answers);
  }

  /** Complete the interview, counting it toward every matching quota atomically (no overfill). */
  private async complete(r: Response, ctx: Ctx, vendor: Vendor | null, answers: Answers, timing: Timing): Promise<InterviewState> {
    const def = ctx.def;
    // A fast finisher may beat the network lookup started with the interview: wait for it (it is
    // bounded by its own timeout), so the score includes what it found.
    const networkFlags = await this.reputation.settle(r.id);
    if (networkFlags) r = { ...r, networkFlags };
    // Quality is decided before the quota place is taken: an in-survey quality reject never counts.
    const assessment = await this.quality.assess(r, def, answers, timing.durationMs);
    const scored = { ...timing, ...this.quality.fields(def, assessment, r.isTest) };
    if (assessment.decision === 'reject') {
      const codes = [...new Set(assessment.flags.map((f) => f.code))].join(',');
      return this.finish(r, ctx, vendor, answers, 'quality_fail', `quality:${codes}`.slice(0, 200), scored);
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const places = r.isTest ? { ok: true as const, cells: [] } : await takeQuotaPlaces(tx, r.surveyId, def, answers);
        if (!places.ok) throw new QuotaFull(places.quotaId);
        const done = await tx.response.updateMany({
          where: { id: r.id, status: 'IN_PROGRESS' },
          data: {
            status: 'COMPLETE',
            answers: answers as Prisma.InputJsonValue,
            currentPage: -1,
            completedAt: new Date(),
            quotaCells: places.cells,
            ...scored,
          },
        });
        if (done.count === 0) throw new ConflictException('This interview has already finished.');
      });
    } catch (e) {
      if (e instanceof QuotaFull) return this.finish(r, ctx, vendor, answers, 'quota_full', e.quotaId, timing);
      throw e;
    }
    await this.quality.rememberOpenEnds(r, def, answers);
    await this.captures.settle(r.id, def, answers);
    await this.redirects.outcomeRecorded(r, 'complete');
    return this.outcomeState(vendor, r, 'complete', ctx);
  }

  private async finish(
    r: Response,
    ctx: Ctx,
    vendor: Vendor | null,
    answers: Answers,
    status: OutcomeStatus,
    reason: string,
    extra: Partial<Prisma.ResponseUpdateManyMutationInput> = {},
  ): Promise<InterviewState> {
    const changed = await this.prisma.response.updateMany({
      where: { id: r.id, status: 'IN_PROGRESS' },
      data: {
        ...extra,
        status: toEnum(status),
        outcomeReason: reason,
        answers: answers as Prisma.InputJsonValue,
        currentPage: -1,
        completedAt: new Date(),
      },
    });
    if (changed.count === 1) {
      await this.captures.settle(r.id, ctx.def, answers);
      await this.redirects.outcomeRecorded(r, status);
    }
    const fresh = await this.prisma.response.findUniqueOrThrow({ where: { id: r.id } });
    return this.stateOf(fresh, ctx, vendor);
  }
}
