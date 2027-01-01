/**
 * Kunal (2027-01-01): "+ Add Supply360 to this survey" failed with "That vendor ID belonged to a deleted vendor
 * and cannot be reused". Supply360 had been on the survey before and was removed; removing only soft-deletes
 * the vendor record, so its vendor ID stayed taken. The same vendor now gets its old record back.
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

const run = `vra${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

const newCompany = async (name: string, code: string) =>
  (
    await http
      .post('/api/companies')
      .set(auth)
      .send({
        kind: 'VENDOR',
        name,
        code,
        contactName: 'Supply team',
        email: 'team@supply.test',
        country: 'India',
        phone: '9876543210',
        staticUrls: {
          complete: 'https://supply.test/c?uid=[UID]',
          terminate: 'https://supply.test/t?uid=[UID]',
          quota_full: 'https://supply.test/q?uid=[UID]',
          security_reject: 'https://supply.test/s?uid=[UID]',
        },
      })
      .expect(201)
  ).body as { id: string; name: string; code: string };

const newProject = async (name: string) => (await http.post('/api/projects').set(auth).send({ name }).expect(201)).body as { id: string };

const addVendor = (projectId: string, c: { id: string; name: string; code: string }, extra: Record<string, unknown> = {}) =>
  http
    .post(`/api/projects/${projectId}/vendors`)
    .set(auth)
    .send({ name: c.name, code: c.code, companyId: c.id, ...extra });

const vendorIds = async (projectId: string) =>
  ((await http.get(`/api/projects/${projectId}/vendors`).set(auth).expect(200)).body as Array<{ id: string }>).map((v) => v.id);

describe('Adding a vendor that was removed from the survey', () => {
  it('brings the same vendor record back with the new offer', async () => {
    const company = await newCompany(`Supply360 ${run}`, 'S360');
    const p = await newProject(`Readd ${run}`);
    const first = (await addVendor(p.id, company).expect(201)).body;
    await http.delete(`/api/vendors/${first.id}`).set(auth).expect(204);
    expect(await vendorIds(p.id)).toEqual([]);

    const again = (await addVendor(p.id, company, { offerNotes: 'second round' }).expect(201)).body;
    expect(again.id).toBe(first.id);
    expect(again.code).toBe('S360');
    expect(again.offerNotes).toBe('second round');
    expect(await vendorIds(p.id)).toEqual([first.id]);

    // While it is on the survey, adding it twice is still refused.
    await addVendor(p.id, company).expect(409);
  });

  it('also works when the vendor was registered again on the Companies page since', async () => {
    const old = await newCompany(`Old S360 ${run}`, 'S361');
    const p = await newProject(`Readd2 ${run}`);
    const first = (await addVendor(p.id, old).expect(201)).body;
    await http.delete(`/api/vendors/${first.id}`).set(auth).expect(204);
    await http.delete(`/api/companies/${old.id}`).set(auth).expect(204);

    const fresh = await newCompany(`New S360 ${run}`, 'S361');
    const again = (await addVendor(p.id, fresh).expect(201)).body;
    expect(again.id).toBe(first.id);
    expect(again.companyId).toBe(fresh.id);
  });

  it('a different live vendor still cannot take a removed vendor ID', async () => {
    const a = await newCompany(`Panel A ${run}`, 'PA');
    const p = await newProject(`Readd3 ${run}`);
    const first = (await addVendor(p.id, a).expect(201)).body;
    await http.delete(`/api/vendors/${first.id}`).set(auth).expect(204);

    const b = await newCompany(`Panel B ${run}`, 'PB');
    const res = await addVendor(p.id, { ...b, code: 'PA' }).expect(409);
    expect(JSON.stringify(res.body)).toContain('different vendor ID');
  });
});
