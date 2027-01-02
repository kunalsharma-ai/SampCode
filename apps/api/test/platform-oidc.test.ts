/** Signing in with one Sampledge account (ADR 0107): settings, sign-in, links, suspending, signing out, trials. */
import { vi } from 'vitest';

const keys = vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SSO_ALLOW_INSECURE_ISSUER = 'true';
  process.env.STUDIO_URL = 'http://studio.test';
  process.env.SIGNUP_RATE_PER_MINUTE = '1000';
  process.env.LOGIN_RATE_PER_MINUTE = '1000';
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto');
  return generateKeyPairSync('ed25519');
});

import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PasswordResetService } from '../src/auth/password-reset.service';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { createApp, type ApiApp } from '../src/http/app';
import {
  identityAccountsSchema,
  identityStateResultSchema,
  manifestSchema,
  oidcStatusSchema,
  signRequest,
  type OidcStatus,
} from '../src/master/contract';
import { MockOidc, type MockLogin } from './support/mock-oidc';

const run = `po${Date.now().toString(36)}`;
const mail = (name: string) => `${name}-${run}@oidc.test`;
const PASSWORD = 'correct-horse-battery';
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let idp: MockOidc;
let ip = 0;

const master = (method: 'GET' | 'POST', path: string, scope: string, body?: object) => {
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
const status = async (): Promise<OidcStatus> => (await master('GET', 'oidc', 'oidc.read').expect(200)).body;
const settings = (over = {}) => ({
  enabled: true,
  issuer: idp.issuer,
  clientId: idp.clientId,
  clientSecret: idp.clientSecret as string | undefined,
  buttons: [{ id: 'google', name: 'Google' }],
  newAccounts: 'off',
  ...over,
});
const save = async (over = {}, baseVersion?: string) =>
  (
    await master('POST', 'oidc', 'oidc.write', { baseVersion: baseVersion ?? (await status()).version, settings: settings(over) }).expect(
      200,
    )
  ).body;
const keep = (over = {}) => save({ clientSecret: undefined, ...over });
const check = async () => (await master('POST', 'oidc/test', 'oidc.write', {}).expect(200)).body;

const find = async (sub: string, email: string | null = null) =>
  identityAccountsSchema.parse(
    (await master('POST', 'identity/find', 'identity.read', { issuer: idp.issuer, sub, email }).expect(200)).body,
  );
const state = async (sub: string, active: boolean, at = new Date()) =>
  identityStateResultSchema.parse(
    (await master('POST', 'identity/state', 'identity.write', { issuer: idp.issuer, sub, active, at: at.toISOString() }).expect(200)).body,
  );

/** One browser, with its own cookies. */
function browser() {
  const jar = new Map<string, string>();
  const from = `10.9.${Math.floor(++ip / 250)}.${ip % 250}`;
  const go = async (method: 'get' | 'post', path: string, body?: object) => {
    const r = await http[method](path)
      .set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
      .set('X-Forwarded-For', from)
      .set('x-zapx-csrf', '1')
      .send(body);
    for (const c of (r.headers['set-cookie'] as unknown as string[] | undefined) ?? []) {
      const [k, v] = c.split(';')[0]!.split('=') as [string, string];
      if (v) jar.set(k, v);
      else jar.delete(k);
    }
    return { status: r.status, to: r.headers.location as string, body: r.body };
  };
  const leave = async (next = '/') => (await go('get', `/api/auth/oidc/start?button=google&next=${encodeURIComponent(next)}`)).to;
  const back = (login: MockLogin, url: string, state?: string) => {
    const a = idp.authorize(url, login);
    return `/api/auth/oidc/callback?code=${a.code}&state=${state ?? a.state}`;
  };
  return {
    go,
    leave,
    back,
    signedIn: () => jar.has('zapx_token'),
    signIn: async (claims: Record<string, unknown>, login: Partial<MockLogin> = {}, next?: string) =>
      go('get', back({ ...login, claims: { email_verified: true, ...claims } }, await leave(next))),
  };
}
const why = (to: string) => new URL(to, 'http://x').searchParams.get('sso_error');

async function register(name: string) {
  const r = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${name} ${run}`, name, email: mail(name), password: PASSWORD })
    .expect(201);
  return prisma.user.findUniqueOrThrow({ where: { id: r.body.user.id } });
}
const clear = async () => {
  await prisma.platformOidc.deleteMany({});
  await prisma.oidcFlow.deleteMany({});
  await prisma.oidcSignIn.deleteMany({});
  await prisma.oidcIdentity.deleteMany({});
  await prisma.oidcPerson.deleteMany({});
  await prisma.oidcSession.deleteMany({});
};

beforeAll(async () => {
  const pem = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const line = pem
    .split('\n')
    .filter((l) => l && !l.startsWith('-'))
    .join('');
  process.env.MASTER_CONSOLE_KEYS = `k_test=${line}`;
  idp = await new MockOidc().start();
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  // The oldest organization operates the installation; the ones below are ordinary clients.
  if (!(await prisma.tenant.count())) await prisma.tenant.create({ data: { name: `First ${run}`, platformOperator: true } });
  await clear();
});
afterAll(async () => {
  delete process.env.MASTER_CONSOLE_KEYS;
  if (prisma) await clear();
  await app?.close();
  await idp?.stop();
});

describe('settings', () => {
  it('starts empty, in the shape of the contract, and only with its own scopes', async () => {
    manifestSchema.parse((await master('GET', 'manifest', 'connection').expect(200)).body);
    const s = oidcStatusSchema.parse(await status());
    expect(s).toMatchObject({ live: false, source: 'none', hasSecret: false, redirectUris: ['http://studio.test/api/auth/oidc/callback'] });
    expect(s.newAccountChoices.map((c) => c.value)).toEqual(['off']);
    expect((await http.get('/api/auth/oidc/options').expect(200)).body).toEqual({ buttons: [], registerUrl: null });
    expect(why((await browser().go('get', '/api/auth/oidc/start')).to)).toContain('switched off');
    await master('POST', 'oidc', 'oidc.read', { baseVersion: '0', settings: settings() }).expect(403);
  });

  it('saves, keeps the secret to itself, and asks for it again when the server or client changes', async () => {
    expect((await keep()).fields.clientSecret).toBeTruthy();
    const r = await save();
    expect(r.outcome).toBe('applied');
    oidcStatusSchema.parse(r.status);
    expect(r.status).toMatchObject({ live: true, hasSecret: true, buttons: [{ id: 'google', name: 'Google' }] });
    expect((await http.get('/api/auth/oidc/options')).body.buttons).toEqual([{ id: 'google', name: 'Google' }]);
    for (const over of [{ issuer: 'http://127.0.0.1:1' }, { clientId: 'another' }])
      expect(await keep(over)).toMatchObject({ outcome: 'refused', fields: { clientSecret: expect.stringContaining('again') } });
    for (const newAccounts of ['approval', 'create'])
      expect(await keep({ newAccounts })).toMatchObject({ outcome: 'refused', fields: { newAccounts: expect.any(String) } });
    expect((await save({}, '0')).outcome).toBe('conflict');
    const row = await prisma.platformOidc.findFirstOrThrow();
    const logged = await prisma.auditEvent.findMany({ where: { action: { startsWith: 'platform.oidc' } } });
    expect(logged.length).toBeGreaterThan(0);
    expect(JSON.stringify([r, row, logged])).not.toContain(idp.clientSecret);
  });

  it('two saves at the same moment: one wins', async () => {
    const v = (await status()).version;
    const two = await Promise.all([save({}, v), save({}, v)]);
    expect(two.map((r) => r.outcome).sort()).toEqual(['applied', 'conflict']);
  });

  it('checks the server, the client and the secret, and names what is wrong', async () => {
    expect(await check()).toMatchObject({ ok: true, status: { lastTest: { ok: true } } });
    await save({ clientSecret: 'wrong-secret-77' }); // secret-scan:allow (fake test value)
    expect((await status()).lastTest).toBeNull();
    expect(await check()).toMatchObject({ ok: false, message: expect.stringContaining('did not accept') });
    await save({ issuer: `${idp.issuer}/` });
    expect((await check()).message).toContain('Enter exactly that address');
    await save({ issuer: 'http://127.0.0.1:1' });
    expect((await check()).ok).toBe(false);
    expect((await save()).outcome).toBe('applied');
  });

  it('accepts only public https addresses when that is required', async () => {
    process.env.SSO_ALLOW_INSECURE_ISSUER = 'false';
    resetConfig();
    try {
      for (const issuer of ['http://id.example.com', 'https://127.0.0.1', 'https://169.254.169.254'])
        expect((await save({ issuer })).fields.issuer, issuer).toBeTruthy();
    } finally {
      process.env.SSO_ALLOW_INSECURE_ISSUER = 'true';
      resetConfig();
    }
  });
});

describe('signing in', () => {
  beforeEach(async () => {
    await save();
  });

  it('asks an existing member for the password once, then knows the person by the OIDC account', async () => {
    const user = await register('one');
    const b = browser();
    const url = await b.leave('/projects?x=1');
    expect(new URL(url).searchParams.get('kc_idp_hint')).toBe('google');
    const claims = { sub: `sub-one-${run}`, email: mail('one'), email_verified: true };
    expect((await b.go('get', b.back({ claims }, url))).to).toBe('/login/finish');
    expect(b.signedIn()).toBe(false);
    expect((await b.go('get', '/api/auth/oidc/pending')).body).toEqual({ email: mail('one') });
    expect((await b.go('post', '/api/auth/oidc/link', { password: 'not-the-password' })).status).toBe(401);
    expect((await b.go('post', '/api/auth/oidc/link', { password: PASSWORD })).body).toEqual({ next: '/projects?x=1' });
    expect((await b.go('get', '/api/auth/me')).body.id).toBe(user.id);
    // The ticket is used up, and from now on no password is needed, also with a new email at the provider.
    expect((await b.go('post', '/api/auth/oidc/link', { password: PASSWORD })).status).toBe(400);
    const again = browser();
    expect((await again.signIn({ ...claims, email: mail('renamed') }, {}, '/surveys')).to).toBe('/surveys');
    expect((await again.go('get', '/api/auth/me')).body.id).toBe(user.id);
    expect((await status()).recent[0]).toMatchObject({ result: 'signed-in', button: 'google' });
    // The password still works as before.
    await http
      .post('/api/auth/login')
      .send({ email: mail('one'), password: PASSWORD })
      .expect(200);
  });

  it('keeps out who may not sign in: disabled, suspended, bound to the own provider, or running SampCode', async () => {
    const user = await register('two');
    const claims = { sub: `sub-two-${run}`, email: mail('two') };
    await prisma.oidcIdentity.create({ data: { issuer: idp.issuer, subject: claims.sub, userId: user.id } });
    const refused = async (text: string) => {
      const b = browser();
      expect(why((await b.signIn(claims)).to)).toContain(text);
      expect(b.signedIn()).toBe(false);
    };
    // As if there were no such account, so that nobody learns who runs SampCode.
    const nobody = async () => {
      const b = browser();
      expect((await b.signIn(claims)).to).toBe('/login/no-access');
      expect(b.signedIn()).toBe(false);
    };
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: new Date() } });
    await refused('disabled');
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: null, superAdmin: true } });
    await nobody();
    await prisma.user.update({ where: { id: user.id }, data: { superAdmin: false } });
    await prisma.tenant.update({ where: { id: user.tenantId }, data: { suspendedAt: new Date() } });
    await refused('suspended');
    await prisma.tenant.update({ where: { id: user.tenantId }, data: { suspendedAt: null } });
    await prisma.user.update({ where: { id: user.id }, data: { role: 'PROGRAMMER' } });
    await prisma.tenantSso.create({
      data: {
        tenantId: user.tenantId,
        enabled: true,
        enforced: true,
        issuer: 'x',
        clientId: 'x',
        clientSecretSealed: '',
        domains: [`${run}.x`],
      },
    });
    await refused('single sign-on');
    // Nor can such an account be linked with its password.
    await prisma.tenantSso.deleteMany({ where: { tenantId: user.tenantId } });
    await prisma.oidcIdentity.deleteMany({ where: { userId: user.id } });
    await prisma.user.update({ where: { id: user.id }, data: { superAdmin: true } });
    await nobody();
    expect((await find(claims.sub, mail('two'))).accounts).toEqual([]);
  });

  it('refuses an unconfirmed email and every token that is not right', async () => {
    const claims = { sub: `sub-three-${run}`, email: mail('three') };
    const user = await register('three');
    await prisma.oidcIdentity.create({ data: { issuer: idp.issuer, subject: claims.sub, userId: user.id } });
    const faults: Array<[string, Record<string, unknown>, Partial<MockLogin>]> = [
      ['unconfirmed', { email_verified: false }, {}],
      ['no confirmation', { email_verified: undefined }, {}],
      ['nonce', {}, { nonce: 'other' }],
      ['audience', {}, { audience: 'other' }],
      ['issuer', {}, { issuer: 'https://other.example' }],
      ['expired', {}, { expires: Math.floor(Date.now() / 1000) - 300 }],
      ['signature', {}, { otherKey: true }],
      ['other client', { azp: 'other' }, {}],
    ];
    for (const [name, over, login] of faults) {
      const b = browser();
      expect(why((await b.signIn({ ...claims, ...over }, login)).to), name).toBeTruthy();
      expect(b.signedIn(), name).toBe(false);
    }
    expect((await browser().signIn(claims)).to).toBe('/');
  });

  it('refuses an answer in another browser, with another state, used twice, or after it is switched off', async () => {
    const user = await register('four');
    const claims = { sub: `sub-four-${run}`, email: mail('four'), email_verified: true };
    await prisma.oidcIdentity.create({ data: { issuer: idp.issuer, subject: claims.sub, userId: user.id } });
    const a = browser();
    const answer = a.back({ claims }, await a.leave());
    expect(why((await browser().go('get', answer)).to)).toContain('another browser');
    expect(why((await a.go('get', answer.replace(/state=.*/, 'state=x'))).to)).toContain('another browser');
    const b = browser();
    const once = b.back({ claims }, await b.leave('//evil.example'));
    expect((await b.go('get', once)).to).toBe('/');
    expect(why((await b.go('get', once)).to)).toBeTruthy();
    const late = browser();
    const open = late.back({ claims }, await late.leave());
    await keep({ enabled: false });
    expect(why((await late.go('get', open)).to)).toBeTruthy();
    expect((await http.get('/api/auth/oidc/options')).body.buttons).toEqual([]);
    expect(await status()).toMatchObject({ live: false, hasSecret: true });
  });

  it('leaves the provider an organization connected for its own staff alone', async () => {
    const r = await http.post('/api/auth/sso/start').send({ email: mail('nobody') });
    expect(r.status).toBe(404);
  });
});

/** Signs in once with the password, so that the Sampledge account is linked. */
async function linkedMember(name: string, more: Record<string, unknown> = {}) {
  const user = await register(name);
  const claims = { sub: `sub-${name}-${run}`, email: mail(name), email_verified: true, ...more };
  const b = browser();
  await b.signIn(claims);
  expect((await b.go('post', '/api/auth/oidc/link', { password: PASSWORD })).status).toBe(200);
  return { user, claims, b };
}
const login = (name: string) => http.post('/api/auth/login').send({ email: mail(name), password: PASSWORD });

describe('accounts', () => {
  beforeEach(async () => {
    await save();
  });

  it('creates nothing for someone without an account, and names the website only once it is set', async () => {
    const before = await prisma.user.count();
    expect((await browser().signIn({ sub: `sub-new-${run}`, email: mail('new') })).to).toBe('/login/no-access');
    expect(await prisma.user.count()).toBe(before);
    process.env.SAMPLEDGE_WEBSITE_URL = 'https://www.sampledge.test/';
    resetConfig();
    try {
      expect((await http.get('/api/auth/oidc/options')).body.registerUrl).toBe('https://www.sampledge.test/register?product=sampcode');
    } finally {
      delete process.env.SAMPLEDGE_WEBSITE_URL;
      resetConfig();
    }
  });

  it('starts from the website: with the email filled in, and back to a page of SampCode only', async () => {
    const start = async (query: string) => new URL((await browser().go('get', `/api/auth/oidc/start?${query}`)).to).searchParams;
    expect((await start(`login_hint=${encodeURIComponent(mail('x'))}`)).get('login_hint')).toBe(mail('x'));
    expect((await start('again=1')).get('prompt')).toBe('login');
    const { claims } = await linkedMember('web');
    for (const [to, lands] of [
      ['/projects', '/projects'],
      ['https://evil.example', '/'],
      ['//evil.example', '/'],
    ]) {
      const b = browser();
      const url = (await b.go('get', `/api/auth/oidc/start?return=${encodeURIComponent(to!)}`)).to;
      expect((await b.go('get', b.back({ claims }, url))).to).toBe(lands);
    }
  });

  it('two tabs that link at the same moment give one link', async () => {
    const user = await register('tabs');
    const claims = { sub: `sub-tabs-${run}`, email: mail('tabs') };
    const tabs = [browser(), browser()];
    for (const t of tabs) await t.signIn(claims);
    const done = await Promise.all(tabs.map((t) => t.go('post', '/api/auth/oidc/link', { password: PASSWORD })));
    expect(done.map((d) => d.status)).toEqual([200, 200]);
    expect(await prisma.oidcIdentity.count({ where: { userId: user.id } })).toBe(1);
  });

  it('links an account with another email under My account, after the password, and unlinks it', async () => {
    const user = await register('own');
    const b = browser();
    await b.go('post', '/api/auth/login', { email: mail('own'), password: PASSWORD });
    expect((await b.go('get', '/api/auth/oidc/account')).body).toMatchObject({ offered: true, linked: false, ownPassword: true });
    expect((await b.go('post', '/api/auth/oidc/connect', { password: 'not-the-password' })).status).toBe(400);
    const claims = { sub: `sub-own-${run}`, email: mail('elsewhere'), email_verified: true };
    const url = (await b.go('post', '/api/auth/oidc/connect', { password: PASSWORD })).body.url as string;
    expect((await b.go('get', b.back({ claims }, url))).to).toBe('/account');
    expect((await browser().signIn(claims)).to).toBe('/');
    const other = await register('own2');
    const c = browser();
    await c.go('post', '/api/auth/login', { email: mail('own2'), password: PASSWORD });
    const again = (await c.go('post', '/api/auth/oidc/connect', { password: PASSWORD })).body.url as string;
    expect(why((await c.go('get', c.back({ claims }, again))).to)).toContain('already linked');
    // Signed out, or someone else, while away: nothing is linked.
    const d = browser();
    await d.go('post', '/api/auth/login', { email: mail('own2'), password: PASSWORD });
    const away = (await d.go('post', '/api/auth/oidc/connect', { password: PASSWORD })).body.url as string;
    await d.go('post', '/api/auth/logout');
    expect(why((await d.go('get', d.back({ claims: { ...claims, sub: `sub-away-${run}` } }, away))).to)).toContain('signed out');
    expect(await prisma.oidcIdentity.count({ where: { userId: other.id } })).toBe(0);
    expect((await b.go('post', '/api/auth/oidc/disconnect', {})).status).toBe(400);
    expect((await b.go('post', '/api/auth/oidc/disconnect', { password: PASSWORD })).status).toBe(200);
    expect((await browser().signIn(claims)).to).toBe('/login/no-access');
    const logged = await prisma.auditEvent.findMany({ where: { entityId: user.id, action: { startsWith: 'auth.oidc_' } } });
    expect(logged.map((l) => l.action).sort()).toEqual(['auth.oidc_linked', 'auth.oidc_unlinked']);
  });

  it('takes the Sampledge account instead of a password from an invitation, only for the invited email', async () => {
    const user = await register('invited');
    const link = async () => new URL((await app.get(PasswordResetService).create(user, null)).url).searchParams.get('token')!;
    const claims = { sub: `sub-invited-${run}`, email: mail('invited'), email_verified: true };
    const token = await link();
    const come = async (c: Record<string, unknown>, t = token) => {
      const b = browser();
      const r = await b.go('post', '/api/auth/oidc/invitation', { token: t });
      return r.status === 200 ? { b, to: (await b.go('get', b.back({ claims: c }, r.body.url))).to } : { b, to: null };
    };
    expect(why((await come({ ...claims, sub: 'x', email: mail('stranger') })).to!)).toContain('another email address');
    const { b, to } = await come(claims);
    expect(to).toBe('/');
    expect((await b.go('get', '/api/auth/me')).body.id).toBe(user.id);
    // The link is used up. An older password, perhaps of someone who signed up with this address first, ends.
    expect((await come(claims)).to).toBeNull();
    await login('invited').expect(401);
    expect((await b.go('get', '/api/auth/oidc/account')).body).toMatchObject({ linked: true, ownPassword: false });
    expect((await b.go('post', '/api/auth/oidc/disconnect', { password: PASSWORD })).status).toBe(400);
    // "Forgot password" still gives them one, for when the identity server is down.
    await http
      .post('/api/auth/reset-password')
      .send({ token: await link(), password: PASSWORD })
      .expect(204);
    await login('invited').expect(200);
  });
});

describe('the Master Console', () => {
  beforeEach(async () => {
    await save();
  });

  it('finds linked accounts and the one a confirmed email would link, and changes nothing', async () => {
    const user = await register('found');
    const sub = `sub-found-${run}`;
    const account = { id: user.id, client: { id: user.tenantId, name: `Org found ${run}` }, status: 'active' };
    expect((await find(sub)).accounts).toEqual([]);
    expect((await find(sub, mail('found'))).accounts).toEqual([{ ...account, linked: false }]);
    expect(await prisma.oidcIdentity.count({ where: { userId: user.id } })).toBe(0);
    await prisma.oidcIdentity.create({ data: { issuer: idp.issuer, subject: sub, userId: user.id } });
    expect((await find(sub)).accounts).toEqual([{ ...account, linked: true }]);
    expect((await find('someone-else', mail('found'))).accounts).toEqual([]);
    await master('POST', 'identity/find', 'identity.read', { issuer: 'https://other.example', sub, email: null }).expect(400);
    await master('POST', 'identity/state', 'identity.read', { issuer: idp.issuer, sub, active: false, at: new Date() }).expect(403);
  });

  it('suspends a person everywhere: both ways in and every open session; only that is lifted again', async () => {
    const { user, claims, b } = await linkedMember('out');
    const t = Date.now();
    expect(await state(claims.sub, false, new Date(t))).toEqual({ ok: true, accounts: 1 });
    expect((await b.go('get', '/api/auth/me')).status).toBe(401);
    expect((await login('out').expect(401)).body.message).toContain('suspended');
    expect(why((await browser().signIn(claims)).to)).toContain('suspended');
    expect((await find(claims.sub)).accounts[0]!.status).toBe('suspended');
    // An older message changes nothing.
    await state(claims.sub, true, new Date(t - 1000));
    await login('out').expect(401);
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: new Date() } });
    await state(claims.sub, true, new Date(t + 1000));
    await login('out').expect(401);
    await prisma.user.update({ where: { id: user.id }, data: { disabledAt: null } });
    await login('out').expect(200);
    // The sessions that were ended stay ended.
    expect((await b.go('get', '/api/auth/me')).status).toBe(401);
    expect((await browser().signIn(claims)).to).toBe('/');
  });

  it('remembers a suspended person before anything is linked', async () => {
    await register('early');
    const claims = { sub: `sub-early-${run}`, email: mail('early') };
    expect(await state(claims.sub, false)).toEqual({ ok: true, accounts: 0 });
    const b = browser();
    await b.signIn(claims);
    expect((await b.go('post', '/api/auth/oidc/link', { password: PASSWORD })).status).toBe(400);
    expect(await prisma.oidcIdentity.count({ where: { subject: claims.sub } })).toBe(0);
  });
});

describe('signing out', () => {
  beforeEach(async () => {
    await save();
  });
  const tell = (token: string) => http.post('/api/auth/oidc/backchannel-logout').type('form').send({ logout_token: token });

  it('goes on to the identity server for someone who came from there, and for nobody else', async () => {
    const { b, claims } = await linkedMember('leave', { sid: 's-leave' });
    const r = await b.go('post', '/api/auth/logout');
    const url = new URL(r.body.url);
    expect(url.origin + url.pathname).toBe(`${idp.issuer}/logout`);
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe('http://studio.test/login');
    expect(url.searchParams.get('id_token_hint')!.split('.')).toHaveLength(3);
    const c = browser();
    await c.signIn(claims);
    expect((await c.go('post', '/api/auth/logout-all')).body.url).toContain('/logout');
    const d = browser();
    await d.go('post', '/api/auth/login', { email: mail('leave'), password: PASSWORD });
    expect(await d.go('post', '/api/auth/logout')).toMatchObject({ status: 204, body: {} });
  });

  it('ends one session, or all that came from there, and leaves a password session alone', async () => {
    const { claims, b } = await linkedMember('back', { sid: 's1' });
    const second = browser();
    await second.signIn({ ...claims, sid: 's2' });
    const password = browser();
    await password.go('post', '/api/auth/login', { email: mail('back'), password: PASSWORD });
    const open = async () => Promise.all([b, second, password].map(async (x) => (await x.go('get', '/api/auth/me')).status));
    await tell(await idp.logoutToken({ sub: claims.sub, sid: 's1' })).expect(200);
    expect(await open()).toEqual([401, 200, 200]);
    await tell(await idp.logoutToken({ sub: claims.sub })).expect(200);
    expect(await open()).toEqual([401, 401, 200]);
  });

  it('ignores a message that is old, used, unsigned, for someone else, or not a sign-out message', async () => {
    const { claims, b } = await linkedMember('safe', { sid: 's-safe' });
    const who = { sub: claims.sub, sid: 's-safe' };
    const now = Math.floor(Date.now() / 1000);
    const bad = [
      await idp.logoutToken({ ...who, iat: now - 180 }),
      await idp.logoutToken({ ...who, nonce: 'n' }),
      await idp.logoutToken({ ...who, events: {} }),
      await idp.logoutToken({ ...who, aud: 'other' }),
      await idp.logoutToken({ ...who, iss: 'https://other.example' }),
      await idp.logoutToken({ sub: undefined, sid: undefined }),
      await idp.logoutToken(who, true),
      'nonsense',
    ];
    for (const [i, t] of bad.entries()) expect((await tell(t)).status, String(i)).toBe(400);
    expect((await b.go('get', '/api/auth/me')).status).toBe(200);
    const once = await idp.logoutToken({ sub: 'nobody', jti: `j-${run}` });
    await tell(once).expect(200);
    await tell(once).expect(400);
  });
});
