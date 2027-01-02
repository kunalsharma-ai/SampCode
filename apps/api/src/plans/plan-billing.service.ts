import { BadRequestException, ConflictException, NotFoundException } from '../http/errors';
import type { Prisma } from '@zapx/db';
import { integration } from '../platform/integrations';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import type { AuthUser } from '../auth/auth.types';
import { type PlanCatalogService, readLimits } from '../super-admin/plan-catalog.service';
import { type BillingService } from './billing.service';
import { type PlanService } from './plan.service';
import { monthStart, type PlanLimits } from './plans';

/** Stripe statuses that mean the organization is paying (or trialling) for a plan now. */
const PAID_STATUSES = new Set(['active', 'trialing', 'past_due']);

/** Limits that a smaller plan cannot hold: changing to it is refused until usage is below them. */
const BLOCKING: Array<{ key: 'seats' | 'interviewers' | 'liveSurveys'; label: string; fix: string }> = [
  { key: 'seats', label: 'team members', fix: 'Disable' },
  { key: 'interviewers', label: 'interviewers', fix: 'Disable' },
  { key: 'liveSurveys', label: 'live surveys', fix: 'Pause or close' },
];

export interface Usage {
  seats: number;
  interviewers: number;
  liveSurveys: number;
  completesThisMonth: number;
  clicksThisMonth: number;
  surveys: number;
  projects: number;
  ssoConfigured: boolean;
  scimConfigured: boolean;
}

export interface UsageIssue {
  limit: keyof PlanLimits;
  used: number;
  allowed: number | null;
  message: string;
}

/**
 * What would stop (blockers) or hurt (warnings) a move to a plan with these limits. Team members, interviewers
 * and live surveys over the new limit block the change: the organization first disables members or closes
 * surveys. This month's completes and single sign-on only warn.
 */
export function usageIssues(limits: PlanLimits, usage: Usage) {
  const blockers: UsageIssue[] = [];
  const warnings: UsageIssue[] = [];
  for (const { key, label, fix } of BLOCKING) {
    const allowed = limits[key];
    const used = usage[key];
    if (allowed !== null && used > allowed)
      blockers.push({
        limit: key,
        used,
        allowed,
        message: `You have ${used} ${label}; this plan allows ${allowed}. ${fix} ${used - allowed} to switch.`,
      });
  }
  if (limits.completesPerMonth !== null && usage.completesThisMonth >= limits.completesPerMonth)
    warnings.push({
      limit: 'completesPerMonth',
      used: usage.completesThisMonth,
      allowed: limits.completesPerMonth,
      message: `You have ${usage.completesThisMonth} completes this month; this plan allows ${limits.completesPerMonth}, so new respondents would see surveys as closed until next month.`,
    });
  if (!limits.sso && usage.ssoConfigured)
    warnings.push({ limit: 'sso', used: 1, allowed: 0, message: 'Single sign-on is set up but is not included in this plan.' });
  if (!limits.scim && usage.scimConfigured)
    warnings.push({ limit: 'scim', used: 1, allowed: 0, message: 'SCIM provisioning is set up but is not included in this plan.' });
  return { blockers, warnings };
}

/**
 * Stripe decides the plan of an organization that has a subscription there: every event from Stripe writes the paid
 * plan again (BillingService.sync), so a plan set by hand would be undone while the client keeps paying the old price.
 * Only a subscription that has ended leaves the plan free to change.
 */
export const paysOnline = (t: { billingSubscriptionId: string | null; billingStatus: string | null }) =>
  !!t.billingSubscriptionId && !['canceled', 'incomplete_expired'].includes(t.billingStatus ?? '');

/** No price, and nothing to ask for: the plan costs nothing. */
export const isFree = (p: { code: string; priceCents: number; free: boolean | null }) => !p.priceCents && (p.free ?? p.code === 'free');

