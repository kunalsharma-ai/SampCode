/** The switches for the whole application that the Master Samp Console sets (ADR 0109). */
import { vi } from 'vitest';

const keys = vi.hoisted(() => {
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.ALLOW_SIGNUP = 'true';
  process.env.LOGIN_RATE_PER_MINUTE = '1000';
  process.env.SIGNUP_RATE_PER_MINUTE = '1000';
  process.env.STUDIO_URL = 'http://studio.test';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  return generateKeyPairSync('ed25519');
});

import type { AddressInfo } from 'node:net';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { EntrySecurity } from '../src/security/entry-security';
import { AutomationService } from '../src/automation/automation.service';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { DistributionService } from '../src/distribution/distribution.service';
import type { EmailProvider } from '../src/distribution/mailer';
import { createApp, type ApiApp } from '../src/http/app';
import { CallbackWorker } from '../src/integrations/callback.worker';
import { JobWorker } from '../src/jobs/job.worker';
import { controlResultSchema, controlsStatusSchema, manifestSchema, signRequest, statsSchema, type Control } from '../src/master/contract';
import { EmailSettingsService } from '../src/notifications/email-settings.service';
import { isOn, setSwitches } from '../src/platform/controls';
import { ControlsService } from '../src/platform/controls.service';
import { ClientInvitationService } from '../src/platform/client-invitation.service';

const run = `ct${Date.now().toString(36)}`;
const PASSWORD = 'Sunrise-Lantern-47'; // secret-scan:allow (fake test value)
const mail = (who: string) => `${who}-${run}@test.zapx`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let passwordHash: string;
let clientId: string;
let operatorId: string;
let madeOperator = false;

const call = (method: 'GET' | 'POST', path: string, scope: string, body?: object) => {
  const full = `/api/master/v1/${path}`;
  const text = body ? JSON.stringify(body) : '';
  const token = signRequest({
    privateKey: keys.privateKey,
    keyId: 'k_test',
    app: 'sampcode',
    actor: { id: 'u1', name: 'Master Admin' },
    scope,
    method,
    path: full,
    body: text,
  });
  const r = (method === 'GET' ? http.get(full) : http.post(full)).set('Authorization', `Bearer ${token}`);
  return body ? r.set('Content-Type', 'application/json').send(text) : r;
};
const status = async () => controlsStatusSchema.parse((await call('GET', 'controls', 'controls.read').expect(200)).body);
const set = async (key: string, on: boolean, more: object = {}) =>
  controlResultSchema.parse(
    (await call('POST', 'controls', 'controls.write', { key, on, baseVersion: null, reason: '', message: '', ...more }).expect(200)).body,
  );
const switched = async (key: string, on: boolean, more: object = {}) =>
  expect(await set(key, on, more)).toMatchObject({ outcome: 'applied' });
const find = (s: { controls: Control[] }, key: string) => s.controls.find((c) => c.key === key)!;

const login = (who: string) => http.post('/api/auth/login').send({ email: mail(who), password: PASSWORD });
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const session = async (who: string) => bearer((await login(who).expect(200)).body.token as string);
const me = (auth: Record<string, string>) => http.get('/api/auth/me').set(auth);
const register = (who: string) =>
  http.post('/api/auth/register').send({ organization: `New ${who} ${run}`, name: 'New', email: mail(who), password: PASSWORD });
const member = (tenantId: string, who: string, role: 'ADMIN' | 'PROGRAMMER', superAdmin = false) =>
  prisma.user.create({ data: { tenantId, email: mail(who), name: who, role, superAdmin, passwordHash } });
const apiKey = async (auth: Record<string, string>) =>
  bearer((await http.post('/api/api-keys').set(auth).send({ name: 'Key', role: 'PROGRAMMER' }).expect(201)).body.key as string);
const open = async () => {
  await prisma.platformControls.deleteMany();
  await app.get(ControlsService).refresh();
};

