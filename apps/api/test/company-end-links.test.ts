/**
 * Kunal (2026-12-26): a published survey no longer shows its own "Survey redirect defaults"; end links come
 * from the vendor details entered on the Companies page. Redirects therefore use the vendor's own links,
 * then its company's links, then the survey (project) defaults, then the organization defaults.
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

const run = `cel${Date.now().toString(36)}`;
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

describe('End links from the Companies page vendor details', () => {
  it('uses the vendor company links when the survey has no redirect defaults of its own', async () => {
    const company = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({
          kind: 'VENDOR',
          name: `Panel ${run}`,
          code: 'PN',
          uidParam: 'pid',
          // Complete registration: only complete vendors can be added to surveys (2026-12-30).
          contactName: 'Asha Rao',
          email: 'asha@panel.test',
          country: 'India',
          phone: '9876543210',
          staticUrls: {
            complete: 'https://panel.test/end?s=[STATUS]&pid=[UID]',
            terminate: 'https://panel.test/end?s=[STATUS]&pid=[UID]',
            quota_full: 'https://panel.test/end?s=[STATUS]&pid=[UID]',
            security_reject: 'https://panel.test/end?s=[STATUS]&pid=[UID]',
          },
          statusWords: { quota_full: 'oq' },
        })
        .expect(201)
    ).body;
    const p = (
      await http
        .post('/api/projects')
        .set(auth)
        .send({ name: `P ${run}` })
        .expect(201)
    ).body;
    // No survey redirect defaults at all.
    expect((await http.get(`/api/projects/${p.id}/redirect-defaults`).set(auth).expect(200)).body.urls).toEqual({});

    // Added from the list, but its own copy of the links is empty (e.g. cleared, or added before links were entered).
    const v = (
      await http.post(`/api/projects/${p.id}/vendors`).set(auth).send({ name: company.name, code: 'PN', companyId: company.id }).expect(201)
    ).body;
    const preview = async (status: string) =>
      (await http.post(`/api/vendors/${v.id}/redirect-preview`).set(auth).send({ status, uid: 'R1' }).expect(201)).body;

    expect(await preview('complete')).toMatchObject({ url: 'https://panel.test/end?s=complete&pid=R1', level: 'company' });
    expect(await preview('quota_full')).toMatchObject({ url: 'https://panel.test/end?s=oq&pid=R1', level: 'company', statusWord: 'oq' });

    // The vendor's own link for this survey still wins over the company's.
    await http
      .put(`/api/vendors/${v.id}`)
      .set(auth)
      .send({ name: company.name, code: 'PN', staticUrls: { complete: 'https://own.test/c?u=[UID]' } })
      .expect(200);
    expect(await preview('complete')).toMatchObject({ url: 'https://own.test/c?u=R1', level: 'vendor' });
    expect(await preview('terminate')).toMatchObject({ url: 'https://panel.test/end?s=terminate&pid=R1', level: 'company' });

    // Company links come before survey defaults; survey defaults only fill what neither sets.
    await http
      .put(`/api/projects/${p.id}/redirect-defaults`)
      .set(auth)
      .send({ urls: { terminate: 'https://survey.test/t', duplicate: 'https://survey.test/s' } })
      .expect(200);
    expect((await preview('terminate')).level).toBe('company');
    expect(await preview('duplicate')).toMatchObject({ url: 'https://survey.test/s', level: 'project' });

    // A company removed from the list no longer supplies links.
    await http.delete(`/api/companies/${company.id}`).set(auth).expect(204);
    expect(await preview('terminate')).toMatchObject({ url: 'https://survey.test/t', level: 'project' });
  });

  it('a vendor removed from a survey can be added again from the Companies list (Kunal 2026-12-31)', async () => {
    const company = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({
          kind: 'VENDOR',
          name: `Supply ${run}`,
          code: 'SP',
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
    ).body;
    const p = (
      await http
        .post('/api/projects')
        .set(auth)
        .send({ name: `Readd ${run}` })
        .expect(201)
    ).body;
    const add = (extra: Record<string, unknown> = {}) =>
      http
        .post(`/api/projects/${p.id}/vendors`)
        .set(auth)
        .send({ name: company.name, code: 'SP', companyId: company.id, ...extra });
    const first = (await add().expect(201)).body;
    await http.delete(`/api/vendors/${first.id}`).set(auth).expect(204);
    expect((await http.get(`/api/projects/${p.id}/vendors`).set(auth).expect(200)).body).toHaveLength(0);

    // Added again: the same record comes back (same vendor ID and links), with the new offer.
    const again = (await add({ offerNotes: 'second round' }).expect(201)).body;
    expect(again.id).toBe(first.id);
    expect(again.offerNotes).toBe('second round');
    const list = (await http.get(`/api/projects/${p.id}/vendors`).set(auth).expect(200)).body;
    expect(list.map((v: { id: string }) => v.id)).toEqual([first.id]);

    // While it is on the survey, adding it twice is still refused; a different vendor can't take a removed ID.
    await add().expect(409);
    await http.delete(`/api/vendors/${first.id}`).set(auth).expect(204);
    await http.post(`/api/projects/${p.id}/vendors`).set(auth).send({ name: 'Other', code: 'SP' }).expect(409);
  });
});