interface PlanRequest {
  plan: string;
  requestedAt: string;
  requestedById: string | null;
  requestedByName: string | null;
  requestedByEmail: string | null;
}

export function readPlanRequest(raw: unknown): PlanRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.plan !== 'string' || typeof r.requestedAt !== 'string') return null;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    plan: r.plan,
    requestedAt: r.requestedAt,
    requestedById: str(r.requestedById),
    requestedByName: str(r.requestedByName),
    requestedByEmail: str(r.requestedByEmail),
  };
}

interface StripeInvoice {
  id: string;
  number?: string | null;
  status?: string | null;
  customer?: string | null;
  subscription?: string | null;
  created?: number;
  period_start?: number;
  period_end?: number;
  total?: number;
  amount_due?: number;
  amount_paid?: number;
  currency?: string;
  invoice_pdf?: string | null;
  hosted_invoice_url?: string | null;
  lines?: { data?: Array<{ description?: string | null; price?: { id?: string } | null }> };
}

const secondsToDate = (s?: number) => (typeof s === 'number' ? new Date(s * 1000).toISOString() : null);

/** Only Stripe's own pages are passed to the browser as download links. */
const stripeUrl = (u?: string | null) => {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
};

/**
 * Settings > Plan & billing (Kunal 2026-12-30): the current plan, every plan side by side, usage against each
 * limit, upgrade / downgrade, and the invoices of the current plan. Online changes go through Stripe when
 * billing is on and the plan has a Stripe price; anything else becomes a request to the super admin, who sets
 * plans in the console.
 */
