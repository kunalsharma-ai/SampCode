import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import { type PrismaService } from '../common/prisma.service';
import { type PlanService } from '../plans/plan.service';
import { type PlanCatalogService } from '../super-admin/plan-catalog.service';
import { type BillingService } from '../plans/billing.service';
import { FEATURES } from '../super-admin/features';
import { monthStart } from '../plans/plans';
import type { AuthUser } from '../auth/auth.types';
import { ALL_ROLES } from '../auth/decorators';

/** What the My account page shows as the subscription state. */
export type SubscriptionState = 'active' | 'trial' | 'past_due' | 'expired' | 'cancelled' | 'suspended' | 'unpaid' | 'incomplete';

const STRIPE_STATE: Record<string, SubscriptionState> = {
  active: 'active',
  trialing: 'trial',
  past_due: 'past_due',
  canceled: 'cancelled',
  unpaid: 'unpaid',
  incomplete: 'incomplete',
  incomplete_expired: 'expired',
  paused: 'suspended',
};

const OPERATOR_STATE: Record<string, SubscriptionState> = {
  active: 'active',
  trialing: 'trial',
  expired: 'expired',
  cancelled: 'cancelled',
  canceled: 'cancelled',
};

interface TenantRow {
  plan: string;
  subscriptionStatus: string;
  subscriptionEndsAt: Date | null;
  suspendedAt: Date | null;
  billingSubscriptionId: string | null;
  billingStatus: string | null;
  billingPeriodEnd: Date | null;
}

/**
 * The subscription as one state. A suspended organization is suspended whatever else is stored. When Stripe
 * billing is on and the organization has a Stripe subscription, Stripe's status and period end win; otherwise
 * the state the super admin set applies, and an end date in the past reads as expired.
 */
export function subscriptionOf(t: TenantRow, billingOn: boolean, now = new Date()) {
  if (t.suspendedAt) return { state: 'suspended' as SubscriptionState, source: 'operator' as const, endsAt: null, since: t.suspendedAt };
  if (billingOn && t.billingSubscriptionId) {
    return {
      state: STRIPE_STATE[t.billingStatus ?? ''] ?? ('incomplete' as SubscriptionState),
      source: 'stripe' as const,
      endsAt: t.billingPeriodEnd,
      since: null,
    };
  }
  let state = OPERATOR_STATE[t.subscriptionStatus] ?? 'active';
  if ((state === 'active' || state === 'trial') && t.subscriptionEndsAt && t.subscriptionEndsAt.getTime() <= now.getTime())
    state = 'expired';
  return { state, source: 'operator' as const, endsAt: t.subscriptionEndsAt, since: null };
}

/** My account (Kunal 2026-12-30): my profile, my organization's plan and the state of its subscription. */
export class AccountController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly plans: PlanService,
    private readonly catalog: PlanCatalogService,
    private readonly billing: BillingService,
  ) {}

  async get(user: AuthUser) {
    const [u, lastSignIn, usage] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: {
          name: true,
          email: true,
          projectScope: true,
          accessStartsAt: true,
          accessExpiresAt: true,
          ssoSubject: true,
          lastSeenAt: true,
          createdAt: true,
          tenant: {
            select: {
              name: true,
              plan: true,
              subscriptionStatus: true,
              subscriptionEndsAt: true,
              suspendedAt: true,
              billingSubscriptionId: true,
              billingStatus: true,
              billingPeriodEnd: true,
            },
          },
        },
      }),
      this.prisma.auditEvent.findFirst({
        where: { tenantId: user.tenantId, actorId: user.id, action: { in: ['auth.login', 'auth.sso_login'] } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true, action: true },
      }),
      this.plans.usage(user.tenantId),
    ]);
    const plan = this.catalog.get(u.tenant.plan);
    const included = new Set(plan.webFeatures);
    const web = FEATURES.filter((f) => f.surfaces.includes('web'));
    const billingOn = this.billing.enabled();
    const sub = subscriptionOf(u.tenant, billingOn);
    return {
      profile: {
        name: u.name,
        email: u.email,
        role: user.role,
        organization: u.tenant.name,
        projectScope: u.projectScope,
        memberSince: u.createdAt,
        lastSignInAt: lastSignIn?.createdAt ?? null,
        lastSignInMethod: lastSignIn ? (lastSignIn.action === 'auth.sso_login' ? 'sso' : 'password') : null,
        lastActiveAt: u.lastSeenAt,
        singleSignOn: !!u.ssoSubject,
        accessStartsAt: u.accessStartsAt,
        accessExpiresAt: u.accessExpiresAt,
      },
      plan: {
        code: plan.code,
        name: plan.name,
        limits: plan.limits,
        usage,
        periodStart: monthStart(),
        features: web.filter((f) => included.has(f.key)).map((f) => ({ key: f.key, label: f.label, group: f.group })),
        featuresTotal: web.length,
        mobileFeatures: plan.mobileFeatures.length,
      },
      subscription: {
        ...sub,
        billingOnline: billingOn,
        // Admins change the plan in Settings (Stripe checkout and portal when billing is on).
        canManage: user.role === 'ADMIN' && !user.apiKeyId,
      },
    };
  }
}

/** Express routes of AccountController (mounted by src/http/app.ts). */
export function accountControllerRoutes(r: Router, c: AccountController, kit: RouteKit) {
  r.get(
    '/api/me/account',
    ...kit.route({ controller: 'AccountController', handler: 'get', method: 'get', roles: [...ALL_ROLES] }, (req) =>
      c.get(req.user as AuthUser),
    ),
  );
}
