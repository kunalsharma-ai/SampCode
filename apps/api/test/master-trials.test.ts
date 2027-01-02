/** Free trials that the Master Samp Console starts for a visitor of a website: what they include, and starting one. */
import { vi } from 'vitest';

const keys = vi.hoisted(() => {
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.ALLOW_SIGNUP = 'true';
  process.env.SMTP_TEST_ENDPOINT = 'smtp://127.0.0.1:9';
  process.env.STUDIO_URL = 'http://studio.test';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  return generateKeyPairSync('ed25519');
});

import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from '../src/common/audit.service';
import { PrismaService } from '../src/common/prisma.service';
import { emailProvider } from '../src/distribution/mailer';
import { IntegrationSettingsService } from '../src/platform/integration-settings.service';
import { createApp, type ApiApp } from '../src/http/app';
import {
  manifestSchema,
  signRequest,
  trialSaveResultSchema,
  trialStartResultSchema,
  trialStatusSchema,
  type TrialStatus,
} from '../src/master/contract';
import { clearIntegrations } from './support/integrations';

const run = `tr${Date.now().toString(36)}`;
const mail = (who: string) => `${who}-${run}@test.zapx`;
const emails: Array<{ to: string[]; text: string }> = [];
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let smtp: SMTPServer;
let plan: string;
let small: string;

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
const status = async (): Promise<TrialStatus> => trialStatusSchema.parse((await call('GET', 'trial', 'trial.read').expect(200)).body);
const save = async (settings: object, baseVersion?: string) =>
  trialSaveResultSchema.parse(
    (
      await call('POST', 'trial', 'trial.write', {
        baseVersion: baseVersion ?? (await status()).version,
        settings: { days: 14, plan, features: {}, limits: {}, ...settings },
      }).expect(200)
    ).body,
  );
const request1 = (who: string, over = {}) => ({
  id: `request-${who}-${run}`,
  company: `Company ${who} ${run}`,
  name: 'Vic Visitor',
  email: mail(who),
  phone: '+91 98765 43210',
  country: 'IN',
  source: 'Sampledge website',
  ...over,
});
const start = async (who: string, over = {}) =>
  trialStartResultSchema.parse((await call('POST', 'trial/start', 'trial.start', request1(who, over)).expect(200)).body);
const client = (who: string) => prisma.tenant.findMany({ where: { users: { some: { email: mail(who) } } }, include: { users: true } });
const sentTo = (who: string) => emails.filter((e) => e.to.includes(mail(who)));
const feature = (s: TrialStatus, key: string) => s.features.find((f) => f.key === key)!;
const until = (check: () => unknown) => vi.waitFor(() => expect(check()).toBeTruthy(), { timeout: 8000 });

beforeAll(async () => {
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${pem
    .split('\n')
    .filter((l) => l && !l.startsWith('-'))
    .join('')}`;
  smtp = new SMTPServer({
    authOptional: true,
    disabledCommands: ['STARTTLS'],
    onAuth: (_a, _s, cb) => cb(null, { user: 'x' }),
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (c: Buffer) => (raw += c.toString()));
      stream.on('end', () => {
        const text = raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=');
        emails.push({ to: session.envelope.rcptTo.map((r) => r.address), text });
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
  process.env.SMTP_TEST_ENDPOINT = `smtp://127.0.0.1:${(smtp.server.address() as AddressInfo).port}`;
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await clearIntegrations(prisma, 'smtp', 'sendgrid');
  await prisma.trialOffer.deleteMany();
  await prisma.consoleSettings.deleteMany();
  if (!(await prisma.tenant.count())) await prisma.tenant.create({ data: { name: `Operator ${run}`, platformOperator: true } });
  [plan, small] = [`plan-${run}`, `small-${run}`];
  const limits = { seats: 4, interviewers: 1, liveSurveys: 2, completesPerMonth: null, sso: true, scim: false };
  await prisma.subscriptionPlan.create({
    data: {
      code: plan,
      name: 'Trial plan',
      limits,
      webFeatures: ['dashboard', 'reports', 'sso'],
      mobileFeatures: ['dashboard'],
      sortOrder: 900,
    },
  });
  await prisma.subscriptionPlan.create({
    data: {
      code: small,
      name: 'Small plan',
      limits: { ...limits, sso: false },
      webFeatures: ['dashboard'],
      mobileFeatures: [],
      sortOrder: 901,
    },
  });
});
afterAll(async () => {
  delete process.env.MASTER_CONSOLE_KEYS;
  if (prisma) {
    await clearIntegrations(prisma, 'smtp', 'sendgrid');
    await prisma.trialOffer.deleteMany();
    await prisma.consoleSettings.deleteMany();
  }
  emailProvider(); // closes the open mail connection
  await app?.close();
  await new Promise<void>((r) => (smtp ? smtp.close(() => r()) : r()));
});

