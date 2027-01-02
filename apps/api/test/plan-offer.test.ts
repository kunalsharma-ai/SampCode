/** Plans and prices changed from the Master Samp Console: what Stripe charges, what clients may use and what visitors see always agree. */
import { vi } from 'vitest';

const keys = vi.hoisted(() => {
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.ALLOW_SIGNUP = 'true';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  return generateKeyPairSync('ed25519');
});

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { createApp, type ApiApp } from '../src/http/app';
import { manifestSchema, plansSaveResultSchema, plansStatusSchema, publicPlansSchema, signRequest } from '../src/master/contract';
import { BillingService } from '../src/plans/billing.service';
import { PlanOfferService } from '../src/plans/plan-offer.service';
import { clearIntegrations, saveIntegration } from './support/integrations';

const run = `po${Date.now().toString(36)}`;
/** Stripe: keeps the prices made in it, and refuses when told to. */
const stripe = {
  prices: new Map<string, Record<string, unknown>>(),
  made: [] as URLSearchParams[],
  checkouts: [] as URLSearchParams[],
  subscription: {} as Record<string, unknown>,
  refuse: false,
};
let server: Server;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let tenantId: string;
const before = new Map<string, number>();

const call = (method: 'GET' | 'POST', path: string, scope: string, body?: object) => {
  const full = `/api/master/v1/${path}`;
  const text = body ? JSON.stringify(body) : '';
  const actor = { id: 'u1', name: 'Master Admin' };
  const token = signRequest({
    privateKey: keys.privateKey,
    keyId: 'k_test',
    app: 'sampcode',
    actor,
    scope,
    method,
    path: full,
    body: text,
  });
  const r = (method === 'GET' ? http.get(full) : http.post(full)).set('Authorization', `Bearer ${token}`);
  return body ? r.set('Content-Type', 'application/json').send(text) : r;
};
const status = async () => plansStatusSchema.parse((await call('GET', 'plan-catalogue', 'plans.read').expect(200)).body);
const save = async (change: object, baseVersion?: string) => {
  const body = { baseVersion: baseVersion ?? (await status()).version, change };
  return plansSaveResultSchema.parse((await call('POST', 'plan-catalogue', 'plans.write', body).expect(200)).body);
};
const id = (name: string) => `${name}-${run}`.toLowerCase();
const planOf = (s: { plans: Array<{ id: string }> }, name: string) =>
  s.plans.find((p) => p.id === id(name)) as Awaited<ReturnType<typeof status>>['plans'][number];
const visible = async (name: string) => {
  const all = publicPlansSchema.parse((await http.get('/api/public/plan-catalogue').expect(200)).body);
  return all.plans.find((p) => p.key === id(name));
};
const monthly = (amount: number, currency = 'USD') => [{ currency, every: 'month', amount }];
const overview = async () => (await http.get('/api/billing/overview').set(admin).expect(200)).body;
const stripeOn = (prices: Record<string, string> = {}) =>
  saveIntegration(prisma, 'stripe', {
    secretKey: 'sk_test_zapx_po', // secret-scan:allow (fake test value)
    webhookSecret: 'whsec_test_po', // secret-scan:allow (fake test value)
    prices: JSON.stringify(prices),
  });
const stripePrice = (key: string, cents: number, more = {}) =>
  stripe.prices.set(key, { id: key, unit_amount: cents, currency: 'usd', product: 'prod_1', recurring: { interval: 'month' }, ...more });

