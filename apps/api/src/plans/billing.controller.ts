import { BadRequestException, UnauthorizedException } from '../http/errors';
import type { Router } from 'express';
import type { RouteKit } from '../http/routes';
import type { Request } from 'express';
import { z } from 'zod';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';

import { type BillingService, StripeSignatureError } from './billing.service';
import { type PlanBillingService } from './plan-billing.service';

const checkoutSchema = z.object({ plan: z.enum(['free', 'team', 'business', 'enterprise']) });
// Plan codes are set by the super admin (any code), so a change names any short code.
const changeSchema = z.object({ plan: z.string().trim().min(1).max(64) });

/** Billing (Milestone 13): admins buy and manage the plan; Stripe reports subscription changes. */
export class BillingController {
  constructor(
    private readonly billing: BillingService,
    private readonly planBilling: PlanBillingService,
  ) {}

  /** Settings > Plan & billing: current plan, every plan side by side, usage, billing state. */
  overview(user: AuthUser) {
    return this.planBilling.overview(user);
  }

  change(user: AuthUser, body: unknown) {
    return this.planBilling.change(user, parseBody(changeSchema, body).plan);
  }

  async withdraw(user: AuthUser) {
    await this.planBilling.withdrawRequest(user);
    return { ok: true };
  }

  invoices(user: AuthUser) {
    return this.planBilling.invoices(user);
  }

  summary(user: AuthUser) {
    return this.billing.summary(user.tenantId);
  }

  checkout(user: AuthUser, body: unknown) {
    return this.billing.checkout(user, parseBody(checkoutSchema, body).plan);
  }

  portal(user: AuthUser) {
    return this.billing.portal(user);
  }

  /** Stripe webhooks. Authenticated by the Stripe-Signature header over the raw body. */
  async webhook(req: Request & { rawBody?: Buffer }, signature?: string) {
    try {
      return await this.billing.webhook(req.rawBody, signature);
    } catch (e) {
      if (e instanceof StripeSignatureError) throw new UnauthorizedException(`Invalid Stripe signature: ${e.message}`);
      if (e instanceof SyntaxError) throw new BadRequestException('Not JSON');
      throw e;
    }
  }
}

/** Express routes of BillingController (mounted by src/http/app.ts). */
export function billingControllerRoutes(r: Router, c: BillingController, kit: RouteKit) {
  r.get(
    '/api/billing',
    ...kit.route({ controller: 'BillingController', handler: 'summary', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.summary(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/billing/overview',
    ...kit.route({ controller: 'BillingController', handler: 'overview', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.overview(req.user as AuthUser),
    ),
  );
  r.post(
    '/api/billing/change',
    ...kit.route({ controller: 'BillingController', handler: 'change', method: 'post', status: 200, roles: ['ADMIN'] }, (req) =>
      c.change(req.user as AuthUser, req.body),
    ),
  );
  r.delete(
    '/api/billing/change',
    ...kit.route({ controller: 'BillingController', handler: 'withdraw', method: 'delete', status: 200, roles: ['ADMIN'] }, (req) =>
      c.withdraw(req.user as AuthUser),
    ),
  );
  r.get(
    '/api/billing/invoices',
    ...kit.route({ controller: 'BillingController', handler: 'invoices', method: 'get', roles: ['ADMIN'] }, (req) =>
      c.invoices(req.user as AuthUser),
    ),
  );
  r.post(
    '/api/billing/checkout',
    ...kit.route({ controller: 'BillingController', handler: 'checkout', method: 'post', status: 200, roles: ['ADMIN'] }, (req) =>
      c.checkout(req.user as AuthUser, req.body),
    ),
  );
  r.post(
    '/api/billing/portal',
    ...kit.route({ controller: 'BillingController', handler: 'portal', method: 'post', status: 200, roles: ['ADMIN'] }, (req) =>
      c.portal(req.user as AuthUser),
    ),
  );
  r.post(
    '/api/billing/webhook',
    ...kit.route(
      { controller: 'BillingController', handler: 'webhook', method: 'post', status: 200, public: true, throttle: false },
      (req) => c.webhook(req, req.headers['stripe-signature'] as unknown as string),
    ),
  );
}