describe('what a trial includes', () => {
  it('is in the manifest, and starts as 14 days, blocked while no email can go out', async () => {
    const m = (await call('GET', 'manifest', 'connection').expect(200)).body;
    expect(manifestSchema.parse(m).trial).toEqual({ readScope: 'trial.read', writeScope: 'trial.write', startScope: 'trial.start' });
    expect(await status()).toMatchObject({ days: 14, appliesTo: 'new', blocked: expect.stringContaining('Email is not set up') });
    expect(await start('early')).toMatchObject({ outcome: 'refused' });
    expect(await client('early')).toHaveLength(0);
    await call('POST', 'trial/start', 'trial.write', request1('early')).expect(403);
  });

  it('saves days, plan and features; the limits come with the plan', async () => {
    const r = await save({ days: 21, features: { analysis: true, reports: false, dashboard: true } });
    expect(r.outcome).toBe('applied');
    expect(r.status).toMatchObject({ days: 21, plan });
    expect(['analysis', 'reports', 'dashboard', 'webhooks'].map((k) => feature(r.status, k).included)).toEqual([true, false, true, false]);
    expect(r.status.limits[0]).toMatchObject({ key: 'seats', value: 4, fixed: true });
    // What equals the plan is not kept, so a later change of the plan reaches the trial.
    expect((await prisma.trialOffer.findFirstOrThrow()).features).toEqual({ analysis: true, reports: false });
  });

  it('refuses what SampCode cannot do, and an old version', async () => {
    expect((await save({ plan: 'nope' })).fields).toHaveProperty('plan');
    expect((await save({ limits: { seats: 50 } })).fields).toHaveProperty('seats');
    expect((await save({ limits: { seats: 4 }, days: 21 })).outcome).toBe('applied');
    expect((await save({ features: { nonsense: true } })).fields).toHaveProperty('nonsense');
    expect((await save({ plan: small, features: { sso: true } })).fields).toHaveProperty('sso');
    const { version } = await status();
    expect((await save({ days: 10 }, version)).outcome).toBe('applied');
    expect((await save({ days: 11 }, version)).outcome).toBe('conflict');
    const two = (await status()).version;
    const both = await Promise.all([save({ days: 21 }, two), save({ days: 22 }, two)]);
    expect(both.map((b) => b.outcome).sort()).toEqual(['applied', 'conflict']);
    expect((await save({ days: 21 })).outcome).toBe('applied');
  });
});