beforeAll(async () => {
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${pem
    .split('\n')
    .filter((l) => l && !l.startsWith('-'))
    .join('')}`;
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await open();
  passwordHash = await hash(PASSWORD, 4);
  const operator = await prisma.tenant.findFirst({ where: { platformOperator: true } });
  madeOperator = !operator;
  operatorId = (operator ?? (await prisma.tenant.create({ data: { name: `Operator ${run}`, platformOperator: true } }))).id;
  clientId = (await prisma.tenant.create({ data: { name: `Client ${run}`, plan: 'enterprise', madeAsClient: true } })).id;
  await member(operatorId, 'operator', 'ADMIN');
  await member(clientId, 'super', 'ADMIN', true);
  await member(clientId, 'admin', 'ADMIN');
  await member(clientId, 'programmer', 'PROGRAMMER');
});
beforeEach(open);
afterAll(async () => {
  delete process.env.MASTER_CONSOLE_KEYS;
  if (prisma) {
    await open();
    if (madeOperator) await prisma.tenant.update({ where: { id: operatorId }, data: { platformOperator: false } });
  }
  await app?.close();
});

describe('the route', () => {
  it('is in the manifest, and everything starts as the server was set up', async () => {
    const m = manifestSchema.parse((await call('GET', 'manifest', 'connection').expect(200)).body);
    expect(m.controls).toEqual({ readScope: 'controls.read', writeScope: 'controls.write' });
    const s = await status();
    expect(s.controls.filter((c) => !c.on).map((c) => c.key)).toEqual(['maintenance']);
    // SampCode has no super admins inside a client, so that switch is not offered.
    expect(s.controls.map((c) => c.key)).not.toContain('super-admin-access');
    expect(s.controls.filter((c) => c.key.startsWith('feature.'))).toHaveLength(m.modules.length);
    expect(await prisma.platformControls.count()).toBe(0);
    await call('GET', 'controls', 'stats.read').expect(403);
    await call('POST', 'controls', 'controls.read', { key: 'login', on: false, baseVersion: null }).expect(403);
  });

  it('checks the version, unless it is an emergency, and takes the same state twice', async () => {
    const old = (await status()).version;
    const first = await set('login', false, { baseVersion: old, reason: 'Test' });
    expect(first.outcome).toBe('applied');
    expect(first.status.version).not.toBe(old);
    expect(await set('registration', false, { baseVersion: old })).toMatchObject({ outcome: 'conflict' });
    expect(find(await status(), 'registration').on).toBe(true);
    const again = await set('login', false, { baseVersion: old });
    expect(again).toMatchObject({ outcome: 'applied', status: { version: first.status.version } });
    await switched('registration', false);
    expect(await set('feature.nothing', false)).toMatchObject({ outcome: 'refused' });
    await call('POST', 'controls', 'controls.write', { key: 'Not a key', on: false, baseVersion: null }).expect(400);
    const log = await prisma.auditEvent.findMany({
      where: { action: 'platform.switch_changed', entityId: 'login' },
      orderBy: { createdAt: 'desc' },
    });
    expect(log[0]!.data).toMatchObject({ before: true, after: false, reason: 'Test' });
    expect(JSON.stringify(log[0]!.data)).toContain('Master Admin');
  });

  it('keeps every change when several come at the same moment', async () => {
    const wanted = ['login', 'registration', 'notifications', 'feature.reports', 'feature.exports'];
    await Promise.all(wanted.map((key) => switched(key, false)));
    const s = await status();
    expect(wanted.filter((key) => find(s, key).on)).toEqual([]);
  });

  it('follows a change from another process within seconds, and a start again', async () => {
    await prisma.platformControls.create({
      data: { id: 'controls', switches: { login: { on: false, message: '', at: new Date().toISOString() } } },
    });
    expect(isOn('login')).toBe(true);
    await vi.waitFor(() => expect(isOn('login')).toBe(false), { timeout: 8000 });
    await login('admin').expect(403);
    setSwitches({});
    const second = createApp();
    await second.init();
    expect(isOn('login')).toBe(false);
    await second.close();
  });
});

describe('the application', () => {
  it('closes everything but the way back, and signs everybody out', async () => {
    const admin = await session('admin');
    const key = await apiKey(admin);
    const health = async () => (await call('GET', 'health', 'connection').expect(200)).body;
    const failing = async () =>
      (await health()).checks.filter((c: { ok: boolean }) => !c.ok).map((c: { name: string }) => c.name) as string[];
    const before = await failing();
    await switched('application', false, { message: 'Closed until <b>Monday</b>.' });
    const paths = ['/api/public/service-state', '/api/public/website-seo', '/api/public/plan-catalogue', '/api/projects', '/api/nothing'];
    for (const path of paths) {
      const r = await http.get(path).set(admin).expect(503);
      expect(r.body).toMatchObject({ message: 'Closed until <b>Monday</b>.', code: 'APPLICATION_OFF' });
    }
    await http.get('/api/projects').set(key).expect(503);
    await http.post('/api/billing/webhook').send({}).expect(503);
    await http.post('/api/public/s/some/start').send({}).expect(503);
    await login('super').expect(503);
    await register('closed').expect(503);
    // The browser itself goes to these, so they lead to the studio's page with the message.
    for (const path of ['oidc/start?next=/surveys', 'oidc/callback', 'sso/callback'])
      expect((await http.get(`/api/auth/${path}`).expect(303)).headers.location).toBe('/login');
    expect((await http.post('/api/auth/sso/saml/acs').expect(303)).headers.location).toBe('/login');
    // The way back: the health check, the Master Console, and SampCode's own Console.
    expect((await http.get('/api/health').expect(200)).body).toEqual({ ok: true });
    expect(before).toEqual(expect.arrayContaining(await failing()));
    await http
      .post('/api/console/login')
      .send({ email: mail('nobody'), password: PASSWORD })
      .expect(401);
    await http.get('/api/console/me').expect(401);

    await switched('application', true);
    await me(admin).expect(401);
    await me(await session('admin')).expect(200);
    await http.get('/api/projects').set(key).expect(200);
  });

  it('stops what sends by itself, and loses nothing that waits', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: mail('admin') } });
    const job = await prisma.job.create({
      data: { tenantId: clientId, createdById: user.id, type: 'qa_run', input: {}, createdAt: new Date(Date.now() - 3_600_000) },
    });
    const email = await prisma.emailMessage.create({
      data: { tenantId: clientId, event: 'survey_live', toEmail: 'x@example.com', subject: 's', text: 't', state: 'PENDING' },
    });
    const invitation = await prisma.clientInvitation.create({
      data: { id: clientId, userId: user.id, email: user.email, needsPassword: true, status: 'QUEUED' },
    });
    await switched('application', false);
    await app.get(JobWorker).runOnce();
    await app.get(CallbackWorker).runOnce();
    await app.get(ClientInvitationService).sweep();
    const checks = (await call('GET', 'health', 'connection').expect(200)).body.checks as Array<{ name: string; ok: boolean }>;
    expect(checks.find((c) => c.name === 'Background work')!.ok).toBe(true);
    expect(await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ status: 'QUEUED', attempts: 0 });
    expect(await prisma.emailMessage.findUniqueOrThrow({ where: { id: email.id } })).toMatchObject({ state: 'PENDING', attempts: 0 });
    expect(await prisma.clientInvitation.findUniqueOrThrow({ where: { id: invitation.id } })).toMatchObject({ attempts: 0 });
    await switched('application', true);
    await app.get(JobWorker).runOnce();
    expect((await prisma.job.findUniqueOrThrow({ where: { id: job.id } })).attempts).toBe(1);
    await prisma.job.delete({ where: { id: job.id } });
    await prisma.emailMessage.delete({ where: { id: email.id } });
    await prisma.clientInvitation.delete({ where: { id: invitation.id } });
  });

  it('ends open live connections', async () => {
    const server = app.getHttpServer();
    if (!server.listening) await new Promise<void>((r) => server.listen(0, r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/me/entitlements/stream`;
    const headers = await session('programmer');
    const reader = (await fetch(url, { headers })).body!.getReader();
    expect((await reader.read()).done).toBe(false);
    await switched('client-access', false);
    await vi.waitFor(async () => expect((await reader.read()).done).toBe(true), { timeout: 5000 });
    expect((await fetch(url, { headers })).status).toBe(401);
  });
});

