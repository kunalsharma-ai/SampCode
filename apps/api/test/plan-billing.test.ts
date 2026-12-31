/**
 * Settings > Plan & billing (Kunal 2026-12-30): current plan, every plan side by side with usage, upgrade and
 * downgrade (Stripe when billing is on and the plan has a price, else a request to the super admin), refused
 * downgrades when usage does not fit, and the invoices of the current plan (against a fake Stripe API).
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { resetConfig } from '../src/config';
import { PrismaService } from '../src/common/prisma.service';
import { usageIssues, type Usage } from '../src/plans/plan-billing.service';
import { PLANS } from '../src/plans/plans';
import { SuperAdminService } from '../src/super-admin/super-admin.service';
import type { AuthUser } from '../src/auth/auth.types';
import { clearIntegrations, saveIntegration } from './support/integrations';

const run = `plb${Date.now().toString(36)}`;

/** A fake Stripe API: checkout, portal, subscriptions (read and change) and invoices. */
class MockStripe {
  base = '';
  forms: Array<{ path: string; form: URLSearchParams }> = [];
  gets: string[] = [];
  subscriptions = new Map<string, Record<string, unknown>>();
  invoices: Array<Record<string, unknown>> = [];
  private server?: Server;
  async start() {
    this.server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        const url = new URL(req.url ?? '/', 'http://x');
        const json = (status: number, data: unknown) =>
          res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        if (req.method === 'POST') this.forms.push({ path: url.pathname, form: new URLSearchParams(body) });
        else this.gets.push(`${url.pathname}${url.search}`);
        if (req.method === 'POST' && url.pathname === '/v1/checkout/sessions')
          return json(200, { id: 'cs_test_plb', url: 'https://checkout.stripe.test/cs_test_plb' });
        if (req.method === 'POST' && url.pathname === '/v1/billing_portal/sessions')
          return json(200, { url: 'https://billing.stripe.test/p/plb' });
        if (req.method === 'GET' && url.pathname === '/v1/invoices') {
          const customer = url.searchParams.get('customer');
          return json(200, { data: this.invoices.filter((i) => i.customer === customer) });
        }
        const m = /^\/v1\/subscriptions\/(.+)$/.exec(url.pathname);
        if (m) {
          const id = decodeURIComponent(m[1]!);
          const sub = this.subscriptions.get(id);
          if (!sub) return json(404, { error: { message: 'No such subscription' } });
          if (req.method === 'POST') {
            // A plan change: the item's price moves to the new one.
            const f = new URLSearchParams(body);
            const next = { ...sub, items: { data: [{ id: f.get('items[0][id]'), price: { id: f.get('items[0][price]') } }] } };
            this.subscriptions.set(id, next);
            return json(200, next);
          }
          return json(200, sub);
        }
        json(404, { error: { message: 'Unknown path' } });
      });
    });
    await new Promise<void>((r) => this.server!.listen(0, '127.0.0.1', r));
    this.base = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop() {
    return new Promise<void>((r) => (this.server ? this.server.close(() => r()) : r()));
  }
}

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let stripe: MockStripe;
let admin: Record<string, string>;
let tenantId: string;

const tenant = () => prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
const overview = async () => (await http.get('/api/billing/overview').set(admin).expect(200)).body;
const stripeOn = () =>
  saveIntegration(prisma, 'stripe', {
    secretKey: 'sk_test_zapx_plb',
    webhookSecret: 'whsec_test_plb',
    prices: JSON.stringify({ team: 'price_team_plb', business: 'price_business_plb' }),
  });

