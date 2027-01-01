import type { Router } from 'express';
import { offerCost, offerRowFor, offerTarget, readOffers, type VendorOfferRow } from '@zapx/survey-schema';
import { NotFoundException } from '../http/errors';
import type { RouteKit } from '../http/routes';
import { type PrismaService } from '../common/prisma.service';
import { type AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';
import { readCountries, type SurveyCountry } from '../surveys/survey-countries';
import { sortVendors } from './vendors.controller';

/** Days of daily figures in a vendor's report. */
const DAYS = 14;
/** Respondent rows listed in a vendor's report (newest first). */
const REPORT_ROWS = 500;
/** Completes read for the median interview length. */
const MAX_ROWS = 20_000;

const QUALITY = new Set(['QUALITY_FAIL', 'SECURITY_REJECT', 'DUPLICATE']);
const day = (d: Date) => d.toISOString().slice(0, 10);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

interface Counts {
  starts: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  qualityFail: number;
  inProgress: number;
}
const zero = (): Counts => ({ starts: 0, completes: 0, terminates: 0, quotaFull: 0, qualityFail: 0, inProgress: 0 });
function add(c: Counts, status: string, n: number) {
  c.starts += n;
  if (status === 'COMPLETE') c.completes += n;
  else if (status === 'TERMINATE') c.terminates += n;
  else if (status === 'QUOTA_FULL') c.quotaFull += n;
  else if (status === 'IN_PROGRESS') c.inProgress += n;
  else if (QUALITY.has(status)) c.qualityFail += n;
}

/**
 * Live status of every vendor on a survey for its card (ADR 0086): starts, completes against the vendor's
 * offered completes, terminates, quota full, quality and security rejects, actual incidence and interview
 * length against the offered IR and LOI, and the cost at the offered CPIs. Test responses are left out.
 * `report` is one vendor's own report: the same figures, the last 14 days and its respondents only.
 */
export class VendorStatsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  private async survey(user: AuthUser, id: string) {
    const s = await this.prisma.survey.findFirst({
      where: { id, ...this.access.surveys(user) },
      select: { id: true, projectId: true, countries: true },
    });
    if (!s) throw new NotFoundException('Survey not found');
    return { ...s, countries: readCountries(s.countries).list };
  }

  /**
   * `serves` are the survey's countries this vendor sends to. Each gets its own line, also when it was added
   * after the vendor's offer was made (Kunal, 2027-01-01): before, only the offer's countries were listed and
   * respondents from a later country were counted in the offer's only line.
   */
  private static figures(
    offers: VendorOfferRow[],
    serves: SurveyCountry[],
    rows: Array<{ country: string | null; status: string; n: number }>,
    loiSeconds: number | null,
  ) {
    // An all-countries line in the offer stands for every country without a line of its own.
    const listed = offers.some((o) => o.country === '') ? [] : serves.map((c) => c.code);
    const total = zero();
    const byCountry = new Map<string, Counts>();
    for (const r of rows) {
      add(total, r.status, r.n);
      // Respondents from a country the offer does not list are shown under their own country code.
      const cc = (r.country ?? '').toUpperCase();
      const key = listed.includes(cc) ? cc : (offerRowFor(offers, r.country)?.country ?? cc);
      const c = byCountry.get(key) ?? zero();
      add(c, r.status, r.n);
      byCountry.set(key, c);
    }
    const completesByCountry: Record<string, number> = {};
    for (const r of rows)
      if (r.status === 'COMPLETE')
        completesByCountry[(r.country ?? '').toUpperCase()] = (completesByCountry[(r.country ?? '').toUpperCase()] ?? 0) + r.n;
    const money = offerCost(offers, completesByCountry);
    const target = offerTarget(offers);
    const countries = [...new Set([...listed, ...offers.map((o) => o.country), ...byCountry.keys()])].map((country) => {
      const c = byCountry.get(country) ?? zero();
      const o = offers.find((x) => x.country === country) ?? null;
      return {
        country,
        offer: o,
        /** The CPI the cost uses while this country has no line of its own in the offer. */
        fallbackCpi: o ? null : (offerRowFor(offers, country)?.cpi ?? null),
        target: serves.find((x) => x.code === country)?.target ?? null,
        ...c,
        incidence: pct(c.completes, c.completes + c.terminates),
        progress: o?.completes ? pct(c.completes, o.completes) : null,
      };
    });
    return {
      ...total,
      target,
      progress: target ? pct(total.completes, target) : null,
      incidence: pct(total.completes, total.completes + total.terminates),
      conversion: pct(total.completes, total.starts),
      medianLoiMinutes: loiSeconds === null ? null : Math.round((loiSeconds / 60) * 10) / 10,
      cost: money.cost,
      cpi: money.cpi,
      unpricedCompletes: money.unpriced,
      countries,
    };
  }

  /** Every vendor of the survey, in card order. */
  async list(user: AuthUser, surveyId: string) {
    const s = await this.survey(user, surveyId);
    const vendors = sortVendors(await this.prisma.vendor.findMany({ where: { projectId: s.projectId, ...this.access.vendors(user) } }));
    const real = { surveyId, isTest: false };
    const [grouped, done] = await Promise.all([
      this.prisma.response.groupBy({
        by: ['vendorId', 'country', 'status'],
        where: { ...real, vendorId: { not: null } },
        _count: { _all: true },
      }),
      // Interview lengths of the newest completes, worked out and grouped per vendor in MongoDB (2026-12-31
      // performance work: reading and sorting 20,000 rows here took 0.6 s of the 1.3 s this call used to take).
      this.prisma.response.aggregateRaw({
        pipeline: [
          { $match: { tenantId: user.tenantId, surveyId, isTest: false, status: 'COMPLETE', vendorId: { $ne: null } } },
          { $sort: { startedAt: -1 } },
          { $limit: MAX_ROWS },
          { $match: { completedAt: { $ne: null } } },
          { $group: { _id: '$vendorId', s: { $push: { $divide: [{ $subtract: ['$completedAt', '$startedAt'] }, 1000] } } } },
        ],
      }) as unknown as Promise<Array<{ _id: string; s: number[] }>>,
    ]);
    const lengthsOf = new Map(done.map((d) => [d._id, d.s.map(Number)]));
    return {
      generatedAt: new Date(),
      vendors: vendors.map((v) => {
        const lengths = (lengthsOf.get(v.id) ?? []).filter((x) => x > 0 && x < 86_400);
        const rows = grouped.filter((g) => g.vendorId === v.id).map((g) => ({ country: g.country, status: g.status, n: g._count._all }));
        return {
          vendorId: v.id,
          ...VendorStatsController.figures(
            readOffers(v.offers),
            s.countries.filter((c) => c.vendorIds.includes(v.id)),
            rows,
            median(lengths),
          ),
        };
      }),
    };
  }

  /** One vendor's own report: its figures, its last 14 days and its respondents (newest first). */
  async report(user: AuthUser, surveyId: string, vendorId: string) {
    const s = await this.survey(user, surveyId);
    const v = await this.prisma.vendor.findFirst({ where: { id: vendorId, projectId: s.projectId, ...this.access.vendors(user) } });
    if (!v) throw new NotFoundException('Vendor not found');
    const real = { surveyId, isTest: false, vendorId };
    const since = new Date(Date.now() - (DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);
    const [grouped, done, recent, respondents] = await Promise.all([
      this.prisma.response.groupBy({ by: ['country', 'status'], where: real, _count: { _all: true } }),
      this.prisma.response.findMany({
        where: { ...real, status: 'COMPLETE' },
        select: { startedAt: true, completedAt: true },
        orderBy: { startedAt: 'desc' },
        take: MAX_ROWS,
      }),
      this.prisma.response.findMany({
        where: { ...real, startedAt: { gte: since } },
        select: { startedAt: true, status: true, completedAt: true },
        take: MAX_ROWS,
      }),
      this.prisma.response.findMany({
        where: real,
        select: {
          id: true,
          uid: true,
          country: true,
          status: true,
          outcomeReason: true,
          startedAt: true,
          completedAt: true,
          durationMs: true,
          reviewState: true,
        },
        orderBy: { startedAt: 'desc' },
        take: REPORT_ROWS,
      }),
    ]);
    const lengths = done
      .map((r) => (r.completedAt ? (r.completedAt.getTime() - r.startedAt.getTime()) / 1000 : -1))
      .filter((x) => x > 0 && x < 86_400);
    const daily = new Map<string, { date: string; starts: number; completes: number; terminates: number }>();
    for (let i = 0; i < DAYS; i++) {
      const d = day(new Date(since.getTime() + i * 86_400_000));
      daily.set(d, { date: d, starts: 0, completes: 0, terminates: 0 });
    }
    for (const r of recent) {
      const e = daily.get(day(r.startedAt));
      if (e) {
        e.starts++;
        if (r.status === 'TERMINATE') e.terminates++;
      }
      const c = r.status === 'COMPLETE' && r.completedAt ? daily.get(day(r.completedAt)) : undefined;
      if (c) c.completes++;
    }
    const total = grouped.reduce((t, g) => t + g._count._all, 0);
    return {
      generatedAt: new Date(),
      vendor: { id: v.id, name: v.name, code: v.code, contactPerson: v.contactPerson, offerNotes: v.offerNotes },
      ...VendorStatsController.figures(
        readOffers(v.offers),
        s.countries.filter((c) => c.vendorIds.includes(v.id)),
        grouped.map((g) => ({ country: g.country, status: g.status, n: g._count._all })),
        median(lengths),
      ),
      daily: [...daily.values()],
      respondents: respondents.map((r) => ({
        ...r,
        loiMinutes: r.completedAt ? Math.round(((r.completedAt.getTime() - r.startedAt.getTime()) / 60_000) * 10) / 10 : null,
      })),
      respondentsShown: respondents.length,
      respondentsTotal: total,
    };
  }
}

/** Express routes of VendorStatsController (mounted by src/http/app.ts). */
export function vendorStatsControllerRoutes(r: Router, c: VendorStatsController, kit: RouteKit) {
  r.get(
    '/api/surveys/:id/vendor-stats',
    ...kit.route({ controller: 'VendorStatsController', handler: 'list', method: 'get' }, (req) =>
      c.list(req.user as AuthUser, req.params.id),
    ),
  );
  r.get(
    '/api/surveys/:id/vendor-stats/:vendorId',
    ...kit.route({ controller: 'VendorStatsController', handler: 'report', method: 'get' }, (req) =>
      c.report(req.user as AuthUser, req.params.id, req.params.vendorId),
    ),
  );
}