describe('maintenance', () => {
  it('stops members and sign-in, and leaves the public pages and the sessions', async () => {
    const admin = await session('admin');
    const key = await apiKey(admin);
    await switched('maintenance', true, { message: 'Back at six.' });
    for (const auth of [admin, key])
      expect((await http.get('/api/projects').set(auth).expect(503)).body).toMatchObject({ code: 'MAINTENANCE', message: 'Back at six.' });
    expect((await login('admin').expect(503)).body.message).toBe('Back at six.');
    await register('maintenance').expect(503);
    await http.get('/api/public/website-seo').expect(200);
    expect((await http.get('/api/public/service-state').expect(200)).body).toEqual({ maintenance: 'Back at six.' });
    await http
      .post('/api/public/s/some/start')
      .send({})
      .expect((r) => expect(r.status).not.toBe(503));
    await switched('maintenance', false);
    expect((await http.get('/api/public/service-state').expect(200)).body).toEqual({ maintenance: null });
    await me(admin).expect(200);
    await http.get('/api/projects').set(key).expect(200);
  });
});

describe('signing in', () => {
  it('closes every way in, and present sessions go on', async () => {
    const admin = await session('admin');
    await switched('login', false);
    expect((await login('admin').expect(403)).body.code).toBe('LOGIN_OFF');
    await login('super').expect(403);
    await register('login').expect(403);
    expect(await prisma.user.count({ where: { email: mail('login') } })).toBe(0);
    await http
      .post('/api/auth/sso/start')
      .send({ email: mail('admin') })
      .expect(403);
    const closed = /sso_error=Signing%20in%20is%20switched%20off/;
    for (const path of ['/api/auth/sso/callback?code=a&state=b', '/api/auth/oidc/start'])
      expect((await http.get(path).expect(302)).headers.location).toMatch(closed);
    expect((await http.post('/api/auth/sso/saml/acs').send({}).expect(303)).headers.location).toMatch(closed);
    await http.post('/api/auth/oidc/link').send({ password: PASSWORD }).expect(403);
    await http
      .post('/api/auth/oidc/invitation')
      .send({ token: 'x'.repeat(30) })
      .expect(403);
    await me(admin).expect(200);
    await switched('login', true);
    await login('admin').expect(200);
    await me(admin).expect(200);
  });

  it('switches sign-up, which starts as the server setting says', async () => {
    await register('before').expect(201);
    await switched('registration', false);
    expect((await register('during').expect(403)).body.message).toBe('Sign-up is disabled');
    // Members whom a client adds are not affected.
    const added = { email: mail('added'), name: 'Added', role: 'PROGRAMMER', password: PASSWORD };
    await http
      .post('/api/users')
      .set(await session('admin'))
      .send(added)
      .expect(201);
    await switched('registration', true);
    await register('during').expect(201);
    await open();
    process.env.ALLOW_SIGNUP = 'false';
    resetConfig();
    expect(find(await status(), 'registration').on).toBe(false);
    await register('setting').expect(403);
    await switched('registration', true);
    await register('setting').expect(201);
    process.env.ALLOW_SIGNUP = 'true';
    resetConfig();
  });
});

