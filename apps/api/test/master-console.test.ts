/** The connection to the Master Samp Console: off by default, signed, one scope per route, and no secrets in answers. */
import { vi } from 'vitest';

const keys = vi.hoisted(() => {
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  return { good: generateKeyPairSync('ed25519'), other: generateKeyPairSync('ed25519') };
});

import type { KeyObject } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/common/prisma.service';
import { createApp, type ApiApp } from '../src/http/app';
import {
  commandResultSchema,
  detailSchema,
  manifestSchema,
  pageSchema,
  statsSchema,
  healthSchema,
  emailStatusSchema,
} from '../src/master/contract';
import { LISTS } from '../src/master/manifest';
import { masterKeys } from '../src/master/master.guard';
import { signRequest } from '../src/master/contract';
import { clearIntegrations } from './support/integrations';

const run = `mc${Date.now().toString(36)}`;
const line = (k: KeyObject) =>
  k
    .export({ type: 'spki', format: 'pem' })
    .toString()
    .split('\n')
    .filter((l) => l && !l.startsWith('-'))
    .join('');

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let tenantId: string;

const sign = (path: string, scope: string, o: { key?: KeyObject; app?: string; method?: string; body?: string } = {}) =>
  `Bearer ${signRequest({
    privateKey: o.key ?? keys.good.privateKey,
    keyId: 'k_test',
    app: o.app ?? 'sampcode',
    actor: { id: 'u1', name: 'Master Admin' },
    scope,
    method: o.method ?? 'GET',
    path,
    body: o.body ?? '',
  })}`;
const get = (path: string, scope: string, o = {}) => {
  const full = `/api/master/v1/${path}`;
  return http.get(full).set('Authorization', sign(full, scope, o));
};
const post = (path: string, scope: string, body: object) => {
  const full = `/api/master/v1/${path}`;
  const text = JSON.stringify(body);
  return http
    .post(full)
    .set('Authorization', sign(full, scope, { method: 'POST', body: text }))
    .set('Content-Type', 'application/json')
    .send(text);
};

beforeAll(async () => {
  process.env.MASTER_CONSOLE_KEYS = `k_test=${line(keys.good.publicKey)}`;
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await clearIntegrations(prisma, 'smtp', 'sendgrid');
  const t = await prisma.tenant.create({ data: { name: `Client ${run}`, plan: 'free' } });
  tenantId = t.id;
  await prisma.user.create({
    data: { tenantId, email: `member-${run}@test.zapx`, name: 'Member', role: 'ADMIN', passwordHash: 'not-a-real-hash' },
  });
  await prisma.auditEvent.create({
    data: { tenantId, actorId: null, action: 'super.organization_updated', entityType: 'tenant', entityId: tenantId, data: {} },
  });
  await prisma.auditEvent.create({
    data: { tenantId, actorId: null, action: 'survey.published', entityType: 'survey', entityId: 'x', data: {} },
  });
});
afterAll(async () => {
  delete process.env.MASTER_CONSOLE_KEYS;
  if (prisma) await clearIntegrations(prisma, 'smtp', 'sendgrid');
  await app?.close();
});