beforeAll(async () => {
  const pem = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  process.env.MASTER_CONSOLE_KEYS = `k_test=${pem}`;
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (c: Buffer) => (body += c.toString()));
    req.on('end', () => {
      const json = (code: number, data: unknown) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
      const path = req.url ?? '';
      const form = new URLSearchParams(body);
      if (stripe.refuse) return json(402, { error: { message: 'Your account cannot do this' } });
      if (req.method === 'POST' && path === '/v1/prices') {
        stripe.made.push(form);
        const made = `price_made${stripe.made.length}`;
        const recurring = { interval: form.get('recurring[interval]') };
        stripePrice(made, Number(form.get('unit_amount')), { currency: form.get('currency'), product: 'prod_new', recurring });
        return json(200, stripe.prices.get(made));
      }
      if (path.startsWith('/v1/prices/') && stripe.prices.has(path.slice(11))) return json(200, stripe.prices.get(path.slice(11)));
      if (path === '/v1/checkout/sessions') {
        stripe.checkouts.push(form);
        return json(200, { id: 'cs_1', url: 'https://checkout.stripe.test/cs_1' });
      }
      if (path.startsWith('/v1/subscriptions/')) return json(200, stripe.subscription);
      json(404, { error: { message: 'Unknown path' } });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.STRIPE_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  resetConfig();
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await clearIntegrations(prisma, 'stripe');
  for (const p of await prisma.subscriptionPlan.findMany()) before.set(p.code, p.sortOrder);
  const person = { organization: `Plans ${run}`, name: 'Pia', email: `pia-${run}@test.zapx`, password: 'correct-horse-battery' };
  const reg = await http.post('/api/auth/register').send(person).expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
});

afterAll(async () => {
  if (prisma) {
    await clearIntegrations(prisma, 'stripe');
    await prisma.tenant.updateMany({ where: { id: tenantId }, data: { plan: 'free' } });
    await prisma.subscriptionPlan.deleteMany({ where: { code: { endsWith: run } } });
    for (const [code, sortOrder] of before) await prisma.subscriptionPlan.updateMany({ where: { code }, data: { sortOrder } });
  }
  await app?.close();
  await new Promise((r) => server.close(r));
  delete process.env.STRIPE_API_BASE;
  delete process.env.MASTER_CONSOLE_KEYS;
  resetConfig();
});

describe('plans from the Master Console', () => {
  it('is offered in the manifest, and lists the plans there are today', async () => {
    const m = manifestSchema.parse((await call('GET', 'manifest', 'connection').expect(200)).body);
    expect(m.plans).toEqual({ readScope: 'plans.read', writeScope: 'plans.write' });
    const s = await status();
    expect(s).toMatchObject({ subscriptions: { on: true, canSwitch: false }, priceAppliesTo: 'new', contentsApplyTo: 'all' });
    expect(s.plans.find((p) => p.id === 'free')).toMatchObject({ prices: [{ amount: 0 }], active: true, public: true });
    await call('GET', 'plan-catalogue', 'stats.read').expect(403);
    await call('POST', 'plan-catalogue', 'plans.read', { baseVersion: s.version, change: { kind: 'order', ids: [] } }).expect(403);
  });

  it('adds a plan that visitors see only once it is public, with the same price and features', async () => {
    const plan = {
      name: `Studio ${run}`,
      text: 'For studios',
      prices: monthly(49.5, 'INR'),
      features: ['dashboard', 'sso', 'mobile:capi'],
      limits: { seats: 7, completesPerMonth: null },
      points: ['Help by email'],
    };
    const r = await save({ kind: 'add', plan });
    expect(r.outcome).toBe('applied');
    expect(r.status.plans.at(-1)).toMatchObject({ id: id('Studio'), ...plan, public: false, active: true, subscribers: 0 });
    expect(r.status.plans.at(-1)!.limits).toEqual({ seats: 7, completesPerMonth: null, interviewers: 2, liveSurveys: 2 });
    expect(await visible('Studio')).toBeUndefined();

    await save({ kind: 'change', id: id('Studio'), plan: { public: true, highlighted: true } });
    const shown = await visible('Studio');
    expect(shown).toMatchObject({ text: 'For studios', prices: plan.prices, highlighted: true, points: ['Help by email'] });
    expect(shown!.features.filter((f) => f.included).map((f) => f.name)).toEqual(['Dashboard', 'Single sign-on', 'CAPI (face to face)']);
    expect(shown).not.toHaveProperty('subscribers');
    const audit = await prisma.auditEvent.findFirst({
      where: { action: 'super.plan_updated', entityId: id('Studio') },
      orderBy: { createdAt: 'desc' },
    });
    expect(JSON.stringify(audit)).toContain('Master Console: Master Admin');
  });

  it('changes only what is sent, and refuses what SampCode does not keep', async () => {
    const was = planOf(await status(), 'Studio');
    const { status: s } = await save({ kind: 'change', id: id('Studio'), plan: { limits: { seats: 9 } } });
    expect(planOf(s, 'Studio')).toEqual({ ...was, limits: { ...was.limits, seats: 9 } });
    const bad = await save({
      kind: 'change',
      id: id('Studio'),
      plan: { prices: [...monthly(1), ...monthly(2, 'EUR')], limits: { seats: 1.5, rockets: 1 }, features: ['teleport'] },
    });
    expect(bad.outcome).toBe('refused');
    expect(Object.keys(bad.fields!).sort()).toEqual(['features.teleport', 'limits.rockets', 'limits.seats', 'prices']);
    expect((await save({ kind: 'subscriptions', on: false })).outcome).toBe('refused');
    expect((await save({ kind: 'change', id: 'nothing', plan: { name: 'X' } })).outcome).toBe('refused');
  });

  it('changes nothing with an old version', async () => {
    const old = (await status()).version;
    await save({ kind: 'change', id: id('Studio'), plan: { text: 'Newer' } });
    const r = await save({ kind: 'change', id: id('Studio'), plan: { text: 'Older' } }, old);
    expect(r.outcome).toBe('conflict');
    expect(planOf(r.status, 'Studio').text).toBe('Newer');
    const both = await status();
    const two = await Promise.all(['A', 'B'].map((text) => save({ kind: 'change', id: id('Studio'), plan: { text } }, both.version)));
    expect(two.map((x) => x.outcome).sort()).toEqual(['applied', 'conflict']);
  });

  it('puts the plans in a new order, on the website as well', async () => {
    const ids = (await status()).plans.map((p) => p.id);
    const turned = [ids.at(-1)!, ...ids.slice(0, -1)];
    expect((await save({ kind: 'order', ids: turned })).status.plans.map((p) => p.id)).toEqual(turned);
    expect((await http.get('/api/public/plan-catalogue').expect(200)).body.plans[0].key).toBe(turned[0]);
    expect((await save({ kind: 'order', ids: turned.slice(1) })).outcome).toBe('refused');
  });

  it('really refuses a feature that is switched off, and not only hides it', async () => {
    await save({ kind: 'change', id: id('Studio'), plan: { features: ['dashboard', 'projects'] } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: id('Studio') } });
    await http.get('/api/projects').set(admin).expect(200);
    await save({ kind: 'change', id: id('Studio'), plan: { features: ['dashboard', 'settings'] } });
    await http.get('/api/projects').set(admin).expect(403);
    expect(planOf(await status(), 'Studio').subscribers).toBe(1);
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: 'free' } });
  });
});

