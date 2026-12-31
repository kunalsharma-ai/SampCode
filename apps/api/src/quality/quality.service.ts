import { BadRequestException, NotFoundException } from '../http/errors';
import { createHmac } from 'node:crypto';
import { type Prisma, type Response } from '@zapx/db';
import { prepareSurvey } from '@zapx/logic-engine';
import { releaseQuotaPlaces, takeQuotaPlaces } from '../quotas/quota-places';
import {
  MIN_COMPLETES_FOR_MEDIAN,
  assessQuality,
  fieldwork,
  openEndFingerprints,
  qualityDecision,
  type BrowserSignals,
  type FieldworkRow,
  type FraudInput,
  type FieldworkStatus,
  type QualityDecision,
  type QualityResult,
} from '@zapx/quality-core';
import { allQuestions, qualitySettingsOf, type Answers, type SurveyDefinition } from '@zapx/survey-schema';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { type WebhookService } from '../integrations/webhook.service';
import { type RedirectService } from '../integrations/redirect.service';
import type { AuthUser } from '../auth/auth.types';
import { type CaptureService } from '../captures/capture.service';
import { signingKey } from '../common/signing-keys';
import { createManySkipDuplicates } from '../common/mongo-compat';
import { assertNotArchived } from '../surveys/archived';

type Db = Prisma.TransactionClient | PrismaService;

export type ScoredFor = Pick<Response, 'id' | 'surveyId' | 'isTest' | 'ipHash'> &
  Partial<Pick<Response, 'tenantId' | 'deviceHash' | 'signals' | 'geoCountry' | 'country' | 'networkFlags'>>;

/** Browser traits the runtime reports for the device check. Only their keyed hash is kept. */
export type DeviceTraits = Record<string, string | number | boolean>;

export interface Assessment extends QualityResult {
  decision: QualityDecision;
}

/** Interview time on one page is capped, so a respondent who left the tab open is not a slow outlier forever. */
export const MAX_PAGE_MS = 30 * 60 * 1000;

export type ReviewFilter = 'pending' | 'accepted' | 'rejected' | 'flagged';