export class PlanBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
    private readonly plans: PlanService,
    private readonly catalog: PlanCatalogService,
  ) {}

  async usage(tenantId: string): Promise<Usage> {
    const [base, clicksThisMonth, surveys, projects, sso, scim] = await Promise.all([
      this.plans.usage(tenantId),
      // A click is a respondent who entered a survey (test interviews excluded), as in Reports > Clicks.
      this.prisma.response.count({ where: { tenantId, isTest: false, startedAt: { gte: monthStart() } } }),
      this.prisma.survey.count({ where: { tenantId, deletedAt: null } }),
      this.prisma.project.count({ where: { tenantId } }),
      this.prisma.tenantSso.count({ where: { tenantId, enabled: true } }),
      this.prisma.tenantScim.count({ where: { tenantId } }),
    ]);
    return { ...base, clicksThisMonth, surveys, projects, ssoConfigured: sso > 0, scimConfigured: scim > 0 };
  }

  /** Plans offered to organizations (active ones), plus the current plan even when it is no longer offered. */
  private async catalogRows(current: string) {
    const rows = await this.prisma.subscriptionPlan.findMany({ orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }, { code: 'asc' }] });
    const list = rows.filter((r) => (r.active && r.public) || r.code === current);
    if (!list.some((r) => r.code === current)) {
      // A built-in plan that was never saved (or a removed code): shown from the code catalog.
      const p = this.catalog.get(current);
      list.push({
        code: p.code,
        name: p.name,
        description: '',
        priceCents: 0,
        free: null,
        priceText: '',
        points: [],
        highlighted: false,
        public: false,
        stripePriceId: null,
        stripeMapped: null,
        stripePrices: {},
        currency: 'USD',
        interval: 'month',
        limits: p.limits as unknown as Prisma.JsonValue,
        webFeatures: p.webFeatures,
        mobileFeatures: p.mobileFeatures,
        active: false,
        sortOrder: Number.MAX_SAFE_INTEGER,
        createdAt: new Date(0),
        updatedAt: new Date(0),
      });
    }
    return list;
  }

  async overview(user: AuthUser) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const [rows, usage] = await Promise.all([this.catalogRows(t.plan), this.usage(user.tenantId)]);
    const billingOn = this.billing.enabled();
    const currentIndex = rows.findIndex((r) => r.code === t.plan);
    const paying = billingOn && !!t.billingSubscriptionId && PAID_STATUSES.has(t.billingStatus ?? '');
    const fallback = integration('stripe').values.fallbackPlan || 'free';
    const shown = await Promise.all(
      rows.map((r) => (r.code === t.plan && paying ? this.billing.paidPrice(r, t.billingPriceId) : this.billing.shownPrice(r))),
    );
    const plans = rows.map((r, i) => {
      const limits = readLimits(r.limits);
      const buyable = !!this.billing.priceId(r);
      const { blockers, warnings } = usageIssues(limits, usage);
      return {
        code: r.code,
        name: r.name,
        description: r.description,
        // Only what Stripe charges, when clients pay online. 0: free of charge, or agreed with the client.
        priceCents: shown[i]?.priceCents ?? 0,
        currency: shown[i]?.currency ?? r.currency,
        interval: shown[i]?.interval ?? r.interval,
        free: isFree(r),
        priceText: r.priceText,
        limits,
        webFeatures: r.webFeatures.length,
        mobileFeatures: r.mobileFeatures.length,
        current: r.code === t.plan,
        direction: i === currentIndex ? 'current' : i > currentIndex ? 'upgrade' : 'downgrade',
        // How the change happens: Stripe (checkout for a first purchase, a subscription change when paying, the
        // Stripe portal to cancel down to the fallback plan), or a request to the super admin.
        changeBy:
          r.code === t.plan
            ? null
            : buyable
              ? paying
                ? 'stripe_update'
                : 'stripe_checkout'
              : paying && r.code === fallback
                ? 'stripe_portal'
                : 'request',
        blockers,
        warnings,
      };
    });
    const current = plans.find((p) => p.current)!;
    return {
      current,
      plans,
      usage,
      periodStart: monthStart().toISOString(),
      billing: {
        enabled: billingOn,
        status: t.billingStatus,
        periodEnd: t.billingPeriodEnd,
        hasSubscription: !!t.billingSubscriptionId,
        paying,
        canManage: billingOn && !!t.billingCustomerId,
      },
      subscription: { status: t.subscriptionStatus, endsAt: t.subscriptionEndsAt },
      request: readPlanRequest(t.planChangeRequest),
    };
  }

  /** Upgrade or downgrade. Returns what happened: changed, a Stripe page to open, or a request recorded. */
  async change(user: AuthUser, code: string) {
    const o = await this.overview(user);
    const target = o.plans.find((p) => p.code === code);
    if (!target) throw new BadRequestException('This plan is not offered');
    if (target.current) throw new BadRequestException('This is already your plan');
    if (target.blockers.length)
      throw new ConflictException({
        statusCode: 409,
        code: 'PLAN_USAGE_OVER',
        message: `Your current usage does not fit the ${target.name} plan yet. ${target.blockers.map((b) => b.message).join(' ')}`,
        blockers: target.blockers,
      });

    if (target.changeBy === 'stripe_checkout') {
      const { url } = await this.billing.checkout(user, code);
      return { result: 'checkout' as const, url };
    }
    if (target.changeBy === 'stripe_portal') {
      const { url } = await this.billing.portal(user);
      return { result: 'portal' as const, url };
    }
    if (target.changeBy === 'stripe_update') {
      const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
      const subId = t.billingSubscriptionId!;
      const price = this.billing.priceId(await this.prisma.subscriptionPlan.findUniqueOrThrow({ where: { code } }))!;
      const sub = await this.billing.stripe<{ items?: { data?: Array<{ id: string }> } }>(
        'GET',
        `/v1/subscriptions/${encodeURIComponent(subId)}`,
      );
      const itemId = sub.items?.data?.[0]?.id;
      if (!itemId) throw new BadRequestException('The Stripe subscription has no plan item; change the plan in the billing portal');
      await this.billing.stripe('POST', `/v1/subscriptions/${encodeURIComponent(subId)}`, {
        'items[0][id]': itemId,
        'items[0][price]': price,
        // Stripe bills or credits the difference for the rest of the period on the next invoice.
        proration_behavior: 'create_prorations',
        'metadata[tenantId]': user.tenantId,
      });
      await this.audit.record(user, 'billing.plan_change', 'tenant', user.tenantId, { from: o.current.code, to: code, via: 'stripe' });
      await this.billing.sync(user.tenantId, subId);
      if (t.planChangeRequest) await this.prisma.tenant.update({ where: { id: user.tenantId }, data: { planChangeRequest: null } });
      return { result: 'changed' as const, plan: code };
    }

    // No online purchase for this plan: the super admin sets it in the console.
    const me = await this.prisma.user.findUnique({ where: { id: user.id }, select: { name: true, email: true } });
    const request: PlanRequest = {
      plan: code,
      requestedAt: new Date().toISOString(),
      requestedById: user.id,
      requestedByName: me?.name ?? null,
      requestedByEmail: me?.email ?? null,
    };
    await this.prisma.tenant.update({
      where: { id: user.tenantId },
      data: { planChangeRequest: request as unknown as Prisma.InputJsonValue },
    });
    await this.audit.record(user, 'billing.plan_change_requested', 'tenant', user.tenantId, {
      from: o.current.code,
      to: code,
      direction: target.direction,
    });
    return { result: 'requested' as const, request };
  }

  async withdrawRequest(user: AuthUser) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const r = readPlanRequest(t.planChangeRequest);
    if (!r) throw new NotFoundException('There is no plan change request');
    await this.prisma.tenant.update({ where: { id: user.tenantId }, data: { planChangeRequest: null } });
    await this.audit.record(user, 'billing.plan_change_withdrawn', 'tenant', user.tenantId, { plan: r.plan });
  }

  /**
   * Invoices of the current plan: the Stripe invoices of the organization's subscription, newest first, each
   * with Stripe's own PDF link. Without online billing (or before a first purchase) there are none.
   */
  async invoices(user: AuthUser) {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });
    const enabled = this.billing.enabled();
    if (!enabled || !t.billingCustomerId) return { enabled, invoices: [] };
    const q = new URLSearchParams({ customer: t.billingCustomerId, limit: '24' });
    if (t.billingSubscriptionId) q.set('subscription', t.billingSubscriptionId);
    const list = await this.billing.stripe<{ data?: StripeInvoice[] }>('GET', `/v1/invoices?${q.toString()}`);
    const ids = [...new Set((list.data ?? []).flatMap((i) => i.lines?.data?.map((l) => l.price?.id) ?? []))];
    const planOf = new Map(await Promise.all(ids.map(async (id) => [id, await this.billing.planForPrice(id)] as const)));
    const invoices = (list.data ?? [])
      // Stripe filters by customer already; a stray invoice of another customer is never shown.
      .filter((i) => !i.customer || i.customer === t.billingCustomerId)
      // Drafts are not final and have no PDF yet.
      .filter((i) => i.status !== 'draft')
      .map((i) => {
        const priceId = i.lines?.data?.find((l) => l.price?.id)?.price?.id;
        const planCode = planOf.get(priceId) ?? null;
        return {
          id: i.id,
          number: i.number ?? null,
          status: i.status ?? null,
          date: secondsToDate(i.created),
          periodStart: secondsToDate(i.period_start),
          periodEnd: secondsToDate(i.period_end),
          total: i.total ?? i.amount_due ?? 0,
          amountPaid: i.amount_paid ?? 0,
          currency: (i.currency ?? 'usd').toUpperCase(),
          plan: planCode ? this.catalog.get(planCode).name : null,
          description: i.lines?.data?.[0]?.description ?? null,
          pdfUrl: stripeUrl(i.invoice_pdf),
          hostedUrl: stripeUrl(i.hosted_invoice_url),
        };
      });
    return { enabled, invoices };
  }
}
