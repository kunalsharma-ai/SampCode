// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** Plans, features and prices: kept by each application, changed from the Master Console, read by the websites. See docs/plans-contract.md. */

const key = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/);
const label = z.string().trim().min(1).max(160);
const planId = z.string().min(1).max(200);
const currency = z.string().regex(/^[A-Z]{3}$/, 'Enter three letters, such as INR');
/** Before tax, in the main unit: 499 or 499.5, never in paise or cents. */
export const amountSchema = z
  .number('Enter a number')
  .min(0, 'Enter 0 or more')
  .max(1_000_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Use two decimals at most');
export const PRICE_PERIODS = ['month', 'quarter', 'year'] as const;
export type PricePeriod = (typeof PRICE_PERIODS)[number];
/** `amount` is what is paid for the whole period: a year for 4,990 is { every: 'year', amount: 4990 }. */
export const planPriceSchema = z.object({ currency, every: z.enum(PRICE_PERIODS), amount: amountSchema });
export type PlanPrice = z.infer<typeof planPriceSchema>;

/** In the manifest. Left out by an application whose plans cannot be changed from here yet. */
export const plansOfferSchema = z.object({
  /** A read scope of the area "plans". */
  readScope: z.string().max(64),
  /** A write scope of the area "plans". */
  writeScope: z.string().max(64),
});

/** The parts of a plan that an application may be able to keep. */
export const PLAN_PARTS = [
  'name',
  'text',
  'prices',
  'priceText',
  'features',
  'limits',
  'points',
  'public',
  'active',
  'highlighted',
  'order',
] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];

const prices = z
  .array(planPriceSchema)
  .max(60)
  .refine((v) => new Set(v.map((x) => `${x.currency} ${x.every}`)).size === v.length, 'One price for each currency and period');
export const planSchema = z.object({
  id: planId,
  name: z.string().trim().min(1, 'Enter a name').max(80),
  text: z.string().trim().max(500),
  prices,
  /** Shown instead of an amount, such as "On request". Empty when the prices speak for themselves. */
  priceText: z.string().trim().max(80),
  /** Keys of the included features. Everything else in the catalogue is switched off in this plan. */
  features: z.array(key).max(600),
  /** By key. Null means "no limit". */
  limits: z.record(key, z.number().nullable()),
  /** Selling points in plain words, one on each line of the website. They switch nothing on or off. */
  points: z.array(z.string().trim().min(1).max(160)).max(30),
  /** Shown on the websites. A plan that is not active is never shown. */
  public: z.boolean(),
  /** False: nobody can choose it any more, and whoever has it keeps it. */
  active: z.boolean(),
  highlighted: z.boolean(),
  /** Clients who have this plan now, in a trial or paying. */
  subscribers: z.number().int().nonnegative(),
  /** Why a plan cannot be changed from here, or null. */
  locked: z.string().max(300).nullable().default(null),
});
export type Plan = z.infer<typeof planSchema>;

export const plansStatusSchema = z
  .object({
    /** Changes whenever any plan changes. Sent back with a save, so a newer edit is never overwritten. */
    version: z.string().min(1).max(200),
    /** The parts this application really keeps. The Master Console offers only these. */
    parts: z.array(z.enum(PLAN_PARTS)).max(PLAN_PARTS.length),
    /** True when new plans can be added. */
    canAdd: z.boolean(),
    /**
     * `on: false`: the application is free, limits nobody by a plan and shows no prices, whatever plans are prepared here.
     * `canSwitch` is true only for an application that works both ways, such as Samp360 DIY.
     */
    subscriptions: z.object({ on: z.boolean(), canSwitch: z.boolean() }),
    /** As the application's own billing works, shown beside the change. `new`: a new price counts for clients who take the plan later. `all`: for everybody on it. */
    priceAppliesTo: z.enum(['new', 'all']),
    /** The same question for features and limits. */
    contentsApplyTo: z.enum(['new', 'all']),
    pricing: z.object({
      /** What one price is for, such as "user". Empty for the whole company. */
      per: z.string().trim().max(40),
      /** The currencies that can be chosen, or an empty list for any. The first one is shown first. */
      currencies: z.array(currency).max(40),
      periods: z.array(z.enum(PRICE_PERIODS)).min(1).max(PRICE_PERIODS.length),
      /** True when a plan can hold only one price in all. */
      single: z.boolean().default(false),
      /** True when the application keeps a yearly price as an amount for each month. `amount` is still the whole year. */
      yearlyByMonth: z.boolean().default(false),
    }),
    /** Everything a plan can switch on, in the order to show it. Only what the application really enforces. */
    features: z
      .array(
        z.object({
          key,
          label,
          text: z.string().max(300).default(''),
          group: z.string().max(80).nullable().default(null),
          /** Part of every plan. */ always: z.boolean().default(false),
        }),
      )
      .max(600),
    limits: z
      .array(
        z.object({
          key,
          label,
          unit: z.string().max(40).default(''),
          min: z.number().default(0),
          max: z.number().nullable().default(null),
          /** Whether null, "no limit", is allowed. */ unlimited: z.boolean().default(true),
        }),
      )
      .max(100),
    /** In the order to show them. */
    plans: z.array(planSchema).max(200),
  })
  .superRefine((s, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    const features = new Set(s.features.map((f) => f.key)),
      limits = new Set(s.limits.map((l) => l.key));
    if (features.size !== s.features.length || limits.size !== s.limits.length || new Set(s.plans.map((p) => p.id)).size !== s.plans.length)
      issue('A plan, feature or limit is listed twice');
    for (const p of s.plans) {
      if (p.features.some((f) => !features.has(f))) issue(`Plan ${p.name} includes a feature that the catalogue does not list`);
      if (Object.keys(p.limits).length !== limits.size || Object.keys(p.limits).some((l) => !limits.has(l)))
        issue(`Plan ${p.name} must give a value for every limit, and for no other`);
    }
  });