describe('who gets in', () => {
  it('refuses what is not signed for SampCode, this address and now, and each request a second time', async () => {
    const path = '/api/master/v1/manifest';
    await http.get(path).expect(401);
    await get('manifest', 'connection', { key: keys.other.privateKey }).expect(401);
    await get('manifest', 'connection', { app: 'sampcrew' }).expect(401);
    await http.get(path).set('Authorization', sign('/api/master/v1/health', 'connection')).expect(401);
    const once = sign(path, 'connection');
    await http.get(path).set('Authorization', once).expect(200);
    await http.get(path).set('Authorization', once).expect(401);
  });

  it('a body that was changed on the way is refused', async () => {
    const path = '/api/master/v1/email/test';
    await http
      .post(path)
      .set('Authorization', sign(path, 'email.write', { method: 'POST', body: '{"to":"a@example.com"}' }))
      .send({ to: 'b@example.com' })
      .expect(401);
  });

  it('each route only with its own scope', async () => {
    await get('manifest', 'stats.read').expect(403);
    await get('users', 'clients.read').expect(403);
    await get('email', 'email.write').expect(403);
    await post('email/test', 'email.read', { to: 'a@example.com' }).expect(403);
  });

  it('answers 404 while no key is set, or the setting is wrong', async () => {
    const saved = process.env.MASTER_CONSOLE_KEYS;
    for (const v of ['', 'k_x=nonsense']) {
      process.env.MASTER_CONSOLE_KEYS = v;
      const off = createApp();
      await request(off.getHttpServer()).get('/api/master/v1/manifest').expect(404);
    }
    process.env.MASTER_CONSOLE_KEYS = saved;
    expect(() => masterKeys('abc')).toThrow(/must look like/);
    expect(Object.keys(masterKeys(` ${saved} ,`))).toEqual(['k_test']);
  });
});

describe('what it answers', () => {
  it('every list in the manifest works and fills only the columns it names', async () => {
    const m = (await get('manifest', 'connection').expect(200)).body;
    manifestSchema.parse(m);
    expect(m).toMatchObject({ contract: 1, application: { key: 'sampcode' }, email: { readScope: 'email.read' } });
    const scopes = m.scopes.map((s: { key: string }) => s.key);
    for (const l of LISTS) {
      expect(scopes).toContain(l.scope);
      const parent = l.parent ? `&parent=${tenantId}` : '';
      const page = pageSchema.parse((await get(`${l.resource}?limit=5${parent}`, l.scope).expect(200)).body);
      const own = m.commands.filter((c: { target: string }) => c.target === l.resource);
      const needed = [
        ...l.columns.map((c) => c.key),
        ...own.flatMap((c: { fields: Array<{ from?: string }> }) => c.fields.flatMap((f) => f.from ?? [])),
      ];
      for (const item of page.items) for (const c of item.commands ?? []) expect(own.map((x: { type: string }) => x.type)).toContain(c);
      // A row of each list has what its columns and forms read.
      const row = page.items[0];
      if (row && l.resource !== 'website') expect(needed.filter((k) => !(k in row.fields))).toEqual([]);
      if (row && l.details) detailSchema.parse((await get(`${l.resource}/${row.id}`, l.scope).expect(200)).body);
      expect(JSON.stringify(page)).not.toMatch(/passwordHash|not-a-real-hash|totp|setupToken/);
    }
  });

  it('searches, pages without repeats, and keeps survey work out of the log', async () => {
    const found = (await get(`organisations?q=${run}`, 'clients.read').expect(200)).body;
    expect(found).toMatchObject({ total: 1, next: null, items: [{ id: tenantId, fields: { status: 'Active' } }] });
    const ids: string[] = [];
    let after = '';
    for (let i = 0; i < 3; i++) {
      const p = (await get(`features?limit=4${after}`, 'features.read').expect(200)).body;
      ids.push(...p.items.map((x: { id: string }) => x.id));
      after = `&after=${p.next}`;
    }
    expect(new Set(ids).size).toBe(12);
    const log = (await get('audit?limit=100', 'audit.read').expect(200)).body.items as Array<{ fields: { what: string } }>;
    expect(log.map((x) => x.fields.what)).toContain('Organization updated');
    expect(log.map((x) => x.fields.what).join()).not.toContain('published');
    await get('users?after=abc', 'users.read').expect(400);
  });

  it('counts what it can count and leaves out the rest', async () => {
    const s = (await get('stats', 'stats.read').expect(200)).body;
    statsSchema.strict().parse(s);
    healthSchema.parse((await get('health', 'connection').expect(200)).body);
    expect(s.clientsTotal).toBe(await prisma.tenant.count());
    for (const k of ['enquiriesTotal', 'registrationsPending']) expect(s).not.toHaveProperty(k);
    expect((await get('health', 'connection').expect(200)).body.checks[0]).toEqual({ name: 'Database', ok: true });
  });

  it('sets the account email up; the audit log names the Master administrator and never the password', async () => {
    const now = (await get('email', 'email.read').expect(200)).body;
    emailStatusSchema.parse(now);
    expect(now).toMatchObject({ source: 'none', automatic: [{ key: 'client.invitation', enabled: true, fixed: false }] });
    const password = 'master-typed-password-1'; // secret-scan:allow (fake test value)
    const settings = {
      host: 'smtp.example.com',
      port: 587,
      security: 'starttls',
      username: 'hello@example.com',
      password,
      fromName: 'SampCode',
      fromEmail: 'hello@example.com',
      replyTo: null,
      automatic: {},
    };
    const r = (await post('email', 'email.write', { baseVersion: now.version, settings }).expect(200)).body;
    expect(r).toMatchObject({
      outcome: 'applied',
      status: { host: 'smtp.example.com', port: 587, security: 'starttls', hasPassword: true },
    });
    expect((await post('email', 'email.write', { baseVersion: now.version, settings }).expect(200)).body.outcome).toBe('conflict');
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { entityId: 'smtp' }, orderBy: { createdAt: 'desc' } });
    expect(event.data).toMatchObject({ viaConsole: 'Master Console: Master Admin' });
    expect(JSON.stringify([r, event])).not.toContain(password);
  });
});