export class QualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redirects: RedirectService,
    private readonly access: AccessService,
    private readonly webhooks: WebhookService,
    private readonly captures: CaptureService,
  ) {}

  /**
   * Keyed hash of the respondent's network address, scoped to the organization. The address itself
   * is never stored, and the hash cannot be compared across organizations.
   */
  networkHash(tenantId: string, ip: string | undefined): string | null {
    if (!ip) return null;
    const key = signingKey('network-hash', (legacy) => createHmac('sha256', legacy).update('zapx:network-hash').digest());
    return createHmac('sha256', key).update(`${tenantId}:${ip}`).digest('hex').slice(0, 32);
  }

  private key(purpose: 'zapx:device-hash') {
    return signingKey('device-hash', (legacy) => createHmac('sha256', legacy).update(purpose).digest());
  }

  /**
   * Keyed hash of the browser's traits (screen, time zone, languages, platform, cores, user agent).
   * Two browsers with the same traits look like one device: a signal for review, never proof.
   */
  deviceHash(tenantId: string, userAgent: string | undefined, traits: DeviceTraits | undefined): string | null {
    if (!traits || Object.keys(traits).length < 3) return null;
    const canonical = Object.keys(traits)
      .sort()
      .slice(0, 20)
      .map((k) => `${k.slice(0, 20)}=${String(traits[k]).slice(0, 100)}`)
      .join('|');
    return createHmac('sha256', this.key('zapx:device-hash'))
      .update(`${tenantId}:${(userAgent ?? '').slice(0, 500)}:${canonical}`)
      .digest('hex')
      .slice(0, 32);
  }

  /** Score a complete before it is recorded. Test respondents are scored but never compared with real ones. */
  async assess(
    r: ScoredFor,
    def: SurveyDefinition,
    answers: Answers,
    durationMs: number | null,
    db: Db = this.prisma,
    capi?: FraudInput['capi'],
  ): Promise<Assessment> {
    const settings = qualitySettingsOf(def);
    if (!settings.enabled) return { score: 100, flags: [], decision: 'pass' };

    let medianMs: number | null = null;
    let duplicateOpenEnds = new Set<string>();
    let sameNetworkCompletes = 0;
    const fraud: FraudInput = { browser: (r.signals ?? {}) as BrowserSignals, ...(capi ? { capi } : {}) };
    if (r.networkFlags?.length) fraud.network = r.networkFlags;
    if (r.geoCountry) {
      const declared = r.country && /^[A-Za-z]{2}$/.test(r.country) ? [r.country.toUpperCase()] : [];
      fraud.geo = { country: r.geoCountry, expected: settings.countries.length ? settings.countries : declared };
    }
    if (!r.isTest) {
      medianMs = await medianDuration(db, r.surveyId, r.id);

      const prints = openEndFingerprints(def, answers);
      if (prints.length) {
        const seen = await db.openEndFingerprint.findMany({
          where: { surveyId: r.surveyId, responseId: { not: r.id }, OR: prints.map((p) => ({ questionId: p.questionId, hash: p.hash })) },
          select: { questionId: true },
        });
        duplicateOpenEnds = new Set(seen.map((s) => s.questionId));
      }
      if (settings.sameNetwork && r.ipHash) {
        sameNetworkCompletes = await db.response.count({
          where: { surveyId: r.surveyId, ipHash: r.ipHash, status: 'COMPLETE', isTest: false, id: { not: r.id } },
        });
      }
      if (settings.fraud && r.deviceHash) {
        fraud.sameDeviceCompletes = await db.response.count({
          where: { surveyId: r.surveyId, deviceHash: r.deviceHash, status: 'COMPLETE', isTest: false, id: { not: r.id } },
        });
      }
      if (settings.fraud && r.tenantId && (r.deviceHash || r.ipHash)) {
        const hits = await db.fraudBlock.findMany({
          where: {
            tenantId: r.tenantId,
            OR: [
              ...(r.deviceHash ? [{ kind: 'device', hash: r.deviceHash }] : []),
              ...(r.ipHash ? [{ kind: 'network', hash: r.ipHash }] : []),
            ],
          },
          select: { kind: true },
        });
        fraud.blocked = { device: hits.some((h) => h.kind === 'device'), network: hits.some((h) => h.kind === 'network') };
      }
    }
    const result = assessQuality({ def, answers, durationMs, medianMs, duplicateOpenEnds, sameNetworkCompletes, fraud });
    return { ...result, decision: qualityDecision(settings, result.score) };
  }

  /** Fields to store with a scored interview. No score when quality scoring is off for the survey. */
  fields(def: SurveyDefinition, a: Assessment, isTest: boolean) {
    return {
      qualityScore: qualitySettingsOf(def).enabled ? a.score : null,
      qualityFlags: a.flags as unknown as Prisma.InputJsonValue,
      reviewState: (a.decision === 'review' && !isTest ? 'PENDING' : 'NONE') as Response['reviewState'],
    };
  }

  /** Remember long open answers so later respondents giving the same text are flagged. */
  async rememberOpenEnds(r: ScoredFor, def: SurveyDefinition, answers: Answers, db: Db = this.prisma) {
    if (r.isTest) return;
    const prints = openEndFingerprints(def, answers);
    if (prints.length === 0) return;
    await createManySkipDuplicates(
      db.openEndFingerprint,
      'OpenEndFingerprint',
      prints.map((p) => ({ surveyId: r.surveyId, questionId: p.questionId, hash: p.hash, responseId: r.id })),
    );
  }

  // ---- Review queue ---------------------------------------------------------------------------

  private async survey(user: AuthUser, surveyId: string) {
    const s = await this.prisma.survey.findFirst({ where: { id: surveyId, ...this.access.surveys(user) } });
    if (!s) throw new NotFoundException('Survey not found');
    assertNotArchived(s);
    return s;
  }

  async queue(user: AuthUser, surveyId: string, filter: ReviewFilter, take: number) {
    await this.survey(user, surveyId);
    const where: Prisma.ResponseWhereInput = { surveyId, isTest: false };
    if (filter === 'pending') Object.assign(where, { reviewState: 'PENDING', status: 'COMPLETE' });
    if (filter === 'accepted') where.reviewState = 'ACCEPTED';
    if (filter === 'rejected') where.reviewState = 'REJECTED';
    if (filter === 'flagged') Object.assign(where, { qualityScore: { lt: 100 } });
    const rows = await this.prisma.forTenant(user.tenantId).response.findMany({
      where,
      orderBy: [{ qualityScore: 'asc' }, { completedAt: 'asc' }],
      take,
      select: {
        id: true,
        uid: true,
        status: true,
        mode: true,
        outcomeReason: true,
        qualityScore: true,
        qualityFlags: true,
        reviewState: true,
        reviewNote: true,
        reviewedAt: true,
        durationMs: true,
        completedAt: true,
        answers: true,
        versionId: true,
        location: true,
        evidence: true,
        vendor: { select: { code: true } },
        interviewer: { select: { name: true } },
      },
    });
    const versions = await this.prisma.surveyVersion.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.versionId))] } } });
    const openIds = new Map(
      versions.map((v) => [
        v.id,
        allQuestions(prepareSurvey(v.definition as unknown as SurveyDefinition))
          .filter((q) => q.type === 'open')
          .map((q) => q.id),
      ]),
    );
    const counts = await this.prisma.response.groupBy({
      by: ['reviewState'],
      where: { surveyId, isTest: false, OR: [{ reviewState: { not: 'PENDING' } }, { status: 'COMPLETE' }] },
      _count: true,
    });
    const captures = await this.captures.ofResponses(
      user.tenantId,
      rows.map((r) => r.id),
    );
    const photoIds = new Map(
      versions.map((v) => [
        v.id,
        allQuestions(prepareSurvey(v.definition as unknown as SurveyDefinition))
          .filter((q) => q.type === 'photo')
          .map((q) => q.id),
      ]),
    );
    const signatureIds = new Map(
      versions.map((v) => [
        v.id,
        allQuestions(prepareSurvey(v.definition as unknown as SurveyDefinition))
          .filter((q) => q.type === 'signature')
          .map((q) => q.id),
      ]),
    );
    return {
      counts: Object.fromEntries(counts.map((c) => [c.reviewState.toLowerCase(), c._count])),
      items: rows.map(({ answers, versionId, ...r }) => ({
        ...r,
        // Photo answers with their files, and the interview recording when there is one.
        photos: (photoIds.get(versionId) ?? []).flatMap((questionId) => {
          const c = captures.get(r.id)?.find((x) => x.kind === 'photo' && x.ref === (answers as Answers)[questionId]);
          return c ? [{ questionId, ...c }] : [];
        }),
        recording: captures.get(r.id)?.find((x) => x.kind === 'audio') ?? null,
        signatures: (signatureIds.get(versionId) ?? [])
          .map((id) => ({ questionId: id, strokes: (answers as Answers)[id] }))
          .filter((o): o is { questionId: string; strokes: string } => typeof o.strokes === 'string' && o.strokes !== ''),
        openEnds: (openIds.get(versionId) ?? [])
          .map((id) => ({ questionId: id, text: (answers as Answers)[id] }))
          .filter((o): o is { questionId: string; text: string } => typeof o.text === 'string' && o.text !== ''),
      })),
    };
  }

  async decide(user: AuthUser, surveyId: string, ids: string[], decision: 'accept' | 'reject', note: string | undefined, block = false) {
    await this.survey(user, surveyId);
    const result = { accepted: 0, rejected: 0, skipped: 0, blocked: 0 };
    for (const id of ids) {
      const r = await this.prisma.forTenant(user.tenantId).response.findFirst({ where: { id, surveyId } });
      if (!r || r.status !== 'COMPLETE' || r.reviewState === 'REJECTED') {
        result.skipped++;
        continue;
      }
      if (decision === 'accept') {
        const n = await this.prisma.response.updateMany({
          where: { id, status: 'COMPLETE', reviewState: { not: 'REJECTED' } },
          data: { reviewState: 'ACCEPTED', reviewedAt: new Date(), reviewedById: user.id, reviewNote: note ?? null },
        });
        if (n.count === 1) {
          result.accepted++;
          await this.audit.record(user, 'quality.accept', 'response', id, { uid: r.uid, score: r.qualityScore, note: note ?? null });
          await this.decided(r, 'accepted');
        } else result.skipped++;
        continue;
      }
      const rejected = await this.prisma.$transaction(async (tx) => {
        const n = await tx.response.updateMany({
          where: { id, status: 'COMPLETE', reviewState: { not: 'REJECTED' } },
          data: {
            status: 'QUALITY_FAIL',
            outcomeReason: 'quality_review',
            reviewState: 'REJECTED',
            reviewedAt: new Date(),
            reviewedById: user.id,
            reviewNote: note ?? null,
          },
        });
        if (n.count === 0) return false;
        if (!r.isTest) {
          const version = await tx.surveyVersion.findUniqueOrThrow({ where: { id: r.versionId } });
          await releaseQuotaPlaces(tx, surveyId, version.definition as unknown as SurveyDefinition, r);
        }
        await this.audit.record(user, 'quality.reject', 'response', id, { uid: r.uid, score: r.qualityScore, note: note ?? null }, tx);
        return true;
      });
      if (!rejected) {
        result.skipped++;
        continue;
      }
      result.rejected++;
      if (block && !r.isTest) result.blocked += await this.block(user, r, note);
      await this.redirects.outcomeRecorded(r, 'quality_fail');
      await this.decided(r, 'rejected');
    }
    return result;
  }

  /**
   * Blueprint phase 3: put a quality-failed interview back as a complete (an upheld appeal). It is
   * counted toward its quotas again, and refused when one of them is full: the server never overfills.
   */
  async reinstate(user: AuthUser, surveyId: string, responseId: string, note: string | undefined) {
    await this.survey(user, surveyId);
    const r = await this.prisma.forTenant(user.tenantId).response.findFirst({ where: { id: responseId, surveyId } });
    if (!r) throw new NotFoundException('Interview not found');
    if (r.status !== 'QUALITY_FAIL') throw new BadRequestException('Only interviews that failed the quality checks can be reinstated');
    const version = await this.prisma.surveyVersion.findUniqueOrThrow({ where: { id: r.versionId } });
    const def = version.definition as unknown as SurveyDefinition;
    await this.prisma.$transaction(async (tx) => {
      let cells: string[] = [];
      if (!r.isTest) {
        const places = await takeQuotaPlaces(tx, surveyId, def, (r.answers ?? {}) as Answers);
        if (!places.ok) throw new BadRequestException(`Quota ${places.quotaId} is full, so this interview cannot be counted as a complete`);
        cells = places.cells;
      }
      const n = await tx.response.updateMany({
        where: { id: r.id, status: 'QUALITY_FAIL' },
        data: {
          status: 'COMPLETE',
          quotaCells: cells,
          outcomeReason: null,
          reviewState: 'ACCEPTED',
          reviewedAt: new Date(),
          reviewedById: user.id,
          reviewNote: note ?? null,
        },
      });
      if (n.count === 0) throw new BadRequestException('The interview changed meanwhile; reload and try again');
      await this.audit.record(
        user,
        'quality.reinstate',
        'response',
        r.id,
        { uid: r.uid, previous: r.outcomeReason, note: note ?? null },
        tx,
      );
    });
    await this.decided(r, 'accepted');
  }

  // ---- Block list (Milestone 12) -----------------------------------------------------------------

  /** Block the device and network of a rejected response in every survey of the organization. */
  private async block(user: AuthUser, r: Pick<Response, 'id' | 'uid' | 'deviceHash' | 'ipHash'>, note: string | undefined) {
    let n = 0;
    for (const [kind, hash] of [
      ['device', r.deviceHash],
      ['network', r.ipHash],
    ] as const) {
      if (!hash) continue;
      const created = await createManySkipDuplicates(this.prisma.fraudBlock, 'FraudBlock', [
        { tenantId: user.tenantId, kind, hash, responseId: r.id, note: note ?? null, createdById: user.id },
      ]);
      n += created.count;
    }
    if (n) await this.audit.record(user, 'fraud.block', 'response', r.id, { uid: r.uid, entries: n });
    return n;
  }

  async blocks(user: AuthUser) {
    const rows = await this.prisma.fraudBlock.findMany({ where: { tenantId: user.tenantId }, orderBy: { createdAt: 'desc' }, take: 500 });
    const responses = await this.prisma.response.findMany({
      where: { tenantId: user.tenantId, id: { in: rows.map((b) => b.responseId).filter((x): x is string => !!x) } },
      select: { id: true, uid: true, survey: { select: { name: true } } },
    });
    const people = await this.prisma.user.findMany({
      where: { tenantId: user.tenantId, id: { in: rows.map((b) => b.createdById).filter((x): x is string => !!x) } },
      select: { id: true, name: true },
    });
    return rows.map((b) => {
      const resp = responses.find((x) => x.id === b.responseId);
      return {
        id: b.id,
        kind: b.kind,
        note: b.note,
        createdAt: b.createdAt,
        createdBy: people.find((p) => p.id === b.createdById)?.name ?? null,
        from: resp ? { uid: resp.uid, survey: resp.survey.name } : null,
      };
    });
  }

  async unblock(user: AuthUser, id: string) {
    const n = await this.prisma.fraudBlock.deleteMany({ where: { id, tenantId: user.tenantId } });
    if (n.count === 0) throw new NotFoundException('Block not found');
    await this.audit.record(user, 'fraud.unblock', 'fraud_block', id, {});
  }

  private async decided(
    r: { id: string; tenantId: string; surveyId: string; uid: string; isTest: boolean; qualityScore: number | null },
    decision: 'accepted' | 'rejected',
  ) {
    if (r.isTest) return;
    const s = await this.prisma.survey.findUnique({ where: { id: r.surveyId }, select: { projectId: true } });
    await this.webhooks.emit(r.tenantId, 'response.review_decided', {
      responseId: r.id,
      surveyId: r.surveyId,
      projectId: s?.projectId ?? null,
      uid: r.uid,
      decision,
      status: decision === 'rejected' ? 'quality_fail' : 'complete',
      qualityScore: r.qualityScore,
    });
  }

  // ---- Fieldwork dashboard ----------------------------------------------------------------------

  async fieldwork(user: AuthUser, surveyId: string) {
    await this.survey(user, surveyId);
    // One grouped pass in MongoDB instead of reading every respondent row (2026-12-31 performance work: 40,000
    // responses took 1.8 s, polled every minute by the fieldwork strip). Rows that agree on every field the
    // summary uses are counted together; lengths and quality scores are kept per row, so the medians and
    // averages below are exactly those of fieldwork() over all rows.
    const groups = (await this.prisma.response.aggregateRaw({
      pipeline: [
        { $match: { tenantId: user.tenantId, surveyId, isTest: false } },
        {
          $group: {
            _id: {
              v: { $ifNull: ['$vendorId', null] },
              i: { $ifNull: ['$interviewerId', null] },
              s: '$status',
              r: '$reviewState',
              m: '$mode',
              // Drop-off is only counted for unfinished interviews, so other rows need not be split by page.
              p: { $cond: [{ $in: ['$status', ['PARTIAL', 'IN_PROGRESS']] }, { $ifNull: ['$lastPageId', null] }, null] },
            },
            n: { $sum: 1 },
            d: {
              $push: {
                $cond: [{ $eq: ['$status', 'COMPLETE'] }, [{ $ifNull: ['$durationMs', null] }, { $ifNull: ['$qualityScore', null] }], null],
              },
            },
          },
        },
      ],
    })) as unknown as Array<{
      _id: { v: string | null; i: string | null; s: string; r: string; m: string; p: string | null };
      n: number;
      d: Array<[number | null, number | null] | null>;
    }>;
    const vendorIds = [...new Set(groups.map((g) => g._id.v).filter((v): v is string => !!v))];
    const interviewerIds = [...new Set(groups.map((g) => g._id.i).filter((v): v is string => !!v))];
    const [vendors, interviewers] = await Promise.all([
      vendorIds.length ? this.prisma.vendor.findMany({ where: { id: { in: vendorIds } }, select: { id: true, code: true } }) : [],
      interviewerIds.length ? this.prisma.user.findMany({ where: { id: { in: interviewerIds } }, select: { id: true, name: true } }) : [],
    ]);
    const codeOf = new Map(vendors.map((v) => [v.id, v.code]));
    const nameOf = new Map(interviewers.map((u) => [u.id, u.name]));
    const rows: FieldworkRow[] = [];
    const modes = { cawi: 0, capi: 0, cati: 0 };
    for (const g of groups) {
      const n = Number(g.n);
      const k = g._id;
      const vendorCode = k.v ? codeOf.get(k.v) : undefined;
      const interviewer = k.i ? nameOf.get(k.i) : undefined;
      const base = {
        status: k.s.toLowerCase() as FieldworkStatus,
        vendor: vendorCode ?? (interviewer !== undefined ? `CAPI · ${interviewer}` : null),
        reviewState: k.r.toLowerCase() as FieldworkRow['reviewState'],
        lastPageId: k.p,
      };
      for (let j = 0; j < n; j++) {
        const pair = g.d[j];
        rows.push({ ...base, durationMs: pair?.[0] ?? null, qualityScore: pair?.[1] ?? null });
      }
      if (k.m === 'CAWI') modes.cawi += n;
      else if (k.m === 'CAPI') modes.capi += n;
      else if (k.m === 'CATI') modes.cati += n;
    }
    return { ...fieldwork(rows), modes };
  }
}

/**
 * Median duration of the survey's other real completes (as PostgreSQL's percentile_cont(0.5)), or
 * null below MIN_COMPLETES_FOR_MEDIAN. Reads only the one or two middle rows.
 */
async function medianDuration(db: Db, surveyId: string, exceptId: string): Promise<number | null> {
  const where = { surveyId, status: 'COMPLETE' as const, isTest: false, durationMs: { not: null }, id: { not: exceptId } };
  const n = await db.response.count({ where });
  if (n < MIN_COMPLETES_FOR_MEDIAN || n === 0) return null;
  const mid = await db.response.findMany({
    where,
    orderBy: { durationMs: 'asc' },
    skip: Math.floor((n - 1) / 2),
    take: n % 2 ? 1 : 2,
    select: { durationMs: true },
  });
  const v = mid.map((x) => Number(x.durationMs));
  return v.length === 2 ? (v[0]! + v[1]!) / 2 : (v[0] ?? null);
}