describe('access', () => {
  it('signs clients out and refuses them, and nobody of the operator', async () => {
    const [admin, programmer, operator, owner] = [
      await session('admin'),
      await session('programmer'),
      await session('operator'),
      await session('super'),
    ];
    const key = await apiKey(admin);
    const scim = bearer((await http.post('/api/scim/token').set(admin).expect(201)).body.token as string);
    await switched('client-access', false, { message: 'Clients: call us.' });
    for (const auth of [admin, programmer]) expect((await me(auth).expect(401)).body.message).toBe('Clients: call us.');
    await me(key).expect(403);
    await http.get('/api/scim/v2/Users').set(scim).expect(503);
    expect((await login('programmer').expect(403)).body).toMatchObject({ code: 'ACCESS_OFF', message: 'Clients: call us.' });
    await register('client').expect(403);
    for (const auth of [operator, owner]) await me(auth).expect(200);
    await login('operator').expect(200);
    await switched('client-access', true);
    await me(programmer).expect(401);
    await me(await session('programmer')).expect(200);
    await me(operator).expect(200);
    await me(key).expect(200);
    await http.get('/api/scim/v2/Users').set(scim).expect(200);
  });

  it('does the same for administrators of clients only', async () => {
    const [admin, programmer, operator] = [await session('admin'), await session('programmer'), await session('operator')];
    await switched('admin-access', false);
    await me(admin).expect(401);
    await login('admin').expect(403);
    for (const auth of [programmer, operator]) await me(auth).expect(200);
    await switched('admin-access', true);
    await me(admin).expect(401);
    await me(await session('admin')).expect(200);
    await me(programmer).expect(200);
  });
});

