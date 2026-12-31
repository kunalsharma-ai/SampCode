/**
 * ADR 0076 (Kunal 2026-12-30): changing a member's role is a second step: the administrator confirms it with their own
 * current password. Enforced by the API, so no client can skip it, and never possible with an API key.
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
import { assertCurrentPassword } from '../src/auth/confirm-password';

const run = `rpw${Date.now().toString(36)}`;
const PASSWORD = 'correct-horse-battery';
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;

async function member(role: string) {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}-${run}@test.zapx`;
  return (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: `${role} member`, email, password: 'member-password-1', role })
      .expect(201)
  ).body as { id: string; role: string };
}
const roleOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).role;

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Role pw ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: PASSWORD })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('role change confirmed with the admin password (ADR 0076)', () => {
  it('refuses a role change without the password or with a wrong one, and keeps the role', async () => {
    const m = await member('PROGRAMMER');
    const none = await http.patch(`/api/users/${m.id}`).set(admin).send({ role: 'ADMIN' }).expect(400);
    expect(none.body.code).toBe('PASSWORD_CONFIRM_REQUIRED');
    const wrong = await http
      .patch(`/api/users/${m.id}`)
      .set(admin)
      .send({ role: 'ADMIN', currentPassword: 'wrong-password-9' })
      .expect(400);
    expect(wrong.body).toMatchObject({ code: 'PASSWORD_CONFIRM_WRONG', message: 'Your current password is incorrect' });
    // Nothing else in the same request is saved either.
    await http
      .patch(`/api/users/${m.id}`)
      .set(admin)
      .send({ role: 'VIEWER', projectScope: 'ASSIGNED', currentPassword: 'wrong-password-9' })
      .expect(400);
    const after = await prisma.user.findUniqueOrThrow({ where: { id: m.id } });
    expect(after).toMatchObject({ role: 'PROGRAMMER', projectScope: 'ALL' });
  });

  it('changes the role with the right password and audits it without the password', async () => {
    const m = await member('VIEWER');
    const res = await http.patch(`/api/users/${m.id}`).set(admin).send({ role: 'PROGRAMMER', currentPassword: PASSWORD }).expect(200);
    expect(res.body.role).toBe('PROGRAMMER');
    expect(res.body).not.toHaveProperty('currentPassword');
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: { action: 'user.update', entityId: m.id },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit.data).toMatchObject({ before: { role: 'VIEWER' }, after: { role: 'PROGRAMMER' } });
    expect(JSON.stringify(audit.data)).not.toContain(PASSWORD);
    expect(JSON.stringify(audit.data)).not.toContain('currentPassword');
  });

  it('needs no password for other changes or for sending the same role', async () => {
    const m = await member('PROGRAMMER');
    await http.patch(`/api/users/${m.id}`).set(admin).send({ projectScope: 'ASSIGNED' }).expect(200);
    await http.patch(`/api/users/${m.id}`).set(admin).send({ role: 'PROGRAMMER' }).expect(200);
    await http.patch(`/api/users/${m.id}`).set(admin).send({ disabled: true }).expect(200);
    await http.patch(`/api/users/${m.id}`).set(admin).send({ disabled: false }).expect(200);
    expect(await roleOf(m.id)).toBe('PROGRAMMER');
  });

  it('never lets an API key confirm, even with the password', async () => {
    // API keys are at most programmers, so they never reach Users & permissions; the check refuses them anyway.
    const me = (await http.get('/api/auth/me').set(admin).expect(200)).body;
    const actor = { id: me.id, tenantId: me.tenant.id, role: 'ADMIN' as const, email: me.email, projectScope: 'ALL' as const };
    await expect(assertCurrentPassword(prisma, { ...actor, apiKeyId: 'k1' }, PASSWORD, 'Changing a role')).rejects.toMatchObject({
      response: { code: 'PASSWORD_CONFIRM_SESSION_ONLY' },
    });
    await expect(assertCurrentPassword(prisma, actor, PASSWORD, 'Changing a role')).resolves.toBeUndefined();
  });
});