describe('changes', () => {
  let n = 0;
  const run1 = (type: string, scope: string, o: { target?: string; params?: object; base?: string | null; mode?: string; id?: string }) =>
    post('commands', scope, {
      id: o.id ?? `${run}-${++n}-command`,
      mode: o.mode ?? 'preview',
      type,
      targetId: o.target ?? null,
      params: o.params ?? {},
      baseVersion: o.base ?? null,
    }).expect(200);
  /** Preview, then do it, as the Master Console does. */
  const doIt = async (type: string, scope: string, target: string | undefined, params: object = {}) => {
    const preview = commandResultSchema.parse((await run1(type, scope, { target, params })).body);
    expect(preview).toMatchObject({ outcome: 'preview' });
    const done = commandResultSchema.parse((await run1(type, scope, { target, params, mode: 'execute', base: preview.version })).body);
    expect(done).toMatchObject({ outcome: 'applied' });
    expect(done.changes).toEqual(preview.changes);
    return done;
  };
  const tenant = (id = tenantId) => prisma.tenant.findUniqueOrThrow({ where: { id } });
  const clientRow = async () => (await get(`organisations?q=${run}`, 'clients.read').expect(200)).body.items[0];

  it('a preview shows the change and makes none; doing it is logged under the Master administrator', async () => {
    const params = { name: `Client ${run} Ltd`, notes: 'From the Master Console' };
    const p = (await run1('organisation.update', 'clients.write', { target: tenantId, params })).body;
    expect(p.changes).toContainEqual({ field: 'name', label: 'Organization', from: `Client ${run}`, to: params.name });
    expect((await tenant()).name).toBe(`Client ${run}`);
    const logged = () => prisma.auditEvent.count({ where: { tenantId, action: 'super.organization_updated', entityId: tenantId } });
    const before = await logged();
    await doIt('organisation.update', 'clients.write', tenantId, params);
    expect(await tenant()).toMatchObject({ name: params.name, adminNotes: params.notes });
    expect(await logged()).toBe(before + 1);
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId }, orderBy: { createdAt: 'desc' } });
    expect(event.data).toMatchObject({ viaConsole: 'Master Console: Master Admin' });
  });

  it('the same command is done once, an old version is a conflict, and the scope is checked', async () => {
    const version = (await clientRow()).version;
    const same = { id: `${run}-same-command`, target: tenantId, params: { reason: 'Test' }, mode: 'execute', base: version };
    const [a, b] = await Promise.all([1, 2].map(() => run1('organisation.suspend', 'clients.write', same)));
    expect(a!.body).toEqual(b!.body);
    expect(a!.body.outcome).toBe('applied');
    expect(await prisma.auditEvent.count({ where: { tenantId, action: 'super.organization_suspended' } })).toBe(1);
    const late = await run1('organisation.reactivate', 'clients.write', { target: tenantId, mode: 'execute', base: version });
    expect(late.body.outcome).toBe('conflict');
    await doIt('organisation.reactivate', 'clients.write', tenantId);
    expect((await tenant()).suspendedAt).toBeNull();
    const path = '/api/master/v1/commands';
    const body = JSON.stringify({
      id: `${run}-wrong-scope`,
      mode: 'preview',
      type: 'plan.delete',
      targetId: 'free',
      params: {},
      baseVersion: null,
    });
    await http
      .post(path)
      .set('Authorization', sign(path, 'clients.write', { method: 'POST', body }))
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(403);
  });

  it('refuses another plan for a client who pays through Stripe, already in the preview', async () => {
    await prisma.tenant.update({ where: { id: tenantId }, data: { billingSubscriptionId: 'sub_x', billingStatus: 'active' } });
    const params = { plan: 'business', status: 'active' };
    const r = (await run1('subscription.change', 'subscriptions.write', { target: tenantId, params })).body;
    expect(r).toMatchObject({ outcome: 'refused', message: expect.stringMatching(/Stripe/) });
    await prisma.tenant.update({ where: { id: tenantId }, data: { billingSubscriptionId: null, billingStatus: null } });
    await doIt('subscription.change', 'subscriptions.write', tenantId, { ...params, endsOn: '2030-01-31' });
    expect(await tenant()).toMatchObject({ plan: 'business', subscriptionEndsAt: new Date('2030-01-31T23:59:59.000Z') });
  });

  it('adds a client; its first administrator is queued for the one invitation; a preview leaves nothing behind', async () => {
    const params = { organization: `New ${run}`, adminName: 'N', adminEmail: `new-${run}@test.zapx`, plan: 'free', status: 'trialing' };
    await run1('organisation.create', 'clients.write', { params });
    expect(await prisma.tenant.count({ where: { name: params.organization } })).toBe(0);
    await doIt('organisation.create', 'clients.write', undefined, params);
    const t = await prisma.tenant.findFirstOrThrow({ where: { name: params.organization }, include: { users: true } });
    expect(t).toMatchObject({ plan: 'free', subscriptionStatus: 'trialing', users: [{ email: params.adminEmail }] });
    expect(await prisma.clientInvitation.findUnique({ where: { id: t.id } })).not.toBeNull();
    const again = (await run1('organisation.create', 'clients.write', { params, mode: 'execute' })).body;
    expect(again).toMatchObject({ outcome: 'refused', message: 'An account with this email already exists' });
  });

  it('switches a feature, and changes a member, but never a member of the operator organization', async () => {
    await doIt('feature.switch', 'features.write', `${tenantId}:analysis`, { surface: 'web', on: 'off' });
    expect((await tenant()).featureOverrides).toEqual({ web: { analysis: false } });
    const m = await prisma.user.findFirstOrThrow({ where: { tenantId } });
    await doIt('user.disable.client', 'users.write', m.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).disabledAt).not.toBeNull();
    await doIt('user.enable', 'users.write', m.id);
    const operator =
      (await prisma.tenant.findFirst({ where: { platformOperator: true } })) ??
      (await prisma.tenant.create({ data: { name: `Operator ${run}`, platformOperator: true } }));
    const boss = await prisma.user.create({
      data: { tenantId: operator.id, email: `boss-${run}@test.zapx`, name: 'Boss', role: 'ADMIN', passwordHash: 'x' },
    });
    expect((await run1('user.disable', 'users.write', { target: boss.id })).body.outcome).toBe('refused');
    await prisma.user.delete({ where: { id: boss.id } });
  });

  it('adds, edits and deletes a plan; the services of this process see it at once', async () => {
    const code = `p-${run}`;
    const plan = {
      name: 'Pilot',
      price: 12.5,
      currency: 'USD',
      interval: 'month',
      seats: 5,
      webFeatures: 'dashboard,analysis',
      active: true,
    };
    await doIt('plan.create', 'plans.write', undefined, { code, ...plan });
    expect(await prisma.subscriptionPlan.findUniqueOrThrow({ where: { code } })).toMatchObject({
      priceCents: 1250,
      webFeatures: ['dashboard', 'analysis'],
      limits: { seats: 5, interviewers: null },
    });
    await doIt('subscription.change', 'subscriptions.write', tenantId, { plan: code, status: 'active' });
    expect((await run1('plan.delete', 'plans.write', { target: code })).body).toMatchObject({ outcome: 'refused' });
    await doIt('subscription.change', 'subscriptions.write', tenantId, { plan: 'free', status: 'active' });
    const r = await doIt('plan.update', 'plans.write', code, { ...plan, seats: 7 });
    expect(r.changes).toEqual([{ field: 'seats', label: 'Team seats', from: '5', to: '7' }]);
    await doIt('plan.delete', 'plans.write', code);
  });

  it('answers a chat and a ticket, and edits website settings and sign-in rules', async () => {
    const m = await prisma.user.findFirstOrThrow({ where: { tenantId } });
    const chat = await prisma.supportConversation.create({ data: { tenantId, userId: m.id, status: 'OPEN', lastMessageAt: new Date() } });
    await doIt('chat.reply', 'tickets.write', chat.id, { body: 'Hello from the Master Console' });
    const page = (await get(`chats/${chat.id}`, 'tickets.read').expect(200)).body;
    expect(page.sections[0].messages[0]).toMatchObject({ who: 'Master Console: Master Admin (SampCode support)', note: 'Support' });
    await doIt('chat.resolve', 'tickets.write', chat.id);
    const saved = await prisma.platformIntegration.findUnique({ where: { key: 'website_seo' } });
    await doIt('website.page', 'settings.write', 'login', { title: `Sign in ${run}`, indexable: true });
    expect((await get('website', 'settings.read').expect(200)).body.items[2].fields.title).toBe(`Sign in ${run}`);
    const bad = await run1('website.general', 'settings.write', { target: 'general', params: { siteUrl: 'nonsense' } });
    expect(bad.body).toMatchObject({ outcome: 'refused', message: expect.stringContaining('https://host') });
    await prisma.platformIntegration.deleteMany({ where: { key: 'website_seo' } });
    if (saved) await prisma.platformIntegration.create({ data: { ...saved, settings: saved.settings ?? {} } });
    await doIt('security.update', 'admins.write', 'console', { requireTwoStep: false, sessionHours: 8 });
    await prisma.consoleSettings.deleteMany();
  });

  it('keeps the last Console owner, and sends no one-time link into an answer', async () => {
    await prisma.consoleAdmin.deleteMany();
    const o = await prisma.consoleAdmin.create({ data: { name: 'O', email: `o-${run}@test.zapx`, role: 'OWNER', passwordHash: 'x' } });
    for (const [type, params] of [
      ['admin.disable', {}],
      ['admin.role', { role: 'VIEWER' }],
    ] as const)
      expect((await run1(type, 'admins.write', { target: o.id, params })).body).toMatchObject({
        outcome: 'refused',
        message: expect.stringMatching(/only Console owner/),
      });
    await clearIntegrations(prisma, 'smtp', 'sendgrid');
    const noMail = (await run1('admin.link', 'admins.write', { target: o.id })).body;
    expect(noMail).toMatchObject({ outcome: 'refused', message: expect.stringMatching(/Email is not set up/) });
    const results = await prisma.masterCommand.findMany({ where: { id: { startsWith: run } } });
    expect(JSON.stringify(results)).not.toMatch(/token=|welcome#/);
    await prisma.consoleAdmin.deleteMany();
  });
});

