import { type Prisma, type SubscriptionPlan } from '@zapx/db';
import { BadRequestException, NotFoundException, ServiceUnavailableException } from '../http/errors';
import { Logger } from '../http/logger';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { integration } from '../platform/integrations';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { isPlanCode } from './plans';
import { readLimits } from '../super-admin/plan-catalog.service';

const SIGNATURE_TOLERANCE_S = 300;
const ASK_AGAIN_MS = 60_000;
const PAID_STATUSES = new Set(['active', 'trialing', 'past_due']);

export class StripeSignatureError extends Error {}

interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  metadata?: Record<string, string>;
  current_period_end?: number;
  items?: { data?: Array<{ price?: { id?: string }; current_period_end?: number }> };
}

/** One amount for a month or a year, as Stripe charges it. */
export interface PlanPrice {
  priceCents: number;
  currency: string;
  interval: string;
}
type KnownPrices = Record<string, (PlanPrice & { product?: string }) | null>;
type StripeFields = Pick<SubscriptionPlan, 'stripePriceId' | 'stripeMapped'> & { stripePrices: Prisma.InputJsonValue };
interface StripePriceObject {
  id: string;
  unit_amount?: number | null;
  currency?: string;
  product?: string;
  billing_scheme?: string;
  recurring?: { interval?: string; interval_count?: number; usage_type?: string } | null;
}

/** SampCode keeps cents; Stripe counts a few currencies, such as JPY, in other units. Those are left to Stripe's own pages. */
const inCents = (currency: string) => {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits === 2;
  } catch {
    return false;
  }
};
const readPrice = (p: StripePriceObject): KnownPrices[string] => {
  const currency = (p.currency ?? '').toUpperCase();
  const { interval, interval_count: count = 1, usage_type: usage = 'licensed' } = p.recurring ?? {};
  const every =
    interval === 'month' && count === 12 ? 'year' : count === 1 && (interval === 'month' || interval === 'year') ? interval : null;
  if (!every || usage !== 'licensed' || p.billing_scheme === 'tiered' || !p.unit_amount || !inCents(currency)) return null;
  return { priceCents: p.unit_amount, currency, interval: every, ...(typeof p.product === 'string' ? { product: p.product } : {}) };
};
const knownPrices = (row: SubscriptionPlan) => (row.stripePrices ?? {}) as unknown as KnownPrices;
const samePrice = (a: PlanPrice | null | undefined, b: PlanPrice) =>
  !!a && a.priceCents === b.priceCents && a.currency === b.currency && a.interval === b.interval;
const only = (p: PlanPrice): PlanPrice => ({ priceCents: p.priceCents, currency: p.currency, interval: p.interval });

interface StripeEvent {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
}

