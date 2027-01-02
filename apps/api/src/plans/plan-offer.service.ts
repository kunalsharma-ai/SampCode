import { createHash } from 'node:crypto';
import type { Router } from 'express';
import type { SubscriptionPlan } from '@zapx/db';
import type { z } from 'zod';
import type { AuthUser } from '../auth/auth.types';
import { type PrismaService } from '../common/prisma.service';
import { ConflictException, HttpException } from '../http/errors';
import type { RouteKit } from '../http/routes';
import {
  publicPlans,
  type Plan,
  type PlanEdit,
  type plansSaveSchema,
  type PlansSaveResult,
  type PlansStatus,
  type PublicPlans,
} from '../master/contract';
import { FEATURES } from '../super-admin/features';
import { readLimits } from '../super-admin/plan-catalog.service';
import { newPlanSchema, type PlanInput } from '../super-admin/super-admin.schemas';
import { type SuperAdminService } from '../super-admin/super-admin.service';
import { type BillingService } from './billing.service';
import { isFree } from './plan-billing.service';
import { PLANS } from './plans';

const TTL_MS = 15_000;
/** The phone app has its own list in a plan. */
const PHONE = 'mobile:';
const LIMITS = [
  ['seats', 'Team members'],
  ['interviewers', 'Interviewers'],
  ['liveSurveys', 'Live surveys at a time'],
  ['completesPerMonth', 'Completes a month'],
] as const;
/** SampCode has one switch for both of these in its screens, and a permission for each in the plan. Both are needed. */
const SIGN_ON = [
  ['sso', 'Single sign-on', 'Members sign in with the account of their own company.'],
  ['scim', 'SCIM provisioning', "Members are added and removed from the company's own directory."],
] as const;
const CATALOGUE: PlansStatus['features'] = [
  ...FEATURES.flatMap((f) => {
    if (!f.surfaces.includes('web')) return [];
    const group = { group: f.group, always: false };
    return f.key === 'sso'
      ? SIGN_ON.map(([key, label, text]) => ({ key, label, text, ...group }))
      : [{ key: f.key, label: f.label, text: f.description, ...group }];
  }),
  ...FEATURES.filter((f) => f.surfaces.includes('mobile')).map((f) => ({
    key: PHONE + f.key,
    label: f.label,
    text: f.description,
    group: 'Phone app',
    always: false,
  })),
];

const featuresOf = (r: Pick<SubscriptionPlan, 'webFeatures' | 'mobileFeatures' | 'limits'>) => {
  const limits = readLimits(r.limits);
  const on = new Set([
    ...r.webFeatures.filter((k) => k !== 'sso'),
    ...SIGN_ON.map(([k]) => k).filter((k) => limits[k] && r.webFeatures.includes('sso')),
    ...r.mobileFeatures.map((k) => PHONE + k),
  ]);
  return CATALOGUE.filter((f) => on.has(f.key)).map((f) => f.key);
};

/**
 * The plans, features and prices of SampCode for the Master Samp Console, which changes them, and for the public pages,
 * which show them (ADR 0104). The plans themselves are the ones of the Super admin page, saved by the same service.
 */