describe('opening the Console without a second sign-in', () => {
  afterAll(() => prisma.consoleAdmin.deleteMany({ where: { email: { endsWith: `-${run}@test.zapx` } } }));
  const json = { 'Content-Type': 'application/json' };
  const open = (code: string) => http.post('/api/console/open').set(json).send({ code });
  const launch = async (admin: string) => (await post('launch', 'console.open', { admin }).expect(200)).body;
  const codeOf = (url: string) => url.split('/console/open#')[1]!;

  it('gives the linked account its own session, once, within a minute, and no more rights than it has', async () => {
    const a = await prisma.consoleAdmin.create({ data: { name: 'Vera', email: `vera-${run}@test.zapx`, role: 'VIEWER' } });
    await prisma.consoleSettings.upsert({
      where: { id: 'console' },
      create: { id: 'console', requireTwoStep: true },
      update: { requireTwoStep: true },
    });
    try {
      await post('launch', 'admins.write', { admin: a.id }).expect(403);
      const r = await launch(a.id);
      expect(r.outcome).toBe('ready');
      const code = codeOf(r.url);
      const kept = await prisma.consoleLaunch.findFirstOrThrow({ where: { adminId: a.id } });
      expect(JSON.stringify(kept)).not.toContain(code);

      // Two at the same moment: one gets in.
      const both = await Promise.all([open(code), open(code)]);
      expect(both.map((x) => x.status).sort()).toEqual([204, 400]);
      const cookie = both.find((x) => x.status === 204)!.headers['set-cookie']![0]!.split(';')[0]!;
      const me = await http.get('/api/console/me').set('Cookie', cookie).expect(200);
      // Two-step sign-in was done in the Master Console, so it is not asked for again.
      expect(me.body).toMatchObject({ email: a.email, fromMaster: true, twoStepRequired: false });
      await http.get('/api/console/organizations').set('Cookie', cookie).expect(200);
      await http.get('/api/console/admins').set('Cookie', cookie).expect(403);
      await http.get('/api/super/overview').set('Cookie', cookie).expect(401);

      const log = await prisma.auditEvent.findMany({ where: { entityId: a.id }, orderBy: { createdAt: 'asc' } });
      expect(log.map((e) => e.action)).toEqual(['console.launch_requested', 'console.opened_from_master']);
      for (const e of log) expect(e.data).toMatchObject({ account: a.email, viaConsole: 'Master Console: Master Admin' });
      expect(JSON.stringify(log)).not.toContain(code);
    } finally {
      await prisma.consoleSettings.update({ where: { id: 'console' }, data: { requireTwoStep: false } });
    }
  });

  it('refuses a disabled or unknown account and a code that ran out, all codes alike', async () => {
    const a = await prisma.consoleAdmin.create({ data: { name: 'Dora', email: `dora-${run}@test.zapx`, role: 'ADMIN' } });
    expect((await launch('nobody')).outcome).toBe('refused');
    const late = codeOf((await launch(a.id)).url);
    await prisma.consoleLaunch.updateMany({ where: { adminId: a.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const answers = [await open(late), await open('x'.repeat(43))];
    const live = codeOf((await launch(a.id)).url);
    await prisma.consoleAdmin.update({ where: { id: a.id }, data: { disabledAt: new Date() } });
    answers.push(await open(live));
    expect(answers.map((x) => x.status)).toEqual([400, 400, 400]);
    expect(new Set(answers.map((x) => x.body.message)).size).toBe(1);
    expect((await launch(a.id)).outcome).toBe('refused');
  });
});
