/**
 * The SampCode Console (ADR 0101): its own accounts, roles and two-step sign-in, the online-payment check on plan
 * changes, the account email settings and the one invitation each new client gets.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '500';
  process.env.LOGIN_RATE_PER_MINUTE = '500';
  process.env.SMTP_TEST_ENDPOINT = 'smtp://127.0.0.1:9';
});

import type { AddressInfo } from 'node:net';
import { hash } from 'bcryptjs';
import { SMTPServer } from 'smtp-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { permissionsOf } from '../src/console/console-permissions';
import { totpAt, totpStep } from '../src/console/totp';
import { emailProvider } from '../src/distribution/mailer';
import { createApp, type ApiApp } from '../src/http/app';
import { ClientInvitationService } from '../src/platform/client-invitation.service';
import { clearIntegrations } from './support/integrations';

const run = `con${Date.now().toString(36)}`;
const PASSWORD = 'a-long-console-password'; // secret-scan:allow (fake test value)
const MAILBOX = 'hello@sampcode-test.in';
const MAIL_PASSWORD = 'mailbox-password-0123'; // secret-scan:allow (fake test value)
const mail = (who: string) => `${who}-${run}@test.zapx`;

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let superAdmin: Record<string, string>;
let operatorId: string;
let smtp: SMTPServer;
let refuseMail = false;
const mails: Array<{ to: string[]; raw: string }> = [];
/** Console session cookies by person. */
const cookies: Record<string, string> = {};

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
const as = (who: string, method: Method, path: string) =>
  http[method](`/api/console/${path}`)
    .set('Cookie', cookies[who] ?? '')
    .set('x-zapx-csrf', '1');
const tokenIn = (url: string) => url.split('#')[1];