describe('starting a trial', () => {
  beforeAll(async () => {
    const e = (await call('GET', 'email', 'email.read').expect(200)).body;
    const settings = {
      host: 'smtp.example.com',
      port: 587,
      security: 'starttls',
      username: 'hello@example.com',
      password: 'mail-password-1', // secret-scan:allow (fake test value)
      fromName: 'SampCode',
      fromEmail: 'hello@example.com',
      replyTo: null,
      automatic: {},
    };
    const r = (await call('POST', 'email', 'email.write', { baseVersion: e.version, settings }).expect(200)).body;
    expect(r.outcome).toBe('applied');
    expect((await status()).blocked).toBeNull();
  });

  it('creates the client on trial, with its features, one email, and a way in', async () => {
    const r = await start('first');
    if (r.outcome !== 'started') throw new Error(JSON.stringify(r));
    const [t] = await client('first');
    expect(t).toMatchObject({ id: r.client.id, name: `Company first ${run}`, plan, subscriptionStatus: 'trialing' });
    expect(t!.subscriptionEndsAt!.toISOString()).toBe(r.endsAt);
    expect(Math.round((Date.parse(r.endsAt!) - Date.now()) / 86_400_000)).toBe(21);
    expect(t!.featureOverrides).toEqual({ web: { analysis: true, reports: false }, mobile: { analysis: true } });
    expect(t!.trialFeatures).toEqual(t!.featureOverrides); // These go when the trial ends.
    expect(t!.adminNotes).toContain('Sampledge website');
    const log = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId: t!.id, action: 'super.trial_started' } });
    expect(log.data).toMatchObject({ source: 'Sampledge website', viaConsole: 'Master Console: Master Admin' });

    await until(() => sentTo('first').length);
    const token = /token=([\w-]+)/.exec(sentTo('first')[0]!.text)?.[1] ?? /#([\w-]{20,})/.exec(sentTo('first')[0]!.text)?.[1];
    await http.post('/api/auth/reset-password').send({ token, password: 'correct-horse-battery' }).expect(204);
    const login = await http
      .post('/api/auth/login')
      .send({ email: mail('first'), password: 'correct-horse-battery' })
      .expect(200);
    const me = (await http.get('/api/auth/me').set('Authorization', `Bearer ${login.body.token}`).expect(200)).body;
    expect(me.entitlements.features).toMatchObject({ dashboard: true, analysis: true, reports: false, webhooks: false });
    // The switched-off feature is refused by the API as well, and the plan's limit holds.
    await http.get('/api/business-reports/options').set('Authorization', `Bearer ${login.body.token}`).expect(403);
    const row = (await call('GET', `organisations/${t!.id}`, 'clients.read').expect(200)).body.row;
    expect(row.fields).toMatchObject({ status: 'Trial' });
  });

  it('the same request twice, also at the same moment, gives one client and one email', async () => {
    const all = await Promise.all([start('twice'), start('twice'), start('twice')]);
    for (const r of all) expect(r).toEqual(all[0]);
    expect(all[0]!.outcome).toBe('started');
    expect(await start('twice')).toEqual(all[0]);
    expect(await client('twice')).toHaveLength(1);
    await until(() => sentTo('twice').length);
    await new Promise((r) => setTimeout(r, 300));
    expect(sentTo('twice')).toHaveLength(1);
  });

  it('two requests for one address at the same moment give one client', async () => {
    const two = await Promise.all([start('same', { id: `a-same-${run}` }), start('same', { id: `b-same-${run}` })]);
    expect(two.map((r) => r.outcome).sort()).toEqual(['exists', 'started']);
    expect(await client('same')).toHaveLength(1);
  });

  it('leaves an account that exists as it is, and the ordinary sign-up too', async () => {
    const signUp = { organization: `Plain ${run}`, name: 'Plain', email: mail('plain'), password: 'correct-horse-battery' };
    await http.post('/api/auth/register').send(signUp).expect(201);
    const before = await client('plain');
    expect(before[0]).toMatchObject({ subscriptionStatus: 'active', subscriptionEndsAt: null, featureOverrides: {} });
    expect(await start('plain')).toEqual({ outcome: 'exists' });
    expect(await client('plain')).toEqual(before);
  });

  it('a failure halfway leaves nothing behind, and the next try works', async () => {
    // The last step before the answer is saved fails, when the client is already made.
    const record = AuditService.prototype.record;
    const spy = vi.spyOn(AuditService.prototype, 'record').mockImplementation(function (this: AuditService, ...a) {
      return a[1] === 'super.trial_started' ? Promise.reject(new Error('broken on purpose')) : record.apply(this, a);
    });
    await call('POST', 'trial/start', 'trial.start', request1('half')).expect(500);
    spy.mockRestore();
    expect(await client('half')).toHaveLength(0);
    expect(await prisma.user.count({ where: { email: mail('half') } })).toBe(0);
    expect(await prisma.clientInvitation.count({ where: { email: mail('half') } })).toBe(0);
    expect((await start('half')).outcome).toBe('started');
    await until(() => sentTo('half').length);
    expect(sentTo('half')).toHaveLength(1);
  });

  it('a change reaches later trials only, and a switched-off invitation stops new ones', async () => {
    const [running] = await client('first');
    await save({ days: 7, plan: small, features: {} });
    expect((await start('later')).outcome).toBe('started');
    expect((await client('later'))[0]).toMatchObject({ plan: small });
    expect((await client('first'))[0]).toMatchObject({ plan, subscriptionEndsAt: running!.subscriptionEndsAt });
    await prisma.consoleSettings.upsert({
      where: { id: 'console' },
      create: { id: 'console', clientInvitation: false },
      update: { clientInvitation: false },
    });
    expect((await status()).blocked).toContain('switched off');
    expect((await start('off')).outcome).toBe('refused');
    expect(await client('off')).toHaveLength(0);
  });
});