export type PlansStatus = z.infer<typeof plansStatusSchema>;

/** Only what changes. A part that is left out stays as it is. In `limits`, so does a key that is left out. */
export const planEditSchema = planSchema.omit({ id: true, subscribers: true, locked: true }).partial();
export type PlanEdit = z.infer<typeof planEditSchema>;
export const plansSaveSchema = z.object({
  baseVersion: z.string().min(1).max(200),
  change: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('add'), plan: planEditSchema.extend({ name: planSchema.shape.name }) }),
    z.object({ kind: z.literal('change'), id: planId, plan: planEditSchema }),
    /** Only where `subscriptions.canSwitch` is true. */
    z.object({ kind: z.literal('subscriptions'), on: z.boolean() }),
    /** Every plan, in the new order. */
    z.object({ kind: z.literal('order'), ids: z.array(planId).max(200) }),
  ]),
});
export type PlansChange = z.infer<typeof plansSaveSchema>['change'];
export const plansSaveResultSchema = z.object({
  outcome: z.enum(['applied', 'refused', 'conflict']),
  message: z.string().max(1000).optional(),
  /** Messages for single inputs: a part such as `name`, or `features.<key>` and `limits.<key>`. */
  fields: z.record(z.string().max(120), z.string().max(300)).optional(),
  status: plansStatusSchema,
});
export type PlansSaveResult = z.infer<typeof plansSaveResultSchema>;

/** What a visitor may see. The Sampledge website and each application's own website get exactly this shape. */
export const publicPlansSchema = z.object({
  /** False: the application is free. Then there are no plans, and no prices are shown. */
  subscriptions: z.boolean(),
  per: z.string().max(40),
  /** In the order to show them. The first one is the one to start with. */
  currencies: z.array(currency).max(40),
  /** True: show a yearly price as `amount / 12` a month, paid yearly. */
  yearlyByMonth: z.boolean(),
  plans: z
    .array(
      z.object({
        key: planId,
        name: z.string().max(80),
        text: z.string().max(500),
        /** When filled in, it is shown instead of the prices. */
        priceText: z.string().max(80),
        prices,
        highlighted: z.boolean(),
        /** The same features in the same order in every plan, for a comparison with a tick or a cross. */
        features: z
          .array(z.object({ name: label, text: z.string().max(300), group: z.string().max(80).nullable(), included: z.boolean() }))
          .max(600),
        /** The same limits in the same order in every plan. Null means "no limit". */
        limits: z.array(z.object({ name: label, unit: z.string().max(40), value: z.number().nullable() })).max(100),
        points: z.array(z.string().max(160)).max(30),
      }),
    )
    .max(200),
});
export type PublicPlans = z.infer<typeof publicPlansSchema>;

/**
 * The only way from an application's plans to a website, used by the Master Console and by the applications, so both websites
 * always agree. Leaves out every plan while subscriptions are off, plans that are not public or not active, and features that no shown plan has.
 */
export function publicPlans(s: PlansStatus): PublicPlans {
  const shown = s.plans.filter((p) => s.subscriptions.on && p.public && p.active);
  const has = (p: Plan, f: PlansStatus['features'][number]) => f.always || p.features.includes(f.key);
  const features = s.features.filter((f) => shown.some((p) => has(p, f)));
  const used = [...new Set(shown.flatMap((p) => p.prices.map((x) => x.currency)))];
  return {
    subscriptions: s.subscriptions.on,
    per: s.pricing.per,
    currencies: [...s.pricing.currencies.filter((c) => used.includes(c)), ...used.filter((c) => !s.pricing.currencies.includes(c))],
    yearlyByMonth: s.pricing.yearlyByMonth,
    plans: shown.map((p) => ({
      key: p.id,
      name: p.name,
      text: p.text,
      priceText: p.priceText,
      prices: p.prices,
      highlighted: p.highlighted,
      points: p.points,
      features: features.map((f) => ({ name: f.label, text: f.text, group: f.group, included: has(p, f) })),
      limits: s.limits.map((l) => ({ name: l.label, unit: l.unit, value: p.limits[l.key] ?? null })),
    })),
  };
}