beforeAll(async () => {
  stripe = await new MockStripe().start();
  process.env.STRIPE_API_BASE = stripe.base;
  resetConfig();
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await clearIntegrations(prisma, 'stripe');
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Plan ${run}`, name: 'Pia Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
});

afterAll(async () => {
  if (prisma) await clearIntegrations(prisma, 'stripe');
  await app?.close();
  await stripe?.stop();
  delete process.env.STRIPE_API_BASE;
  resetConfig();
});

describe('usage against a plan', () => {
  const usage: Usage = {
    seats: 4,
    interviewers: 0,
    liveSurveys: 1,
    completesThisMonth: 300,
    clicksThisMonth: 900,
    surveys: 3,
    projects: 2,
    ssoConfigured: true,
    scimConfigured: false,
  };
  it('blocks on members, interviewers and live surveys; warns on completes and single sign-on', () => {
    const free = usageIssues(PLANS.free.limits, usage);
    expect(free.blockers.map((b) => b.limit)).toEqual(['seats']);
    expect(free.blockers[0]!.message).toBe('You have 4 team members; this plan allows 3. Disable 1 to switch.');
    expect(free.warnings.map((w) => w.limit)).toEqual(['completesPerMonth', 'sso']);
    expect(usageIssues(PLANS.enterprise.limits, usage)).toEqual({ blockers: [], warnings: [] });
  });
});

describe('Settings > Plan & billing', () => {
  it('shows the current plan, every plan side by side and the usage so far', async () => {
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: 'team' } });
    const o = await overview();
    expect(o.current).toMatchObject({ code: 'team', name: 'Team', current: true, direction: 'current', changeBy: null });
    const codes = o.plans.map((p: { code: string }) => p.code);
    for (const c of ['free', 'team', 'business', 'enterprise']) expect(codes).toContain(c);
    const by = (c: string) => o.plans.find((p: { code: string }) => p.code === c);
    expect(by('free')).toMatchObject({ direction: 'downgrade', changeBy: 'request', blockers: [] });
    expect(by('business')).toMatchObject({ direction: 'upgrade', changeBy: 'request' });
    expect(by('enterprise').limits.completesPerMonth).toBeNull();
    expect(o.usage).toMatchObject({ seats: 1, interviewers: 0, liveSurveys: 0, completesThisMonth: 0, clicksThisMonth: 0, surveys: 0 });
    expect(o.billing).toMatchObject({ enabled: false, hasSubscription: false, paying: false, canManage: false });
    expect(o.request).toBeNull();
    // Nothing secret is in the answer.
    expect(JSON.stringify(o)).not.toMatch(/sk_test|whsec|secret/i);
  });

  it('without online billing a change becomes a request the super admin answers', async () => {
    const r = (await http.post('/api/billing/change').set(admin).send({ plan: 'business' }).expect(200)).body;
    expect(r).toMatchObject({ result: 'requested', request: { plan: 'business', requestedByName: 'Pia Admin' } });
    expect((await tenant()).plan).toBe('team');
    expect((await overview()).request).toMatchObject({ plan: 'business' });
    const audit = await prisma.auditEvent.findFirst({ where: { tenantId, action: 'billing.plan_change_requested' } });
    expect(audit?.data).toMatchObject({ from: 'team', to: 'business', direction: 'upgrade' });

    // Withdraw, then ask again.
    await http.delete('/api/billing/change').set(admin).expect(200);
    expect((await overview()).request).toBeNull();
    await http.delete('/api/billing/change').set(admin).expect(404);
    await http.post('/api/billing/change').set(admin).send({ plan: 'business' }).expect(200);

    // The super admin sees the request on the organization list and answers it by setting the plan.
    const supers = app.get(SuperAdminService);
    const [org] = await supers.listOrganizations(`Plan ${run}`);
    expect(org!.planRequest).toMatchObject({ plan: 'business', planName: 'Business', requestedByEmail: `admin-${run}@test.zapx` });
    const operator = { id: 'operator', tenantId, role: 'ADMIN' } as unknown as AuthUser;
    await supers.updateOrganization(operator, tenantId, { plan: 'business' });
    expect((await tenant()).planChangeRequest).toBeNull();
    expect((await overview()).current.code).toBe('business');
  });

  it('refuses the current plan, unknown plans and a downgrade the usage does not fit', async () => {
    await http.post('/api/billing/change').set(admin).send({ plan: 'business' }).expect(400);
    await http.post('/api/billing/change').set(admin).send({ plan: 'no-such-plan' }).expect(400);
    await http.post('/api/billing/change').set(admin).send({}).expect(400);
    // Four team members do not fit the Free plan (3).
    for (const n of [1, 2, 3])
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: `M${n}`, email: `m${n}-${run}@test.zapx`, password: 'member-password-1', role: 'VIEWER' })
        .expect(201);
    const free = (await overview()).plans.find((p: { code: string }) => p.code === 'free');
    expect(free.blockers).toEqual([expect.objectContaining({ limit: 'seats', used: 4, allowed: 3 })]);
    const res = await http.post('/api/billing/change').set(admin).send({ plan: 'free' }).expect(409);
    expect(res.body).toMatchObject({ code: 'PLAN_USAGE_OVER' });
    expect(res.body.message).toContain('You have 4 team members; this plan allows 3. Disable 1 to switch.');
    expect((await tenant()).plan).toBe('business');
  });

  it('with Stripe: checkout for a first purchase, then a subscription change, then invoices', async () => {
    await stripeOn();
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: 'free', planChangeRequest: null } });
    // Back under the Free plan's members.
    await prisma.user.updateMany({ where: { tenantId, role: 'VIEWER' }, data: { disabledAt: new Date() } });

    let o = await overview();
    expect(o.billing).toMatchObject({ enabled: true, paying: false });
    expect(o.plans.find((p: { code: string }) => p.code === 'team').changeBy).toBe('stripe_checkout');
    // Enterprise has no Stripe price: still a request.
    expect(o.plans.find((p: { code: string }) => p.code === 'enterprise').changeBy).toBe('request');
    const first = (await http.post('/api/billing/change').set(admin).send({ plan: 'team' }).expect(200)).body;
    expect(first).toEqual({ result: 'checkout', url: 'https://checkout.stripe.test/cs_test_plb' });
    const checkout = stripe.forms.find((f) => f.path === '/v1/checkout/sessions')!;
    expect(checkout.form.get('line_items[0][price]')).toBe('price_team_plb');
    expect(checkout.form.get('success_url')).toMatch(/\/settings\/plan\?billing=success$/);

    // Stripe confirmed: the organization pays for Team.
    stripe.subscriptions.set(`sub_${run}`, {
      id: `sub_${run}`,
      customer: `cus_${run}`,
      status: 'active',
      metadata: { tenantId },
      items: { data: [{ id: `si_${run}`, price: { id: 'price_team_plb' }, current_period_end: 1_900_000_000 }] },
    });
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { plan: 'team', billingCustomerId: `cus_${run}`, billingSubscriptionId: `sub_${run}`, billingStatus: 'active' },
    });
    o = await overview();
    expect(o.billing).toMatchObject({ paying: true, canManage: true });
    const business = o.plans.find((p: { code: string }) => p.code === 'business');
    expect(business).toMatchObject({ direction: 'upgrade', changeBy: 'stripe_update' });
    // Free is the fallback plan: going there means cancelling in the Stripe portal.
    expect(o.plans.find((p: { code: string }) => p.code === 'free').changeBy).toBe('stripe_portal');

    const up = (await http.post('/api/billing/change').set(admin).send({ plan: 'business' }).expect(200)).body;
    expect(up).toEqual({ result: 'changed', plan: 'business' });
    const update = stripe.forms.find((f) => f.path === `/v1/subscriptions/sub_${run}`)!;
    expect(Object.fromEntries(update.form)).toMatchObject({
      'items[0][id]': `si_${run}`,
      'items[0][price]': 'price_business_plb',
      proration_behavior: 'create_prorations',
    });
    expect((await tenant()).plan).toBe('business');
    expect(await prisma.auditEvent.findFirst({ where: { tenantId, action: 'billing.plan_change' } })).toBeTruthy();

    const down = (await http.post('/api/billing/change').set(admin).send({ plan: 'free' }).expect(200)).body;
    expect(down).toEqual({ result: 'portal', url: 'https://billing.stripe.test/p/plb' });

    // Invoices of the current subscription, newest first as Stripe sends them; drafts and other customers' are not shown.
    stripe.invoices = [
      {
        id: 'in_2',
        number: 'SC-0002',
        status: 'paid',
        customer: `cus_${run}`,
        subscription: `sub_${run}`,
        created: 1_800_000_000,
        period_start: 1_800_000_000,
        period_end: 1_802_592_000,
        total: 9900,
        amount_paid: 9900,
        currency: 'usd',
        invoice_pdf: 'https://pay.stripe.com/invoice/acct_1/in_2/pdf',
        hosted_invoice_url: 'https://invoice.stripe.com/i/acct_1/in_2',
        lines: { data: [{ description: '1 × Business', price: { id: 'price_business_plb' } }] },
      },
      { id: 'in_draft', status: 'draft', customer: `cus_${run}`, total: 100, currency: 'usd' },
      { id: 'in_other', status: 'paid', customer: 'cus_someone_else', total: 100, currency: 'usd' },
      { id: 'in_bad', status: 'paid', customer: `cus_${run}`, total: 100, currency: 'usd', invoice_pdf: 'javascript:alert(1)' },
    ];
    const inv = (await http.get('/api/billing/invoices').set(admin).expect(200)).body;
    expect(stripe.gets.find((g) => g.startsWith('/v1/invoices'))).toContain(`subscription=sub_${run}`);
    expect(inv.enabled).toBe(true);
    expect(inv.invoices.map((i: { id: string }) => i.id)).toEqual(['in_2', 'in_bad']);
    expect(inv.invoices[0]).toMatchObject({
      number: 'SC-0002',
      status: 'paid',
      total: 9900,
      currency: 'USD',
      plan: 'Business',
      pdfUrl: 'https://pay.stripe.com/invoice/acct_1/in_2/pdf',
    });
    expect(inv.invoices[1].pdfUrl).toBeNull();
  });

  it('has no invoices without online billing, and only administrators can open any of it', async () => {
    await clearIntegrations(prisma, 'stripe');
    expect((await http.get('/api/billing/invoices').set(admin).expect(200)).body).toEqual({ enabled: false, invoices: [] });
    const email = `viewer-${run}@test.zapx`;
    await http.post('/api/users').set(admin).send({ name: 'Vee', email, password: 'member-password-1', role: 'VIEWER' });
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: 'enterprise' } });
    await prisma.user.update({ where: { email }, data: { disabledAt: null } });
    const login = await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200);
    const viewer = { Authorization: `Bearer ${login.body.token}` };
    await http.get('/api/billing/overview').set(viewer).expect(403);
    await http.post('/api/billing/change').set(viewer).send({ plan: 'free' }).expect(403);
    await http.delete('/api/billing/change').set(viewer).expect(403);
    await http.get('/api/billing/invoices').set(viewer).expect(403);
    await http.get('/api/billing/overview').expect(401);
  });
});