describe('with online payment', () => {
  it('shows no price that Stripe does not charge, until the price is saved and made there', async () => {
    await stripeOn();
    expect(planOf(await status(), 'Studio').prices).toEqual([]);
    expect((await save({ kind: 'change', id: id('Studio'), plan: { text: 'No new price' } })).outcome).toBe('applied');
    expect(stripe.made).toHaveLength(0);

    const r = await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(49.5, 'INR') } });
    expect(planOf(r.status, 'Studio').prices).toEqual(monthly(49.5, 'INR'));
    expect(Object.fromEntries(stripe.made[0]!)).toEqual({
      unit_amount: '4950',
      currency: 'inr',
      'recurring[interval]': 'month',
      'metadata[plan]': id('Studio'),
      'product_data[name]': `SampCode Studio ${run}`,
    });
    expect((await visible('Studio'))!.prices).toEqual(monthly(49.5, 'INR'));
  });

  it('charges a new client the price that is shown, and keeps the earlier price for who has it', async () => {
    await http
      .post('/api/billing/change')
      .set(admin)
      .send({ plan: id('Studio') })
      .expect(200);
    expect(stripe.checkouts.at(-1)!.get('line_items[0][price]')).toBe('price_made1');
    stripe.subscription = { id: 'sub_po', customer: 'cus_po', status: 'active', items: { data: [{ price: { id: 'price_made1' } }] } };
    await prisma.tenant.update({ where: { id: tenantId }, data: { billingCustomerId: `cus_${run}`, billingSubscriptionId: 'sub_po' } });
    await app.get(BillingService).sync(tenantId, 'sub_po');
    expect(await prisma.tenant.findUnique({ where: { id: tenantId } })).toMatchObject({
      plan: id('Studio'),
      billingPriceId: 'price_made1',
    });

    await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(60, 'INR') } });
    expect(stripe.made[1]!.get('product')).toBe('prod_new');
    expect((await visible('Studio'))!.prices).toEqual(monthly(60, 'INR'));
    expect((await overview()).current).toMatchObject({ code: id('Studio'), priceCents: 4950, currency: 'INR' });
    // Stripe tells about the client with the old price again: the plan stays.
    await app.get(BillingService).sync(tenantId, 'sub_po');
    expect((await prisma.tenant.findUnique({ where: { id: tenantId } }))!.plan).toBe(id('Studio'));

    // Going back to an earlier price uses the one Stripe has.
    await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(49.5, 'INR') } });
    expect(stripe.made).toHaveLength(2);
  });

  it('keeps the old price when Stripe refuses the new one, and says why', async () => {
    stripe.refuse = true;
    const r = await save({ kind: 'change', id: id('Studio'), plan: { name: 'Changed', prices: monthly(99, 'INR') } });
    stripe.refuse = false;
    expect(r).toMatchObject({ outcome: 'refused', message: 'Stripe refused the request: Your account cannot do this' });
    expect(planOf(r.status, 'Studio')).toMatchObject({ name: `Studio ${run}`, prices: monthly(49.5, 'INR') });
    const yen = await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(500, 'JPY') } });
    expect(yen).toMatchObject({ outcome: 'refused', message: expect.stringContaining('JPY') });
  });

  it('shows what Stripe charges for a price typed in Integrations, whatever the plan said', async () => {
    stripePrice('price_hand', 7700);
    await stripeOn({ [id('Studio')]: 'price_hand' });
    expect(planOf(await status(), 'Studio').prices).toEqual(monthly(77));
    stripePrice('price_tiers', 100, { billing_scheme: 'tiered' });
    await stripeOn({ [id('Studio')]: 'price_tiers' });
    expect(planOf(await status(), 'Studio').prices).toEqual([]);
    // One that Stripe does not know: no price is shown.
    await stripeOn({ [id('Studio')]: 'price_gone' });
    expect(planOf(await status(), 'Studio').prices).toEqual([]);
    // A new price from the Master Console replaces it.
    await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(80) } });
    expect(planOf(await status(), 'Studio').prices).toEqual(monthly(80));
    expect(await app.get(BillingService).planForPrice('price_hand')).toBe(id('Studio'));
  });

  it('makes nothing in Stripe for a preview', async () => {
    const made = stripe.made.length;
    const row = (await call('GET', 'plans', 'plans.read').expect(200)).body.items.find((x: { id: string }) => x.id === id('Studio'));
    expect(row.fields.price).toBe('USD 80.00 a month');
    const body = (mode: string) => ({
      id: `plan-${mode}-${run}`,
      mode,
      type: 'plan.update',
      targetId: id('Studio'),
      baseVersion: row.version,
      params: { name: 'Studio', price: 81, currency: 'USD', interval: 'month', webFeatures: 'dashboard,settings', active: true },
    });
    expect((await call('POST', 'commands', 'plans.write', body('preview')).expect(200)).body.outcome).toBe('preview');
    expect(stripe.made).toHaveLength(made);
    expect(planOf(await status(), 'Studio').prices).toEqual(monthly(80));
    expect((await call('POST', 'commands', 'plans.write', body('execute')).expect(200)).body.outcome).toBe('applied');
    expect(stripe.made).toHaveLength(made + 1);
    expect(planOf(await status(), 'Studio')).toMatchObject({ prices: monthly(81), points: ['Help by email'], public: true });
  });

  it('cannot sell a plan that is hidden or no longer offered, and its clients keep it', async () => {
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { plan: 'free', billingSubscriptionId: null, billingStatus: null, billingCustomerId: null },
    });
    for (const part of [{ public: false }, { active: false, public: true }]) {
      await save({ kind: 'change', id: id('Studio'), plan: part });
      expect(await visible('Studio')).toBeUndefined();
      expect((await overview()).plans.some((p: { code: string }) => p.code === id('Studio'))).toBe(false);
      await http
        .post('/api/billing/checkout')
        .set(admin)
        .send({ plan: id('Studio') })
        .expect(400);
    }
    await prisma.tenant.update({ where: { id: tenantId }, data: { plan: id('Studio') } });
    await http.get('/api/auth/me').set(admin).expect(200);
    expect((await overview()).current.code).toBe(id('Studio'));
  });

  it('tells a free plan from one without a price', async () => {
    const free = await save({ kind: 'change', id: id('Studio'), plan: { prices: monthly(0), active: true } });
    expect(planOf(free.status, 'Studio').prices).toEqual(monthly(0));
    const ask = await save({ kind: 'change', id: id('Studio'), plan: { prices: [], priceText: 'On request' } });
    expect(planOf(ask.status, 'Studio')).toMatchObject({ prices: [], priceText: 'On request' });
    expect(await visible('Studio')).toMatchObject({ prices: [], priceText: 'On request' });
  });
});

it('reads plans saved before these parts existed', async () => {
  const code = id('Older');
  await prisma.$runCommandRaw({
    insert: 'SubscriptionPlan',
    documents: [
      { _id: code, name: 'Older', priceCents: 1000, currency: 'USD', interval: 'year', limits: {}, active: true, sortOrder: 990 },
    ],
  });
  await prisma.subscriptionPlan.updateMany({ where: { code }, data: { createdAt: new Date(), updatedAt: new Date() } });
  await clearIntegrations(prisma, 'stripe');
  const older = (await app.get(PlanOfferService).status()).plans.find((p) => p.id === code);
  expect(older).toMatchObject({ public: true, highlighted: false, points: [], priceText: '', prices: [{ every: 'year', amount: 10 }] });
});