async function signIn(who: string, password = PASSWORD, code?: string) {
  const r = await http.post('/api/console/login').send({ email: mail(who), password, code });
  const cookie = (r.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
  if (cookie) cookies[who] = cookie.split(';')[0]!;
  return r;
}
async function addAdmin(who: string, role: string, permissions?: string[]) {
  const r = await as('owner', 'post', 'admins')
    .send({ name: who, email: mail(who), role, permissions })
    .expect(201);
  await http
    .post('/api/console/welcome')
    .send({ token: tokenIn(r.body.url), password: PASSWORD })
    .expect(200);
  await signIn(who);
  return r.body.admin.id as string;
}
const newClient = (who: string, label: string, extra: object = {}) =>
  as(who, 'post', 'organizations').send({
    organization: `${label} ${run}`,
    adminName: 'Contact',
    adminEmail: mail(label.toLowerCase().replace(/\s/g, '-')),
    plan: 'free',
    ...extra,
  });
const mailsTo = (label: string) => mails.filter((m) => m.to.includes(mail(label)));

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false,
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onAuth: (a, _s, cb) =>
      a.username === MAILBOX && a.password === MAIL_PASSWORD
        ? cb(null, { user: a.username })
        : cb(Object.assign(new Error(`bad login ${a.password}`), { responseCode: 535 })),
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (c: Buffer) => (raw += c.toString()));
      stream.on('end', () => {
        if (refuseMail) return cb(Object.assign(new Error('Try later'), { responseCode: 451 }));
        mails.push({ to: session.envelope.rcptTo.map((r) => r.address), raw: raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=') });
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
  process.env.SMTP_TEST_ENDPOINT = `smtp://127.0.0.1:${(smtp.server.address() as AddressInfo).port}`;
  resetConfig();
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  await clearIntegrations(prisma, 'smtp', 'sendgrid');
  await prisma.consoleAdmin.deleteMany();
  await prisma.consoleSession.deleteMany();
  await prisma.consoleSettings.deleteMany();
  const operator =
    (await prisma.tenant.findFirst({ where: { platformOperator: true } })) ??
    (await prisma.tenant.create({ data: { name: `Operator ${run}`, platformOperator: true } }));
  operatorId = operator.id;
  const passwordHash = await hash(PASSWORD, 4);
  await prisma.user.create({
    data: { tenantId: operatorId, email: mail('super'), name: 'Super', role: 'ADMIN', superAdmin: true, passwordHash },
  });
  const login = await http
    .post('/api/auth/login')
    .send({ email: mail('super'), password: PASSWORD })
    .expect(200);
  superAdmin = { Authorization: `Bearer ${login.body.token}` };
});

afterAll(async () => {
  if (prisma) {
    await clearIntegrations(prisma, 'smtp', 'sendgrid');
    await prisma.consoleAdmin.deleteMany();
    await prisma.consoleSession.deleteMany();
    await prisma.consoleSettings.deleteMany();
    await prisma.user.deleteMany({ where: { email: mail('super') } });
  }
  emailProvider();
  await app?.close();
  await new Promise<void>((r) => (smtp ? smtp.close(() => r()) : r()));
});

describe('the first owner', () => {
  it('is set up by a studio super admin, once', async () => {
    expect((await http.get('/api/console/status').expect(200)).body).toEqual({ ready: false });
    await http
      .post('/api/super/console')
      .send({ name: 'x', email: mail('x') })
      .expect(401);
    const r = await http
      .post('/api/super/console')
      .set(superAdmin)
      .send({ name: 'Owner', email: mail('owner') })
      .expect(201);
    expect(r.body.url).toContain('/console/welcome#');
    await http
      .post('/api/super/console')
      .set(superAdmin)
      .send({ name: 'Second', email: mail('second') })
      .expect(409);
    await http
      .post('/api/console/welcome')
      .send({ token: tokenIn(r.body.url), password: 'password12' })
      .expect(400);
    await http
      .post('/api/console/welcome')
      .send({ token: tokenIn(r.body.url), password: PASSWORD })
      .expect(200);
    await http
      .post('/api/console/welcome')
      .send({ token: tokenIn(r.body.url), password: PASSWORD })
      .expect(400);
    await signIn('owner');
    const me = (await as('owner', 'get', 'me').expect(200)).body;
    expect(me).toMatchObject({ email: mail('owner'), owner: true });
    expect(JSON.stringify(me)).not.toMatch(/passwordHash|setupTokenHash|totp/);
  });

  it('a Console session opens no studio route, and a studio session no Console route', async () => {
    await http.get('/api/auth/me').set('Cookie', cookies.owner!).expect(401);
    await http.get('/api/super/overview').set('Cookie', cookies.owner!).expect(401);
    await http.get('/api/console/overview').set(superAdmin).expect(401);
  });

  it('refuses a change without the CSRF header', async () => {
    await http
      .post('/api/console/admins')
      .set('Cookie', cookies.owner!)
      .send({ name: 'n', email: mail('n'), role: 'OWNER' })
      .expect(403);
  });

  it('shows the current super admins and who already has Console access', async () => {
    const before = (await as('owner', 'get', 'admins/super').expect(200)).body as Array<{ email: string; inConsole: boolean }>;
    expect(before.find((s) => s.email === mail('super'))).toMatchObject({ inConsole: false });
    await addAdmin('super', 'ADMIN');
    const after = (await as('owner', 'get', 'admins/super').expect(200)).body as Array<{ email: string; inConsole: boolean }>;
    expect(after.find((s) => s.email === mail('super'))).toMatchObject({ inConsole: true });
  });
});

describe('roles', () => {
  it('each role reaches what it says and nothing more', async () => {
    await addAdmin('viewer', 'VIEWER');
    await addAdmin('support', 'SUPPORT');
    await as('viewer', 'get', 'organizations').expect(200);
    await as('viewer', 'get', 'email').expect(200);
    await newClient('viewer', 'Nope').expect(403);
    await as('viewer', 'put', 'email/automatic')
      .send({ automatic: { 'client.invitation': false } })
      .expect(403);
    await as('support', 'get', 'support/inbox/tickets').expect(200);
    await as('support', 'get', 'email').expect(403);
    await as('support', 'get', 'activity').expect(403);
    for (const who of ['viewer', 'support', 'super']) {
      await as(who, 'get', 'admins').expect(403);
      await as(who, 'post', 'admins')
        .send({ name: 'n', email: mail('n'), role: 'OWNER' })
        .expect(403);
      await as(who, 'put', 'security').send({ requireTwoStep: false, sessionHours: 1 }).expect(403);
    }
  });

  it('a custom role gets what was picked; "manage" brings "view"', async () => {
    expect(permissionsOf({ role: 'CUSTOM', permissions: ['plans.manage'] })).toEqual(['plans.view', 'plans.manage']);
    expect(permissionsOf({ role: 'SOMETHING', permissions: ['plans.manage'] })).toEqual([]);
    await as('owner', 'post', 'admins')
      .send({ name: 'c', email: mail('c'), role: 'CUSTOM' })
      .expect(400);
  });

  it('only an owner may change members of the operator organization, so no role can make itself a super admin', async () => {
    const s = await prisma.user.findUniqueOrThrow({ where: { email: mail('super') } });
    await as('super', 'post', `users/${s.id}/password-reset`).send({}).expect(403);
    await as('super', 'post', `users/${s.id}/credentials`).send({}).expect(403);
    await as('super', 'patch', `users/${s.id}`).send({ disabled: true }).expect(403);
    await as('super', 'post', `organizations/${operatorId}/members`)
      .send({ name: 'M', email: mail('m'), role: 'ADMIN' })
      .expect(403);
    await as('owner', 'patch', `users/${s.id}`).send({ mobileAccess: true }).expect(200);
  });

  it('an owner cannot lock themselves out; disabling someone ends their session', async () => {
    const list = (await as('owner', 'get', 'admins').expect(200)).body as Array<{ id: string; email: string }>;
    const id = (who: string) => list.find((a) => a.email === mail(who))!.id;
    await as('owner', 'patch', `admins/${id('owner')}`)
      .send({ disabled: true })
      .expect(400);
    await as('owner', 'patch', `admins/${id('owner')}`)
      .send({ role: 'VIEWER' })
      .expect(400);
    await as('owner', 'patch', `admins/${id('support')}`)
      .send({ disabled: true })
      .expect(200);
    await as('support', 'get', 'me').expect(401);
    expect((await signIn('support')).status).toBe(401);
  });
});

describe('two-step sign-in', () => {
  it('asks for a code, takes it once, and can be required for everyone', async () => {
    await as('owner', 'put', 'security').send({ requireTwoStep: true, sessionHours: 12 }).expect(400);
    await as('owner', 'post', 'me/two-step').send({ currentPassword: 'wrong' }).expect(400);
    const { secret, url } = (await as('owner', 'post', 'me/two-step').send({ currentPassword: PASSWORD }).expect(200)).body;
    expect(url).toMatch(/^otpauth:\/\/totp\//);
    const code = totpAt(secret, totpStep());
    await as('owner', 'post', 'me/two-step/confirm').send({ code }).expect(204);
    expect((await signIn('owner')).body).toEqual({ codeNeeded: true });
    expect((await signIn('owner', PASSWORD, code)).status).toBe(401); // used already
    const r = await signIn('owner', PASSWORD, totpAt(secret, totpStep() + 1));
    expect(r.body).toEqual({ codeNeeded: false });
    await as('owner', 'put', 'security').send({ requireTwoStep: true, sessionHours: 12 }).expect(200);
    expect((await as('viewer', 'get', 'overview').expect(403)).body.code).toBe('TWO_STEP_REQUIRED');
    await as('owner', 'put', 'security').send({ requireTwoStep: false, sessionHours: 12 }).expect(200);
    await as('viewer', 'get', 'overview').expect(200);
  });
});

describe('plan changes for a client who pays online', () => {
  it('shows the effect first, refuses while Stripe is charging, and allows it after that ended', async () => {
    const id = (await newClient('owner', 'Payer').expect(201)).body.organization.id as string;
    await prisma.tenant.update({ where: { id }, data: { billingSubscriptionId: 'sub_test', billingStatus: 'active' } });
    const p = (await as('owner', 'post', `organizations/${id}/preview`).send({ plan: 'business' }).expect(200)).body;
    expect(p.changes).toEqual([expect.objectContaining({ label: 'Plan' })]);
    expect(p.refused).toMatch(/Stripe/);
    const r = await as('owner', 'patch', `organizations/${id}`).send({ plan: 'business' }).expect(409);
    expect(r.body.code).toBe('PAYS_ONLINE');
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id } })).plan).toBe('free');
    await as('owner', 'patch', `organizations/${id}`).send({ notes: 'Called them' }).expect(200);
    await prisma.tenant.update({ where: { id }, data: { billingStatus: 'canceled' } });
    await as('owner', 'patch', `organizations/${id}`).send({ plan: 'business' }).expect(200);
    const events = (await as('owner', 'get', `activity?tenantId=${id}`).expect(200)).body.events as Array<{ actor: { name: string } }>;
    expect(events[0]!.actor.name).toBe('Owner');
  });
});