describe('features', () => {
  const web = async (auth: Record<string, string>) =>
    (await http.get('/api/me/entitlements').set(auth).expect(200)).body.features as Record<string, boolean>;

  it('closes one for everybody, and brings back exactly what plans and clients had', async () => {
    const overrides = { web: { library: false }, mobile: { reports: false } };
    await prisma.tenant.update({ where: { id: clientId }, data: { featureOverrides: overrides } });
    const admin = await session('admin');
    const key = await apiKey(admin);
    const before = await web(admin);
    const saved = () =>
      Promise.all([prisma.subscriptionPlan.findMany({ orderBy: { code: 'asc' } }), prisma.tenant.findUnique({ where: { id: clientId } })]);
    const rows = await saved();
    await switched('feature.projects', false);
    await switched('feature.surveys.view', false);
    await switched('feature.library', false);
    for (const auth of [admin, key, await session('operator')])
      expect((await http.get('/api/projects').set(auth).expect(403)).body).toMatchObject({
        code: 'FEATURE_DISABLED',
        message: 'This feature is switched off for everybody at the moment.',
      });
    await http
      .get('/api/projects')
      .set({ ...admin, 'X-ZAPX-Client': 'mobile' })
      .expect(403);
    // Editing needs viewing.
    expect(await web(admin)).toMatchObject({ projects: false, 'surveys.view': false, 'surveys.edit': false });
    await http
      .get('/api/projects')
      .set(await session('super'))
      .expect(200);
    for (const f of ['projects', 'surveys.view', 'library']) await switched(`feature.${f}`, true);
    expect(await web(admin)).toEqual(before);
    expect(before.library).toBe(false);
    expect(await saved()).toEqual(rows);
    await http.get('/api/projects').set(key).expect(200);
    await prisma.tenant.update({ where: { id: clientId }, data: { featureOverrides: {} } });
  });

  it('closes what works outside the pages too', async () => {
    const admin = await session('admin');
    const key = await apiKey(admin);
    const scim = bearer((await http.post('/api/scim/token').set(admin).expect(201)).body.token as string);
    await switched('feature.api_keys', false);
    await me(key).expect(403);
    await me(admin).expect(200);
    await switched('feature.sso', false);
    await http.get('/api/scim/v2/Users').set(scim).expect(503);
    expect(
      (
        await http
          .post('/api/auth/sso/start')
          .send({ email: mail('admin') })
          .expect(403)
      ).body.code,
    ).toBe('FEATURE_DISABLED');
    await switched('feature.integrations', false);
    await http.get('/api/v1/vendor/outcomes').expect(403);
    const camera = () => app.get(EntrySecurity).setup({ plan: 'enterprise', featureOverrides: {} }).cameraChecks;
    const had = camera();
    await switched('feature.camera_checks', false);
    expect(camera()).toBe(false);
    await open();
    expect(camera()).toBe(had);
    await me(key).expect(200);
    await http.get('/api/scim/v2/Users').set(scim).expect(200);
  });

  it('makes waves, automation and webhooks wait', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: mail('admin') } });
    const hook = await prisma.webhook.create({
      data: { tenantId: clientId, url: 'https://example.com/x', secretEnc: 'x', events: [], createdById: user.id },
    });
    const delivery = await prisma.webhookDelivery.create({
      data: { tenantId: clientId, webhookId: hook.id, event: 'survey.published', payload: {}, state: 'PENDING' },
    });
    const rule = await prisma.automationRule.create({
      data: { tenantId: clientId, name: 'Rule', trigger: 'survey.published', actions: [], createdById: user.id },
    });
    const waiting = await prisma.automationRun.create({
      data: { tenantId: clientId, ruleId: rule.id, event: 'survey.published', data: {} },
    });
    for (const f of ['webhooks', 'automation', 'distribution']) await switched(`feature.${f}`, false);
    await app.get(CallbackWorker).runOnce();
    await app.get(AutomationService).pass();
    const send = vi.fn();
    expect(await app.get(DistributionService).pass({ send } as unknown as EmailProvider)).toEqual({ sent: 0, failed: 0, reminded: 0 });
    const state = async () => [
      (await prisma.webhookDelivery.findUniqueOrThrow({ where: { id: delivery.id } })).state,
      (await prisma.automationRun.findUniqueOrThrow({ where: { id: waiting.id } })).state,
    ];
    expect(await state()).toEqual(['PENDING', 'PENDING']);
    for (const f of ['webhooks', 'automation', 'distribution']) await switched(`feature.${f}`, true);
    await app.get(CallbackWorker).runOnce();
    await app.get(AutomationService).pass();
    expect(await state()).not.toContain('PENDING');
  });
});