export class PlanOfferService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admin: SuperAdminService,
    private readonly billing: BillingService,
  ) {}

  private rows() {
    return this.prisma.subscriptionPlan.findMany({ orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  }

  async status(): Promise<PlansStatus> {
    const [rows, counts] = await Promise.all([this.rows(), this.prisma.tenant.groupBy({ by: ['plan'], _count: { _all: true } })]);
    const used = new Map(counts.map((c) => [c.plan, c._count._all]));
    const plans: Plan[] = await Promise.all(
      rows.map(async (r) => {
        const price = await this.billing.shownPrice(r);
        const limits = readLimits(r.limits);
        const amount = (cents: number, p: { currency: string; interval: string }) => ({
          currency: p.currency,
          every: p.interval === 'year' ? ('year' as const) : ('month' as const),
          amount: cents / 100,
        });
        return {
          id: r.code,
          name: r.name,
          text: r.description,
          prices: price ? [amount(price.priceCents, price)] : isFree(r) ? [amount(0, r)] : [],
          priceText: r.priceText,
          features: featuresOf(r),
          limits: Object.fromEntries(LIMITS.map(([key]) => [key, limits[key]])),
          points: r.points,
          public: r.public,
          active: r.active,
          highlighted: r.highlighted,
          subscribers: used.get(r.code) ?? 0,
          locked: null,
        };
      }),
    );
    return {
      // Everything a save can change; a client who joins a plan is no newer edit of it.
      version: createHash('sha256')
        .update(JSON.stringify(plans.map((p) => ({ ...p, subscribers: 0 }))))
        .digest('hex')
        .slice(0, 32),
      parts: ['name', 'text', 'prices', 'priceText', 'features', 'limits', 'points', 'public', 'active', 'highlighted', 'order'],
      canAdd: true,
      subscriptions: { on: true, canSwitch: false },
      priceAppliesTo: 'new',
      contentsApplyTo: 'all',
      pricing: { per: '', currencies: [], periods: ['month', 'year'], single: true, yearlyByMonth: false },
      features: CATALOGUE,
      limits: LIMITS.map(([key, label]) => ({ key, label, unit: '', min: 0, max: 100_000_000, unlimited: true })),
      plans,
    };
  }

  async save(actor: AuthUser, { baseVersion, change }: z.infer<typeof plansSaveSchema>): Promise<PlansSaveResult> {
    // The rows first: a change that lands in between then makes the version differ.
    const rows = await this.rows();
    const now = await this.status();
    const answer = async (outcome: PlansSaveResult['outcome'], message?: string): Promise<PlansSaveResult> => ({
      outcome,
      ...(message ? { message } : {}),
      status: await this.status(),
    });
    const conflict = () => answer('conflict', 'Someone else changed the plans. Look at them again and repeat your change.');
    if (baseVersion !== now.version) return conflict();
    if (change.kind === 'subscriptions') return answer('refused', 'SampCode always works with subscriptions');

    try {
      if (change.kind === 'order') {
        if (new Set(change.ids).size !== rows.length || change.ids.length !== rows.length || rows.some((r) => !change.ids.includes(r.code)))
          return answer('refused', 'The order must name every plan once');
        await this.admin.orderPlans(actor, change.ids);
      } else {
        const fields = problems(change.plan, now);
        if (Object.keys(fields).length) return { outcome: 'refused', message: 'Some values cannot be used', fields, status: now };
        if (change.kind === 'add') {
          const code = freeCode(change.plan.name, new Set(rows.map((r) => r.code)));
          const sortOrder = Math.min(1000, Math.max(-1, ...rows.map((r) => r.sortOrder)) + 1);
          await this.admin.createPlan(actor, newPlanSchema.parse({ code, ...input(null, change.plan), sortOrder }));
        } else {
          const row = rows.find((r) => r.code === change.id);
          if (!row) return answer('refused', 'This plan does not exist any more');
          await this.admin.updatePlan(actor, row.code, input(row, change.plan), row.updatedAt);
        }
      }
    } catch (e) {
      if (e instanceof ConflictException) return conflict();
      // Such as Stripe refusing the new price: nothing was saved then.
      if (e instanceof HttpException) return answer('refused', e.message.slice(0, 1000));
      throw e;
    }
    this.shown = null;
    return answer('applied');
  }

  /** What visitors see, kept for a moment because every public page asks for it. */
  private shown: { at: number; value: PublicPlans } | null = null;
  async public(): Promise<PublicPlans> {
    if (!this.shown || Date.now() - this.shown.at > TTL_MS) this.shown = { at: Date.now(), value: publicPlans(await this.status()) };
    return this.shown.value;
  }
}

function problems(plan: PlanEdit, now: PlansStatus) {
  const fields: Record<string, string> = {};
  const prices = plan.prices ?? [];
  if (prices.length > 1) fields.prices = 'SampCode keeps one price for each plan';
  else if (prices[0]?.every === 'quarter') fields.prices = 'Choose a price for a month or a year';
  else if (prices[0] && prices[0].amount > 1_000_000) fields.prices = 'Enter 1,000,000 or less';
  for (const k of plan.features ?? []) if (!now.features.some((f) => f.key === k)) fields[`features.${k}`] = 'SampCode has no such feature';
  for (const [k, v] of Object.entries(plan.limits ?? {})) {
    const limit = now.limits.find((l) => l.key === k);
    if (!limit) fields[`limits.${k}`] = 'SampCode has no such limit';
    else if (v !== null && (!Number.isInteger(v) || v < 0 || v > limit.max!)) fields[`limits.${k}`] = 'Enter a whole number, 0 or more';
  }
  return fields;
}

/** The whole plan as the Super admin page would send it, with the changed parts in place. */
function input(row: SubscriptionPlan | null, plan: PlanEdit): PlanInput {
  const price = plan.prices?.[0];
  const before = row ?? { webFeatures: [], mobileFeatures: [], limits: PLANS.free.limits };
  const limits = { ...readLimits(before.limits), ...(row ? {} : { sso: false, scim: false }), ...plan.limits };
  let { webFeatures, mobileFeatures } = before;
  if (plan.features) {
    const on = new Set(plan.features);
    for (const [k] of SIGN_ON) limits[k] = on.has(k);
    webFeatures = FEATURES.filter((f) => (f.key === 'sso' ? limits.sso || limits.scim : on.has(f.key))).map((f) => f.key);
    mobileFeatures = FEATURES.filter((f) => on.has(PHONE + f.key)).map((f) => f.key);
  }
  return {
    name: plan.name ?? row!.name,
    description: plan.text ?? row?.description ?? '',
    priceCents: plan.prices ? Math.round((price?.amount ?? 0) * 100) : (row?.priceCents ?? 0),
    currency: price?.currency ?? row?.currency ?? 'USD',
    interval: (price?.every ?? row?.interval) === 'year' ? 'year' : 'month',
    ...(plan.prices || !row ? { free: price?.amount === 0, sellOnline: !!price } : {}),
    limits,
    webFeatures,
    mobileFeatures,
    active: plan.active ?? row?.active ?? true,
    sortOrder: row?.sortOrder ?? 0,
    priceText: plan.priceText,
    points: plan.points,
    highlighted: plan.highlighted,
    public: plan.public ?? row?.public ?? false,
  };
}

function freeCode(name: string, taken: Set<string>) {
  const base =
    name
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 34) || 'plan';
  const start = base.length < 2 ? `plan-${base}` : base;
  for (let n = 1; ; n++) {
    const code = n === 1 ? start : `${start}-${n}`;
    if (!taken.has(code)) return code;
  }
}

/** The plans for SampCode's own public pages, in the shape every Sampledge website reads. */
export function planOfferRoutes(r: Router, svc: PlanOfferService, kit: RouteKit) {
  r.get(
    '/api/public/plan-catalogue',
    ...kit.route(
      {
        controller: 'WebsiteController',
        handler: 'planCatalogue',
        method: 'get',
        public: true,
        throttle: { limit: 120, ttl: 60_000 },
        headers: [['Cache-Control', 'public, max-age=30']],
      },
      () => svc.public(),
    ),
  );
}