describe('account email and the invitation to a new client', () => {
  const settings = {
    host: 'smtp.example.com',
    port: 465,
    security: 'tls',
    username: MAILBOX,
    password: MAIL_PASSWORD,
    fromName: 'SampCode',
    fromEmail: MAILBOX,
    replyTo: 'help@sampcode-test.in',
    automatic: {},
  };
  const status = async () => (await as('owner', 'get', 'email').expect(200)).body;
  const save = (patch: object, baseVersion: string) =>
    as('owner', 'post', 'email')
      .send({ baseVersion, settings: { ...settings, ...patch } })
      .expect(200);
  beforeEach(() => void (refuseMail = false));

  it('without a mail server the client is created, and the invitation is skipped for good', async () => {
    expect(await status()).toMatchObject({ configured: false, source: 'none', host: null, hasPassword: false });
    const r = await newClient('owner', 'Early').expect(201);
    expect(r.body.setup).toMatchObject({ emailed: false });
    const inv = await prisma.clientInvitation.findUniqueOrThrow({ where: { id: r.body.organization.id } });
    expect(inv).toMatchObject({ status: 'SKIPPED', detail: 'Email is not set up' });
  });

  it('saves, never shows the password, and keeps it only for the same server and account', async () => {
    const old = (await status()).version;
    const r = (await save({}, old)).body;
    expect(r).toMatchObject({
      outcome: 'applied',
      status: { configured: true, security: 'tls', hasPassword: true, replyTo: settings.replyTo },
    });
    expect((await save({ fromName: 'X' }, old)).body.outcome).toBe('conflict');
    const { password: _password, ...noPassword } = settings;
    const version = r.status.version;
    const moved = await as('owner', 'post', 'email')
      .send({ baseVersion: version, settings: { ...noPassword, host: 'smtp.evil.example' } })
      .expect(200);
    expect(moved.body).toMatchObject({
      outcome: 'refused',
      fields: { password: expect.any(String) },
      status: { host: 'smtp.example.com' },
    });
    expect((await save({ host: '127.0.0.1' }, version)).body).toMatchObject({ outcome: 'refused', fields: { host: expect.any(String) } });
    expect((await save({ port: 25 }, version)).body).toMatchObject({ outcome: 'refused', fields: { port: expect.any(String) } });
    const named = await as('owner', 'post', 'email')
      .send({ baseVersion: version, settings: { ...noPassword, fromName: 'SampCode team' } })
      .expect(200);
    expect(named.body).toMatchObject({ outcome: 'applied', status: { fromName: 'SampCode team', hasPassword: true } });
    const logged = JSON.stringify(
      await prisma.auditEvent.findMany({ where: { entityId: 'smtp' }, orderBy: { createdAt: 'desc' }, take: 5 }),
    );
    for (const text of [logged, JSON.stringify(r), JSON.stringify(named.body)]) expect(text).not.toContain(MAIL_PASSWORD);
    // The Super admin pages show the same record.
    const list = (await http.get('/api/platform/integrations').set(superAdmin).expect(200)).body.integrations;
    expect(list.find((i: { key: string }) => i.key === 'smtp').fields).toContainEqual(
      expect.objectContaining({ name: 'fromName', value: 'SampCode team' }),
    );
  });

  it('sends a real test; a wrong password is explained without repeating it', async () => {
    expect(
      (
        await as('owner', 'post', 'email/test')
          .send({ to: mail('tester') })
          .expect(200)
      ).body,
    ).toMatchObject({
      ok: true,
      message: 'Accepted by smtp.example.com',
      status: { lastTest: { ok: true } },
    });
    expect(mailsTo('tester')[0]!.raw).toContain(`Reply-To: ${settings.replyTo}`);
    const wrong = 'wrong-password-999'; // secret-scan:allow (fake test value)
    const r = (await save({ password: wrong }, (await status()).version)).body;
    expect(r.status.lastTest).toBeNull();
    const t = (
      await as('owner', 'post', 'email/test')
        .send({ to: mail('tester') })
        .expect(200)
    ).body;
    expect(t).toMatchObject({ ok: false, message: 'The mail server did not accept the user name or password' });
    expect(JSON.stringify(t)).not.toContain(wrong);
    expect((await save({}, (await status()).version)).body.outcome).toBe('applied');
  });

  it('a new client gets exactly one email, with a link that works; older clients get none', async () => {
    const before = mails.length;
    await app.get(ClientInvitationService).sweep();
    expect(mails).toHaveLength(before); // "Early" and "Payer" stay unmailed
    const r = await newClient('owner', 'Fresh').expect(201);
    expect(r.body.setup.emailed).toBe(true);
    await app.get(ClientInvitationService).sweep();
    expect(mailsTo('fresh')).toHaveLength(1);
    const token = /reset-password\?token=([\w-]+)/.exec(mailsTo('fresh')[0]!.raw)![1];
    await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'my-own-new-password' })
      .expect((x) => expect(x.status).toBeLessThan(300));
    expect((await status()).recent[0]).toMatchObject({ to: mail('fresh'), status: 'sent', detail: null });
  });

  it('a client with a typed password, and one who signs up, get the sign-in address and no password', async () => {
    const typed = 'typed-by-the-admin-1'; // secret-scan:allow (fake test value)
    await newClient('owner', 'Typed', { adminPassword: typed }).expect(201);
    await http
      .post('/api/auth/register')
      .send({ organization: `Self ${run}`, name: 'Self', email: mail('self'), password: typed })
      .expect(201);
    await vi.waitFor(() => {
      for (const who of ['typed', 'self']) {
        expect(mailsTo(who)).toHaveLength(1);
        expect(mailsTo(who)[0]!.raw).toContain('/login');
        expect(mailsTo(who)[0]!.raw).not.toContain(typed);
      }
    });
  });

  it('mail trouble does not stop the client; it is tried again, and the link shown to the administrator still works', async () => {
    refuseMail = true;
    const r = await newClient('owner', 'Trouble').expect(201);
    const id = r.body.organization.id as string;
    expect(r.body.setup.emailed).toBe(false);
    expect(await prisma.clientInvitation.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'QUEUED', attempts: 1 });
    refuseMail = false;
    await prisma.clientInvitation.update({ where: { id }, data: { nextAttemptAt: new Date(0) } });
    const svc = app.get(ClientInvitationService);
    await Promise.all([svc.sweep(), svc.sweep()]);
    expect(mailsTo('trouble')).toHaveLength(1);
    const token = /token=(.+)$/.exec(r.body.setup.url)![1];
    await http
      .post('/api/auth/reset-password')
      .send({ token, password: 'my-own-new-password' })
      .expect((x) => expect(x.status).toBeLessThan(300));
  });

  it('switched off: nothing goes out by itself, but an administrator can still send it', async () => {
    await as('owner', 'put', 'email/automatic')
      .send({ automatic: { 'client.invitation': false } })
      .expect(200);
    const r = await newClient('owner', 'Quiet').expect(201);
    const id = r.body.organization.id as string;
    expect(mailsTo('quiet')).toHaveLength(0);
    expect((await as('owner', 'post', `organizations/${id}/invite`).expect(200)).body).toMatchObject({ sent: true, to: mail('quiet') });
    expect(mailsTo('quiet')).toHaveLength(1);
    await as('viewer', 'post', `organizations/${id}/invite`).expect(403);
    await prisma.user.updateMany({ where: { tenantId: id }, data: { lastSeenAt: new Date() } });
    await as('owner', 'post', `organizations/${id}/invite`).expect(409);
  });
});

describe('every screen has data', () => {
  it('answers each read of the Console', async () => {
    const paths =
      'overview features billing health plans organizations users activity integrations platform/integrations website-seo automation/vocabulary automation/rules automation/runs support/inbox/chats support/inbox/tickets admins security';
    for (const p of paths.split(' ')) await as('owner', 'get', p).expect(200);
    await as('owner', 'post', 'logout').expect(204);
    await as('owner', 'get', 'me').expect(401);
  });
});