describe('notifications', () => {
  it('sends no notices, and the emails for signing in still go out', async () => {
    const email = app.get(EmailSettingsService);
    const waiting = await prisma.emailMessage.create({
      data: { tenantId: clientId, event: 'survey_live', toEmail: 'x@example.com', subject: 's', text: 't', state: 'PENDING' },
    });
    const failed = async () =>
      (await call('GET', 'health', 'connection').expect(200)).body.checks.find((c: { name: string }) => c.name === 'Support emails');
    const before = await failed();
    await switched('notifications', false);
    expect(await email.deliverDue()).toEqual({ sent: 0, failed: 0, retrying: 0 });
    expect((await prisma.emailMessage.findUniqueOrThrow({ where: { id: waiting.id } })).attempts).toBe(0);
    const ticket = await http
      .post('/api/support/tickets')
      .set(await session('admin'))
      .field({
        subject: 'Help needed',
        details: 'Please help me with this.',
        priority: 'MEDIUM',
        email: mail('admin'),
        phone: '+91 98765 43210',
      });
    expect(ticket.body).toMatchObject({ number: expect.anything() });
    const row = await prisma.supportTicket.findFirstOrThrow({ where: { tenantId: clientId } });
    expect([row.emailState, row.memberEmailState]).toEqual(['FAILED', 'FAILED']);
    expect(await failed()).toEqual(before);
    // A forgotten password is no notice.
    await http
      .post('/api/auth/forgot-password')
      .send({ email: mail('programmer') })
      .expect(204);
    await switched('notifications', true);
    await email.deliverDue();
    expect((await prisma.emailMessage.findUniqueOrThrow({ where: { id: waiting.id } })).attempts).toBe(1);
    await prisma.emailMessage.delete({ where: { id: waiting.id } });
  });
});

it('gives the Master Console active people and the contact of each client', async () => {
  const client = (await call('GET', `organisations?q=${encodeURIComponent(`Client ${run}`)}`, 'clients.read').expect(200)).body.items[0];
  // The first administrator.
  expect(client.fields.email).toBe(mail('super'));
  const stats = async () => statsSchema.strict().parse((await call('GET', 'stats', 'stats.read').expect(200)).body);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: mail('programmer') } });
  const seen = (days: number) =>
    prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date(Date.now() - days * 86_400_000) } });
  await seen(31);
  const without = (await stats()).usersActive!;
  await seen(29);
  expect((await stats()).usersActive).toBe(without + 1);
});
