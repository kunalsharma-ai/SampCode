/**
 * ADR 0089 (Kunal 2026-12-31): sales people are members marked on Users & permissions (admins and programmers only),
 * picked on client companies next to a typed Project manager; both feed the Reports filters.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.LOGIN_RATE_PER_MINUTE = '100';
});

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';

const run = `sp${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let admin: Record<string, string>;

async function member(role: string, extra: Record<string, unknown> = {}) {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}-${run}@test.zapx`;
  return (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: `${role} ${email.slice(0, 12)}`, email, password: 'member-password-1', role, ...extra })
      .expect(201)
  ).body as { id: string; name: string; email: string; role: string; salesPerson: boolean };
}

const client = (extra: Record<string, unknown> = {}) => ({
  kind: 'CLIENT',
  name: `Client ${Math.random().toString(36).slice(2, 8)}`,
  contactName: 'Riya Sen',
  ...extra,
});

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Sales ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('sales person on Users & permissions', () => {
  it('marks admins and programmers only, and a role change to viewer or interviewer clears it', async () => {
    const seller = await member('PROGRAMMER', { salesPerson: true, access: { dashboard: ['view'], reports: ['view'] } });
    expect(seller.salesPerson).toBe(true);
    // Viewers and interviewers are never sales people, even when asked.
    expect((await member('INTERVIEWER', { salesPerson: true })).salesPerson).toBe(false);
    const viewer = await member('VIEWER');
    await http.patch(`/api/users/${viewer.id}`).set(admin).send({ salesPerson: true }).expect(400);

    const other = await member('PROGRAMMER');
    expect(other.salesPerson).toBe(false);
    // ADR 0090: sales person is shown as a role, so marking or unmarking needs the admin's password like a role change.
    await http.patch(`/api/users/${other.id}`).set(admin).send({ salesPerson: true }).expect(400);
    await http.patch(`/api/users/${other.id}`).set(admin).send({ salesPerson: true, currentPassword: 'wrong-password-1' }).expect(400);
    // Sending the flag it already has is no change and needs no password.
    await http.patch(`/api/users/${seller.id}`).set(admin).send({ salesPerson: true, projectScope: 'ALL' }).expect(200);
    const marked = (
      await http
        .patch(`/api/users/${other.id}`)
        .set(admin)
        .send({ role: 'PROGRAMMER', salesPerson: true, access: { automation: [] }, currentPassword: 'correct-horse-battery' })
        .expect(200)
    ).body;
    expect(marked.access).toMatchObject({ automation: [] });
    expect(marked.salesPerson).toBe(true);
    const audit = (await http.get('/api/audit').query({ action: 'user.sales_person_update' }).set(admin).expect(200)).body;
    expect(JSON.stringify(audit)).toContain(other.id);

    await http.patch(`/api/users/${other.id}`).set(admin).send({ role: 'VIEWER', currentPassword: 'correct-horse-battery' }).expect(200);
    const list = (await http.get('/api/users').set(admin).expect(200)).body as Array<{ id: string; salesPerson: boolean }>;
    expect(list.find((m) => m.id === other.id)!.salesPerson).toBe(false);
    expect(list.find((m) => m.id === seller.id)!.salesPerson).toBe(true);
  });
});

describe('project manager and sales person on client companies', () => {
  it('lists sales people for the client form and saves both on a client', async () => {
    const seller = await member('PROGRAMMER', { salesPerson: true });
    const plain = await member('PROGRAMMER');
    const people = (await http.get('/api/companies/people').set(admin).expect(200)).body;
    expect(people.salesPeople.map((p: { id: string }) => p.id)).toContain(seller.id);
    expect(people.salesPeople.map((p: { id: string }) => p.id)).not.toContain(plain.id);
    expect(people.members).toContain(plain.name);

    const c = (
      await http
        .post('/api/companies')
        .set(admin)
        .send(client({ projectManager: '  Priya Nair ', salesPersonId: seller.id }))
        .expect(201)
    ).body;
    expect(c).toMatchObject({ projectManager: 'Priya Nair', salesPersonId: seller.id });

    // Only members marked as sales person can be picked.
    await http
      .post('/api/companies')
      .set(admin)
      .send(client({ salesPersonId: plain.id }))
      .expect(400);

    // Unmarking the sales person later keeps them on the client until it is changed.
    await http
      .patch(`/api/users/${seller.id}`)
      .set(admin)
      .send({ salesPerson: false, currentPassword: 'correct-horse-battery' })
      .expect(200);
    const kept = (
      await http
        .put(`/api/companies/${c.id}`)
        .set(admin)
        .send(client({ name: c.name, salesPersonId: seller.id }))
        .expect(200)
    ).body;
    expect(kept.salesPersonId).toBe(seller.id);
    const opts = (await http.get('/api/business-reports/options').set(admin).expect(200)).body;
    expect(opts.filters.salesPeople.map((p: { value: string }) => p.value)).toContain(seller.id);

    // A vendor keeps neither.
    const vendor = (
      await http
        .post('/api/companies')
        .set(admin)
        .send({ kind: 'VENDOR', name: `Vendor ${run}`, code: 'V1', projectManager: 'X Y', salesPersonId: seller.id })
        .expect(201)
    ).body;
    expect(vendor).toMatchObject({ projectManager: null, salesPersonId: null });
  });
});
