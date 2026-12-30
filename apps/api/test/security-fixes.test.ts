/**
 * Security fixes from the maintainer handbook review: the vendor shared secret only for roles that
 * can edit vendors, changing one's own password, administrator reset links and "forgot password".
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.LOGIN_RATE_PER_MINUTE = '100';
  // Replaced with the local stand-in's address in beforeAll (config is read lazily).
  process.env.SENDGRID_API_BASE = 'http://127.0.0.1:9';
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { tokenHash } from '../src/auth/password-reset.service';
import { clearIntegrations, saveIntegration } from './support/integrations';
import { RETIRED_ENV } from '../src/platform/installation-secrets';
import { readOnlyKey } from './support/read-only-key';

const run = `sec${Date.now().toString(36)}`;
const password = 'correct-horse-battery';
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let mailServer: Server;
const mails: Array<{ to: string; text: string }> = [];

let members = 0;
async function member(role: 'PROGRAMMER' | 'VIEWER' | 'ADMIN') {
  const email = `${role.toLowerCase()}${++members}-${run}@test.zapx`;
  const created = (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: `${role} ${members}`, email, password, role })
      .expect(201)
  ).body;
  const login = await http.post('/api/auth/login').send({ email, password }).expect(200);
  return { id: created.id as string, email, headers: { Authorization: `Bearer ${login.body.token}` } };
}

const linkToken = (text: string) => /reset-password\?token=([A-Za-z0-9_-]+)/.exec(text)?.[1];

beforeAll(async () => {
  mailServer = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const m = JSON.parse(body) as { personalizations: Array<{ to: Array<{ email: string }> }>; content: Array<{ value: string }> };
      mails.push({ to: m.personalizations[0].to[0].email, text: m.content[0].value });
      res.writeHead(202).end();
    });
  });
  await new Promise<void>((r) => mailServer.listen(0, '127.0.0.1', r));
  process.env.SENDGRID_API_BASE = `http://127.0.0.1:${(mailServer.address() as AddressInfo).port}`;
  resetConfig();
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  // Email is set up in Settings > Integrations (ADR 0043).
  await saveIntegration(prisma, 'sendgrid', { apiKey: 'test-key', fromEmail: 'noreply@test.zapx' });
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  if (prisma) await clearIntegrations(prisma, 'sendgrid');
  await app?.close();
  await new Promise<void>((r) => (mailServer ? mailServer.close(() => r()) : r()));
});

describe('vendor shared secret', () => {
  it('is returned to admins only, not to programmers or viewers', async () => {
    const projectId = (await http.post('/api/projects').set(admin).send({ name: 'Secrets' }).expect(201)).body.id as string;
    const created = (await http.post(`/api/projects/${projectId}/vendors`).set(admin).send({ name: 'Panel', code: 'SX' }).expect(201)).body;
    expect(created.secret).toMatch(/^[0-9a-f]{64}$/);

    const programmer = await member('PROGRAMMER');
    // ADR 0080: viewer members only see the survey status dashboard; a read-only key is the read-only actor.
    const viewer = { headers: await readOnlyKey(http, admin) };

    const asProgrammer = (await http.get(`/api/vendors/${created.id}`).set(programmer.headers).expect(200)).body;
    expect(asProgrammer.code).toBe('SX');
    expect(asProgrammer).not.toHaveProperty('secret');
    // A programmer may still rotate the secret, but the answer does not reveal the new one.
    const rotated = (await http.post(`/api/vendors/${created.id}/rotate-secret`).set(programmer.headers).expect(201)).body;
    expect(rotated).not.toHaveProperty('secret');
    const asAdmin = (await http.get(`/api/vendors/${created.id}`).set(admin).expect(200)).body;
    expect(asAdmin.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(asAdmin.secret).not.toBe(created.secret);
    const one = (await http.get(`/api/vendors/${created.id}`).set(viewer.headers).expect(200)).body;
    const list = (await http.get(`/api/projects/${projectId}/vendors`).set(viewer.headers).expect(200)).body;
    for (const v of [one, list[0]]) {
      expect(v.code).toBe('SX');
      expect(v).not.toHaveProperty('secret');
      expect(v).not.toHaveProperty('partnerSecretEnc');
      expect(JSON.stringify(v)).not.toContain(asAdmin.secret);
    }
    // Rotating stays an editor's action.
    await http.post(`/api/vendors/${created.id}/rotate-secret`).set(viewer.headers).expect(403);
  });
});

describe('vendor shared secret for the super admin', () => {
  it('is returned to a super admin whatever their role, but not through their API key', async () => {
    const projectId = (await http.post('/api/projects').set(admin).send({ name: 'Super secrets' }).expect(201)).body.id as string;
    const vendor = (await http.post(`/api/projects/${projectId}/vendors`).set(admin).send({ name: 'Panel', code: 'SY' }).expect(201)).body;
    // Any non-admin role (ADR 0080: viewers only see survey status, so a programmer here).
    const viewer = await member('PROGRAMMER');
    await http
      .get(`/api/vendors/${vendor.id}`)
      .set(viewer.headers)
      .expect(200)
      .expect((r) => expect(r.body).not.toHaveProperty('secret'));

    await prisma.user.update({ where: { id: viewer.id }, data: { superAdmin: true } });
    const one = (await http.get(`/api/vendors/${vendor.id}`).set(viewer.headers).expect(200)).body;
    const list = (await http.get(`/api/projects/${projectId}/vendors`).set(viewer.headers).expect(200)).body;
    expect(one.secret).toBe(vendor.secret);
    expect(list.find((v: { id: string }) => v.id === vendor.id).secret).toBe(vendor.secret);

    // An API key acts as its creator but never as super admin.
    const programmer = await member('PROGRAMMER');
    await prisma.user.update({ where: { id: programmer.id }, data: { superAdmin: true } });
    const key = (await http.post('/api/api-keys').set(programmer.headers).send({ name: 'script', role: 'PROGRAMMER' }).expect(201)).body;
    const viaKey = (
      await http
        .get(`/api/vendors/${vendor.id}`)
        .set({ Authorization: `Bearer ${key.key}` })
        .expect(200)
    ).body;
    expect(viaKey).not.toHaveProperty('secret');
  });
});

describe('change my password', () => {
  it('needs the current password, signs out other sessions and keeps this one', async () => {
    const m = await member('PROGRAMMER');
    const other = await http.post('/api/auth/login').send({ email: m.email, password }).expect(200);
    const otherHeaders = { Authorization: `Bearer ${other.body.token}` };

    await http
      .post('/api/auth/change-password')
      .set(m.headers)
      .send({ currentPassword: 'wrong-password-1', newPassword: 'new-password-xyz' })
      .expect(400);
    await http.post('/api/auth/change-password').set(m.headers).send({ currentPassword: password, newPassword: 'password123' }).expect(400);
    await http.post('/api/auth/change-password').set(m.headers).send({ currentPassword: password, newPassword: password }).expect(400);

    const res = await http
      .post('/api/auth/change-password')
      .set(m.headers)
      .send({ currentPassword: password, newPassword: 'new-password-xyz' })
      .expect(200);
    const cookie = res.headers['set-cookie'] as unknown as string[];
    expect(cookie.some((c) => c.startsWith('zapx_token='))).toBe(true);

    // The session that made the change was issued before it, so it is signed out with the others;
    // the new cookie keeps the member signed in.
    await http.get('/api/auth/me').set(otherHeaders).expect(401);
    await http.get('/api/auth/me').set('Cookie', cookie).expect(200);

    await http.post('/api/auth/login').send({ email: m.email, password }).expect(401);
    await http.post('/api/auth/login').send({ email: m.email, password: 'new-password-xyz' }).expect(200);
    expect(await prisma.auditEvent.count({ where: { action: 'auth.password_change', entityId: m.id } })).toBe(1);
  });
});

describe('administrator reset link', () => {
  it('is admin-only, works once, emails the member and clears a lockout', async () => {
    const m = await member('VIEWER');
    const viewer = await member('VIEWER');
    await http.post(`/api/users/${m.id}/password-reset`).set(viewer.headers).expect(403);

    await prisma.user.update({ where: { id: m.id }, data: { lockedUntil: new Date(Date.now() + 600_000) } });
    const before = mails.length;
    const first = (await http.post(`/api/users/${m.id}/password-reset`).set(admin).expect(201)).body;
    const second = (await http.post(`/api/users/${m.id}/password-reset`).set(admin).expect(201)).body;
    expect(second.emailed).toBe(true);
    expect(mails.length).toBe(before + 2);
    expect(mails.at(-1)!.to).toBe(m.email);
    expect(linkToken(mails.at(-1)!.text)).toBe(linkToken(second.url));

    // Only the hash is stored.
    const token = linkToken(second.url)!;
    const row = await prisma.passwordReset.findUniqueOrThrow({ where: { tokenHash: tokenHash(token) } });
    expect(JSON.stringify(row)).not.toContain(token);

    // A newer link voids the older one.
    await http
      .post('/api/auth/reset-password')
      .send({ token: linkToken(first.url), password: 'reset-password-1' })
      .expect(400);
    await http.post('/api/auth/reset-password').send({ token, password: 'password123' }).expect(400);
    await http.post('/api/auth/reset-password').send({ token, password: 'reset-password-1' }).expect(204);
    await http.post('/api/auth/reset-password').send({ token, password: 'reset-password-2' }).expect(400);

    await http.get('/api/auth/me').set(m.headers).expect(401); // old sessions signed out
    await http.post('/api/auth/login').send({ email: m.email, password: 'reset-password-1' }).expect(200); // lock cleared
  });

  it('refuses expired links and disabled members', async () => {
    const m = await member('PROGRAMMER');
    const { url } = (await http.post(`/api/users/${m.id}/password-reset`).set(admin).expect(201)).body;
    await prisma.passwordReset.updateMany({ where: { userId: m.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await http
      .post('/api/auth/reset-password')
      .send({ token: linkToken(url), password: 'reset-password-3' })
      .expect(400);

    await http.patch(`/api/users/${m.id}`).set(admin).send({ disabled: true }).expect(200);
    await http.post(`/api/users/${m.id}/password-reset`).set(admin).expect(400);
  });
});

describe('forgot password', () => {
  it('answers the same for unknown and known emails and emails a link only to members', async () => {
    const m = await member('PROGRAMMER');
    const before = mails.length;
    await http
      .post('/api/auth/forgot-password')
      .send({ email: `nobody-${run}@test.zapx` })
      .expect(204);
    expect(mails.length).toBe(before);

    await http.post('/api/auth/forgot-password').send({ email: m.email }).expect(204);
    expect(mails.length).toBe(before + 1);
    // Asking again right away does not send another email.
    await http.post('/api/auth/forgot-password').send({ email: m.email }).expect(204);
    expect(mails.length).toBe(before + 1);

    const token = linkToken(mails.at(-1)!.text)!;
    await http.post('/api/auth/reset-password').send({ token, password: 'forgot-password-1' }).expect(204);
    await http.post('/api/auth/login').send({ email: m.email, password: 'forgot-password-1' }).expect(200);
    expect((await http.get('/api/auth/password-options').expect(200)).body).toEqual({ forgotPasswordEmail: true });
  });
});

// The Docker Compose deployment (ADR 0042, ADR 0045): the samp-code gateway, no published port,
// a network per service, settings in environment/<service>.env and images from the Sampledge registry.
describe('compose files', () => {
  const root = join(__dirname, '../../..');
  const read = (path: string) => readFileSync(join(root, path), 'utf8');
  const compose = read('docker-compose.yml');
  const prod = read('docker-compose.prod.yml');
  const servicesBlock = /\nservices:\n([\s\S]*?)\n(?=[a-z])/.exec(compose)![1];
  const names = [...servicesBlock.matchAll(/^ {2}([a-z-]+):$/gm)].map((m) => m[1]);
  /** The block of one service: from its name to the next service or the next top-level key. */
  const service = (name: string) =>
    new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z-]+:\\n|\\n[a-z])`).exec(`\n${servicesBlock}\nend`)![1];
  const networksBlock = /\nnetworks:\n([\s\S]*?)\n(?=[a-z])/.exec(compose)![1];
  const networks = [...networksBlock.matchAll(/^ {2}([a-z-]+):/gm)].map((m) => m[1]);
  const listOf = (block: string, key: string) =>
    (new RegExp(`^ {4}${key}: \\[([^\\]]*)\\]$`, 'm').exec(block)?.[1] ?? '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  const envFiles = ['samp-code', 'mongo', 'migrate', 'api', 'worker', 'backup'];
  const example = (name: string) => read(`environment/${name}.env.example`);

  it('has the samp-code gateway and the services SampCode needs', () => {
    expect(compose).toMatch(/^name: samp-code$/m);
    expect(names).toEqual(['samp-code', 'app-key', 'mongo', 'migrate', 'api', 'worker', 'studio', 'runtime', 'capi', 'backup']);
  });

  it('keeps docker-compose.prod.yml the same as docker-compose.yml without the build lines', () => {
    expect(compose.match(/^ {4}build: /gm)).toHaveLength(names.length);
    expect(prod).toBe(compose.replace(/^ {4}build: .*\n/gm, ''));
    expect(prod).not.toMatch(/^\s+build:/m);
  });

  it('runs every service from its own image in the Sampledge registry', () => {
    for (const name of names) expect(service(name)).toContain(`\n    image: registry.sampledge.com/samp-code/${name}:1.0.0\n`);
  });

  it('publishes no port, not even from the gateway', () => {
    expect(compose).not.toMatch(/^\s+(ports|expose):/m);
    expect(compose).not.toMatch(/network_mode: host/);
  });

  it('reaches the gateway only through the external publicweb network, which it does not manage', () => {
    expect(networksBlock).toMatch(/\n {2}publicweb:\n {4}external: true\n {2}[a-z#]/);
    for (const name of names) expect(listOf(service(name), 'networks').includes('publicweb')).toBe(name === 'samp-code');
  });

  it('names every other network after a service, and joins a service to the networks of those it calls', () => {
    for (const n of networks.filter((n) => n !== 'publicweb')) expect(names).toContain(n);
    const on = (name: string) => listOf(service(name), 'networks');
    expect(on('samp-code')).toEqual(expect.arrayContaining(['api', 'studio', 'runtime', 'capi']));
    for (const s of ['api', 'worker', 'migrate', 'backup']) expect(on(s)).toContain('mongo');
    for (const s of ['studio', 'runtime', 'capi']) expect(on(s)).toEqual([s, 'api']);
    expect(on('mongo')).toEqual(['mongo']);
    for (const n of ['mongo', 'studio', 'runtime', 'capi']) expect(networksBlock).toContain(`\n  ${n}: { internal: true }`);
    expect(service('app-key')).toContain('network_mode: none');
  });

  it('reads settings only from environment/<service>.env', () => {
    expect(compose).not.toMatch(/^\s+environment:/m);
    expect(compose).not.toContain('${');
    for (const name of names) {
      const files = listOf(service(name), 'env_file');
      expect(files).toEqual(envFiles.includes(name) ? [`environment/${name}.env`] : []);
    }
  });

  it('refuses to start without the database passwords, and ships none', () => {
    expect(example('mongo')).toMatch(/^MONGO_INITDB_ROOT_PASSWORD=$/m);
    expect(example('mongo')).toMatch(/^MONGO_APP_PASSWORD=$/m);
    for (const name of ['api', 'worker', 'migrate', 'backup']) {
      expect(example(name)).toMatch(/^DB_PASSWORD=$/m);
      // The apps use the limited app user, never root.
      expect(example(name)).toMatch(/^DB_USER=sampcode$/m);
    }
    expect(example('mongo')).toMatch(/^MONGO_APP_USER=sampcode$/m);
    expect(service('mongo')).toContain('--keyFile');
  });

  it('keeps no API key or app secret in environment/*.env (ADR 0043)', () => {
    // The master key is made by the app-key service; JWT and signing secrets by the API, in the database.
    for (const name of envFiles)
      for (const k of ['JWT_SECRET', 'SECRETS_KEY', 'SIGNING_KEYS_SECRET', ...RETIRED_ENV])
        expect(example(name)).not.toMatch(new RegExp(`^#? ?${k}=`, 'm'));
    expect(read('infra/app-key/make-key.sh')).toContain('/dev/urandom');
    for (const s of ['api', 'worker']) {
      expect(service(s)).toContain('appkey:/run/sampcode-key:ro');
      expect(example(s)).toMatch(/^SECRETS_KEY_FILE=\/run\/sampcode-key\/secrets_key$/m);
    }
  });

  it('fixes the settings production needs', () => {
    for (const s of ['api', 'worker']) {
      expect(example(s)).toMatch(/^NODE_ENV=production$/m);
      expect(example(s)).toMatch(/^COOKIE_SECURE=true$/m);
    }
    expect(example('api')).toMatch(/^ALLOW_SIGNUP=false$/m);
    // The HTTPS proxy on publicweb and the gateway.
    expect(example('api')).toMatch(/^TRUST_PROXY_HOPS=2$/m);
  });
});