/** Verify a Stripe-Signature header (t=...,v1=...) over the raw request body. */
export function verifyStripeSignature(raw: Buffer, header: string | undefined, secret: string, nowS = Date.now() / 1000) {
  if (!header) throw new StripeSignatureError('missing Stripe-Signature');
  const parts = header.split(',').map((p) => p.split('=') as [string, string]);
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!Number.isFinite(t) || !sigs.length) throw new StripeSignatureError('malformed Stripe-Signature');
  if (Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) throw new StripeSignatureError('timestamp outside the tolerance');
  const expected = createHmac('sha256', secret).update(`${t}.`).update(raw).digest();
  const ok = sigs.some((s) => {
    const b = Buffer.from(s, 'hex');
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
  if (!ok) throw new StripeSignatureError('signature does not match');
}

export class BillingService {
  private readonly log = new Logger('Billing');
  /** Prices Stripe did not tell, and when: public pages do not wait for Stripe again and again. */
  private readonly unreadable = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** On in Settings > Integrations. */
  enabled() {
    return integration('stripe').enabled;
  }

  /** Plan code -> Stripe price ID, as typed in Settings > Integrations. */
  private typed(): Record<string, string | undefined> {
    try {
      return JSON.parse(integration('stripe').values.prices || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  }

  /** The Stripe price a new subscription to this plan pays, or null when it cannot be bought online. */
  priceId(row: SubscriptionPlan): string | null {
    if (!this.enabled()) return null;
    const typed = this.typed()[row.code] ?? null;
    return typed === (row.stripeMapped ?? null) ? (row.stripePriceId ?? null) : typed;
  }

  /** The plan a Stripe price belongs to, also when the plan has a newer price by now. */
  async planForPrice(id: string | undefined): Promise<string | null> {
    if (!id) return null;
    const rows = await this.prisma.subscriptionPlan.findMany();
    const owner = rows.find((r) => this.priceId(r) === id) ?? rows.find((r) => id in knownPrices(r));
    return owner?.code ?? Object.entries(this.typed()).find(([code, v]) => v === id && isPlanCode(code))?.[0] ?? null;
  }

  /**
   * The price to show for a plan: with Stripe on, only what Stripe charges. Null when there is none, or when Stripe has
   * not told it yet. Amounts of Stripe prices never change, so each one is asked for once and kept with the plan.
   */
  async shownPrice(row: SubscriptionPlan, id = this.priceId(row)): Promise<PlanPrice | null> {
    if (!this.enabled()) return row.priceCents ? only(row) : null;
    if (!id) return null;
    const known = knownPrices(row);
    if (known[id] === undefined) {
      if (Date.now() - (this.unreadable.get(id) ?? 0) < ASK_AGAIN_MS) return null;
      try {
        known[id] = readPrice(await this.stripe<StripePriceObject>('GET', `/v1/prices/${encodeURIComponent(id)}`));
      } catch {
        this.unreadable.set(id, Date.now());
        return null;
      }
      const typed = this.typed()[row.code];
      await this.prisma.subscriptionPlan.updateMany({
        where: { code: row.code, updatedAt: row.updatedAt },
        data: {
          stripePrices: known as unknown as Prisma.InputJsonValue,
          ...(typed === id ? { stripePriceId: id, stripeMapped: id } : {}),
        },
      });
    }
    const p = known[id];
    return p ? only(p) : null;
  }

  /** What to save with a plan so that Stripe charges its price. Makes the price in Stripe when it is new there. */
  async charge(before: SubscriptionPlan | null, plan: PlanPrice & { code: string; name: string }, sell: boolean) {
    const next = only(plan);
    const changed = !before || !samePrice(before, next);
    if (!changed && !sell) return {};
    const on = this.enabled();
    const now = before ? this.priceId(before) : null;
    if (on && before && next.priceCents && samePrice(await this.shownPrice(before), next)) return {};
    const known: KnownPrices = before ? { ...knownPrices(before) } : {};
    // Whoever pays an earlier price keeps this plan.
    for (const old of [now, before?.stripePriceId]) if (old && known[old] === undefined) known[old] = null;
    let id: string | null = null;
    if (on && next.priceCents) {
      if (!inCents(next.currency))
        throw new BadRequestException(`SampCode cannot make a Stripe price in ${next.currency}. Choose another currency`);
      id = Object.keys(known).find((k) => samePrice(known[k], next)) ?? null;
      if (!id) {
        const product = (now && known[now]?.product) || Object.values(known).find((k) => k?.product)?.product;
        const made = await this.createPrice({
          unit_amount: String(next.priceCents),
          currency: next.currency.toLowerCase(),
          'recurring[interval]': next.interval,
          'metadata[plan]': plan.code,
          ...(product ? { product } : { 'product_data[name]': `SampCode ${plan.name}` }),
        });
        id = made.id;
        known[id] = { ...next, ...(made.product ? { product: made.product } : {}) };
      }
    }
    const data: StripeFields = {
      stripePriceId: id,
      stripeMapped: this.typed()[plan.code] ?? null,
      stripePrices: known as unknown as Prisma.InputJsonValue,
    };
    return data;
  }

  protected createPrice(form: Record<string, string>): Promise<{ id: string; product?: string }> {
    return this.stripe('POST', '/v1/prices', form);
  }

  /** What an organization pays now, which can be an earlier price of its plan. */
  async paidPrice(row: SubscriptionPlan, priceId: string | null) {
    return this.shownPrice(row, priceId ?? this.priceId(row));
  }

  /** A call to the Stripe API with the secret key from Settings > Integrations (never sent to the browser). */
  async stripe<T>(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<T> {
    const s = integration('stripe').values;
    if (!s.secretKey) throw new ServiceUnavailableException('Billing is not configured');
    const res = await fetch(`${config().STRIPE_API_BASE.replace(/\/$/, '')}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${s.secretKey}`,
        ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        ...(s.apiVersion ? { 'Stripe-Version': s.apiVersion } : {}),
      },
      body: form ? new URLSearchParams(form) : undefined,
      signal: AbortSignal.timeout(15_000),
    }).catch((e: Error) => {
      throw new ServiceUnavailableException(`Could not reach Stripe (${e.message})`);
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
    if (!res.ok) {
      this.log.warn(`Stripe ${method} ${path} answered ${res.status}: ${data.error?.message ?? ''}`);
      throw new ServiceUnavailableException(`Stripe refused the request: ${data.error?.message ?? `HTTP ${res.status}`}`);
    }
    return data;
  }

  async summary(tenantId: string) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const rows = this.enabled()
      ? await this.prisma.subscriptionPlan.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] })
      : [];
    return {
      enabled: this.enabled(),
      plan: t.plan,
      status: t.billingStatus,
      periodEnd: t.billingPeriodEnd,
      hasSubscription: !!t.billingSubscriptionId,
      canManage: this.enabled() && !!t.billingCustomerId,
      purchasable: rows
        .filter((r) => r.public && this.priceId(r))
        .map((r) => ({ code: r.code, name: r.name, limits: readLimits(r.limits) })),
    };
  }

  private studio(path: string) {
    return `${config().STUDIO_URL.replace(/\/$/, '')}${path}`;
  }

  /** A Stripe Checkout page for the plan; the plan changes when Stripe confirms the subscription. */
  async checkout(user: AuthUser, plan: string) {
    if (!this.enabled()) throw new NotFoundException('Billing is not turned on');
    const row = await this.prisma.subscriptionPlan.findUnique({ where: { code: plan } });
    const price = row?.active && row.public ? this.priceId(row) : null;
    if (!price) throw new BadRequestException('This plan cannot be bought online');
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    if (t.billingSubscriptionId && t.billingStatus && PAID_STATUSES.has(t.billingStatus)) {
      throw new BadRequestException('This organization already has a subscription; change the plan in the billing portal');
    }
    const session = await this.stripe<{ id: string; url: string }>('POST', '/v1/checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': price,
      'line_items[0][quantity]': '1',
      client_reference_id: user.tenantId,
      'metadata[tenantId]': user.tenantId,
      'subscription_data[metadata][tenantId]': user.tenantId,
      ...(t.billingCustomerId ? { customer: t.billingCustomerId } : { customer_email: user.email }),
      success_url: this.studio('/settings/plan?billing=success'),
      cancel_url: this.studio('/settings/plan?billing=cancelled'),
    });
    await this.audit.record(user, 'billing.checkout', 'tenant', user.tenantId, { plan, checkoutSession: session.id });
    return { url: session.url };
  }

  /** The Stripe customer portal: payment method, invoices, plan changes, cancellation. */
  async portal(user: AuthUser) {
    if (!this.enabled()) throw new NotFoundException('Billing is not turned on');
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    if (!t.billingCustomerId) throw new BadRequestException('Buy a plan first');
    const s = await this.stripe<{ url: string }>('POST', '/v1/billing_portal/sessions', {
      customer: t.billingCustomerId,
      return_url: this.studio('/settings/plan'),
    });
    return { url: s.url };
  }

  /** A webhook from Stripe. Returns what was done, for the log and the tests. */
  async webhook(raw: Buffer | undefined, signature: string | undefined) {
    const secret = integration('stripe').values.webhookSecret;
    if (!this.enabled() || !secret) throw new NotFoundException();
    if (!raw) throw new StripeSignatureError('no body');
    verifyStripeSignature(raw, signature, secret);
    const event = JSON.parse(raw.toString('utf8')) as StripeEvent;
    if (!event?.id || !event.type) throw new BadRequestException('Not a Stripe event');
    const seen = await this.prisma.billingEvent.findUnique({ where: { id: event.id } });
    if (seen) return { event: event.id, result: 'duplicate' };

    const obj = event.data?.object ?? {};
    let tenantId: string | null = null;
    let result = 'ignored';
    if (event.type === 'checkout.session.completed' && obj.mode === 'subscription') {
      tenantId = typeof obj.client_reference_id === 'string' ? obj.client_reference_id : null;
      const tenant = tenantId ? await this.prisma.tenant.findUnique({ where: { id: tenantId } }) : null;
      const owner =
        typeof obj.customer === 'string' ? await this.prisma.tenant.findUnique({ where: { billingCustomerId: obj.customer } }) : null;
      if (owner && tenant && owner.id !== tenant.id) {
        // One Stripe customer pays for one organization; this needs a person to look at it.
        this.log.error(`Stripe customer ${String(obj.customer)} already belongs to organization ${owner.id}, not ${tenant.id}`);
        result = 'customer belongs to another organization';
      } else if (tenant && typeof obj.customer === 'string' && typeof obj.subscription === 'string') {
        await this.prisma.tenant.update({
          where: { id: tenant.id },
          data: { billingCustomerId: obj.customer, billingSubscriptionId: obj.subscription },
        });
        result = await this.sync(tenant.id, obj.subscription);
      } else result = 'unknown organization';
    } else if (event.type.startsWith('customer.subscription.') && typeof obj.id === 'string') {
      const sub = obj as unknown as StripeSubscription;
      const tenant =
        (sub.metadata?.tenantId && (await this.prisma.tenant.findUnique({ where: { id: sub.metadata.tenantId } }))) ||
        (await this.prisma.tenant.findUnique({ where: { billingCustomerId: sub.customer } }));
      if (tenant) {
        tenantId = tenant.id;
        // A tenant follows one subscription; events about an older one do not change the plan.
        if (!tenant.billingSubscriptionId || tenant.billingSubscriptionId === sub.id) {
          if (!tenant.billingSubscriptionId)
            await this.prisma.tenant.update({
              where: { id: tenant.id },
              data: { billingSubscriptionId: sub.id, billingCustomerId: sub.customer },
            });
          result = await this.sync(tenant.id, sub.id);
        } else result = 'other subscription';
      } else result = 'unknown organization';
    }
    await this.prisma.billingEvent.create({ data: { id: event.id, type: event.type, tenantId } });
    this.log.log(`Stripe ${event.type} ${event.id}: ${result}`);
    return { event: event.id, result };
  }

  /** Read the subscription from Stripe and set the plan it pays for. */
  async sync(tenantId: string, subscriptionId: string): Promise<string> {
    const sub = await this.stripe<StripeSubscription>('GET', `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
    const item = sub.items?.data?.[0];
    const paidPlan = await this.planForPrice(item?.price?.id);
    const before = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const fallback = integration('stripe').values.fallbackPlan || 'free';
    const plan = PAID_STATUSES.has(sub.status) ? (paidPlan ?? before.plan) : fallback;
    const periodEnd = sub.current_period_end ?? item?.current_period_end;
    await this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        plan,
        billingStatus: sub.status,
        billingPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
        billingPriceId: item?.price?.id ?? null,
      },
    });
    if (plan !== before.plan || sub.status !== before.billingStatus) {
      await this.audit.record({ tenantId }, 'billing.plan_sync', 'tenant', tenantId, {
        from: before.plan,
        to: plan,
        status: sub.status,
        subscription: sub.id,
        ...(paidPlan || !PAID_STATUSES.has(sub.status) ? {} : { warning: `price ${item?.price?.id} does not belong to a plan` }),
      });
    }
    return `${sub.status}: plan ${before.plan} -> ${plan}`;
  }
}