describe('a trial for someone with a Sampledge account', () => {
  const issuer = 'https://accounts.example.test/realms/sampledge';
  const connect = (enabled: boolean) =>
    prisma.platformOidc.upsert({
      where: { id: 'platform' },
      create: { id: 'platform', enabled, issuer, clientId: 'sampcode', clientSecretSealed: '' },
      update: { enabled, issuer },
    });
  beforeAll(async () => {
    await prisma.consoleSettings.deleteMany();
  });
  const person = (who: string) => ({ identity: { issuer, sub: `sub-${who}-${run}` } });
  afterAll(async () => {
    await prisma.platformOidc.deleteMany({});
  });

  it('is linked at once, and the invitation leads to signing in instead of a password', async () => {
    await connect(true);
    expect((await start('ida', person('ida'))).outcome).toBe('started');
    const user = (await client('ida'))[0]!.users[0]!;
    expect(await prisma.oidcIdentity.findUnique({ where: { userId: user.id } })).toMatchObject({
      subject: person('ida').identity.sub,
      madeUpHash: user.passwordHash,
    });
    await until(() => sentTo('ida').length);
    expect(sentTo('ida')[0]!.text).toContain('/api/auth/oidc/start?login_hint=');
    expect(sentTo('ida')[0]!.text).not.toContain('reset-password');
    // The same person with another email gets no second account.
    expect((await start('ida2', person('ida'))).outcome).toBe('exists');
    expect(await client('ida2')).toHaveLength(0);
  });

  it('never makes the first client of a fresh server the organization that runs it', async () => {
    // As with an empty database: nobody runs the installation, and the trial client is the oldest organization.
    const ran = (await prisma.tenant.findMany({ where: { platformOperator: true }, select: { id: true } })).map((t) => t.id);
    const keys = process.env.MASTER_CONSOLE_KEYS;
    await prisma.tenant.updateMany({ where: { id: { in: ran } }, data: { platformOperator: false } });
    try {
      expect((await start('first1', person('first1'))).outcome).toBe('started');
      const made = (await client('first1'))[0]!;
      const oldest = (data: object) => prisma.tenant.update({ where: { id: made.id }, data: { createdAt: new Date(0), ...data } });
      await oldest({});
      const settings = app.get(IntegrationSettingsService);
      const { issuer: iss, sub } = person('first1').identity;
      const found = await call('POST', 'identity/find', 'identity.read', { issuer: iss, sub, email: mail('first1') }).expect(200);
      expect(found.body.accounts).toHaveLength(1);
      expect(await settings.isOperator(made.id)).toBe(false);
      // Also without the Master Console, and also for somebody who signed up while it is connected.
      delete process.env.MASTER_CONSOLE_KEYS;
      expect(await settings.isOperator(made.id)).toBe(false);
      process.env.MASTER_CONSOLE_KEYS = keys;
      await oldest({ madeAsClient: false });
      expect(await settings.isOperator(made.id)).toBe(false);
      expect(await prisma.tenant.count({ where: { platformOperator: true } })).toBe(0);
      // The first organization that signs up on a server of its own runs it, as before.
      delete process.env.MASTER_CONSOLE_KEYS;
      expect(await settings.isOperator(made.id)).toBe(true);
      await oldest({ platformOperator: false, createdAt: new Date() });
    } finally {
      process.env.MASTER_CONSOLE_KEYS = keys;
      await prisma.tenant.updateMany({ where: { id: { in: ran } }, data: { platformOperator: true } });
    }
  });

  it('is refused, without leaving anything behind, for a person who is suspended everywhere', async () => {
    const { identity } = person('sam');
    await call('POST', 'identity/state', 'identity.write', { ...identity, active: false, at: new Date().toISOString() }).expect(200);
    expect(await start('sam', { identity })).toMatchObject({ outcome: 'refused', message: expect.stringContaining('suspended') });
    expect(await client('sam')).toHaveLength(0);
  });

  it('has an ordinary account with a password while sign-in with Sampledge accounts is off', async () => {
    await connect(false);
    expect((await start('off', person('off'))).outcome).toBe('started');
    const user = (await client('off'))[0]!.users[0]!;
    expect(await prisma.oidcIdentity.count({ where: { userId: user.id } })).toBe(0);
    await until(() => sentTo('off').length);
    expect(sentTo('off')[0]!.text).toContain('reset-password');
  });
});
