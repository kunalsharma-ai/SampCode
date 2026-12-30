/**
 * Kunal 2026-12-30: My account shows my details, my organization's plan and the state of its subscription
 * (GET /api/me/account), for every role.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { subscriptionOf } from '../src/users/account.controller';

const run = `acct${Date.now().toString(36)}`;
const DAY = 86_400_000;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let tenantId: string;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Account ${run}`, name: 'Asha Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
});

afterAll(async () => {
  await app?.close();
});

describe('GET /api/me/account', () => {
  it('returns my details, the plan with usage and features, and the subscription', async () => {
    await http
      .post('/api/auth/login')
      .send({ email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
      .expect(200);
    const a = (await http.get('/api/me/account').set(admin).expect(200)).body;
    expect(a.profile).toMatchObject({
      name: 'Asha Admin',
      email: `admin-${run}@test.zapx`,
      role: 'ADMIN',
      organization: `Account ${run}`,
      projectScope: 'ALL',
      lastSignInMethod: 'password',
      accessStartsAt: null,
      accessExpiresAt: null,
    });
    expect(new Date(a.profile.memberSince).getTime()).toBeGreaterThan(Date.now() - DAY);
    expect(new Date(a.profile.lastSignInAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(a.plan.name).toBeTruthy();
    expect(a.plan.usage).toMatchObject({ seats: 1, interviewers: 0, liveSurveys: 0, completesThisMonth: 0 });
    expect(a.plan.limits).toHaveProperty('completesPerMonth');
    expect(a.plan.featuresTotal).toBeGreaterThan(0);
    expect(a.plan.features.length).toBeLessThanOrEqual(a.plan.featuresTotal);
    expect(a.subscription).toMatchObject({ state: 'active', source: 'operator', endsAt: null, canManage: true });
  });

  it('shows plan changes, trial end dates and expiry set by the super admin', async () => {
    const ends = new Date(Date.now() + 10 * DAY);
    await prisma.tenant.update({
      where: { id: tenantId },
      data: { plan: 'team', subscriptionStatus: 'trialing', subscriptionEndsAt: ends },
    });
    let a = (await http.get('/api/me/account').set(admin).expect(200)).body;
    expect(a.plan).toMatchObject({ code: 'team', name: 'Team' });
    expect(a.plan.limits.completesPerMonth).toBe(5000);
    expect(a.subscription.state).toBe('trial');
    expect(new Date(a.subscription.endsAt).getTime()).toBe(ends.getTime());

    await prisma.tenant.update({
      where: { id: tenantId },
      data: { subscriptionStatus: 'active', subscriptionEndsAt: new Date(Date.now() - DAY) },
    });
    a = (await http.get('/api/me/account').set(admin).expect(200)).body;
    expect(a.subscription.state).toBe('expired');
  });

  it('is open to every role, with the access period and no manage link for non-admins', async () => {
    const email = `viewer-${run}@test.zapx`;
    const until = new Date(Date.now() + 5 * DAY);
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: 'Vik Viewer', email, password: 'member-password-1', role: 'VIEWER', accessExpiresAt: until.toISOString() })
      .expect(201);
    await prisma.user.update({ where: { email }, data: { accessExpiresAt: until } });
    const login = await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200);
    const viewer = { Authorization: `Bearer ${login.body.token}` };
    const a = (await http.get('/api/me/account').set(viewer).expect(200)).body;
    expect(a.profile).toMatchObject({ name: 'Vik Viewer', role: 'VIEWER', lastSignInMethod: 'password' });
    expect(new Date(a.profile.accessExpiresAt).getTime()).toBe(until.getTime());
    expect(a.subscription.canManage).toBe(false);
    // Another member's details are never in my answer.
    expect(JSON.stringify(a)).not.toContain(`admin-${run}`);
  });

  it('needs a signed-in member', async () => {
    await http.get('/api/me/account').expect(401);
  });
});

describe('subscription state', () => {
  const base = {
    plan: 'team',
    subscriptionStatus: 'active',
    subscriptionEndsAt: null,
    suspendedAt: null,
    billingSubscriptionId: null,
    billingStatus: null,
    billingPeriodEnd: null,
  };

  it('uses Stripe when billing is on and there is a Stripe subscription', () => {
    const end = new Date('2027-02-01T00:00:00Z');
    const t = { ...base, billingSubscriptionId: 'sub_1', billingStatus: 'past_due', billingPeriodEnd: end };
    expect(subscriptionOf(t, true)).toMatchObject({ state: 'past_due', source: 'stripe', endsAt: end });
    expect(subscriptionOf({ ...t, billingStatus: 'canceled' }, true).state).toBe('cancelled');
    // Billing turned off: the operator's state applies.
    expect(subscriptionOf(t, false)).toMatchObject({ state: 'active', source: 'operator' });
  });

  it('reads a suspended organization as suspended whatever else is stored', () => {
    const at = new Date();
    expect(subscriptionOf({ ...base, suspendedAt: at, billingSubscriptionId: 'sub_1', billingStatus: 'active' }, true)).toMatchObject({
      state: 'suspended',
      since: at,
    });
  });

  it('reads an end date in the past as expired, and keeps cancelled', () => {
    const past = new Date(Date.now() - DAY);
    expect(subscriptionOf({ ...base, subscriptionStatus: 'trialing', subscriptionEndsAt: past }, false).state).toBe('expired');
    expect(subscriptionOf({ ...base, subscriptionStatus: 'cancelled', subscriptionEndsAt: past }, false).state).toBe('cancelled');
  });
});
