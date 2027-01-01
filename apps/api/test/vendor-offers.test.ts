/**
 * Vendor offers and cards (Kunal, 2026-12-31, ADR 0086): when a vendor is added to a survey it is offered a
 * target group, LOI, IR, CPI and completes per survey country, with its contact person and notes. The cards
 * show each vendor's live status against that offer, in an order the team sets, and each vendor has its own
 * report. The invoice proposal pays each vendor at its offered CPI.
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
import { ensureLaunchCountry } from './support/launch-country';

const run = `vo${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;
let surveyId: string;
let gamma: { id: string; code: string; contactPerson: string | null; offers: unknown[] };
let beta: { id: string; code: string };

const definition = {
  schemaVersion: 1,
  title: 'Vendor offer study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};
const END = 'https://gamma.example/end?s=[STATUS]&id=[UID]';

async function respond(vid: string, uid: string, cc: string, finish = true) {
  const s = (await http.post(`/api/public/s/${surveyId}/start`).send({ query: { vid, uid, cc } }).expect(200)).body;
  if (finish)
    await http
      .post(`/api/public/r/${s.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: 'ok' } })
      .expect(200);
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Offers' }).expect(201)).body.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE', 'FR']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  const company = (
    await http
      .post('/api/companies')
      .set(auth)
      .send({
        kind: 'VENDOR',
        name: 'Gamma',
        code: 'GM',
        contactName: 'Asha Rao',
        email: 'asha@gamma.example',
        country: 'India',
        phone: '9876543210',
        staticUrls: { complete: END, terminate: END, quota_full: END, security_reject: END },
      })
      .expect(201)
  ).body;
  gamma = (
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({
        name: 'Gamma',
        code: 'GM',
        companyId: company.id,
        staticUrls: { complete: END, terminate: END, quota_full: END, security_reject: END },
        offers: [
          { country: 'de', language: 'de', targetGroup: 'Gen pop 18-65', loi: 20, ir: 10, cpi: 9, completes: 4 },
          { country: 'FR', loi: 15, ir: 30, cpi: 4.5, completes: 2 },
        ],
        offerNotes: 'Soft launch first',
      })
      .expect(201)
  ).body;
  beta = (await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Beta', code: 'BE' }).expect(201)).body;
});

afterAll(async () => {
  await app?.close();
});

describe('vendor offer at addition', () => {
  it('stores the offer per country and defaults the contact person to the company contact', () => {
    expect(gamma.contactPerson).toBe('Asha Rao');
    expect(gamma.offers).toEqual([
      { country: 'DE', language: 'de', targetGroup: 'Gen pop 18-65', loi: 20, ir: 10, cpi: 9, completes: 4 },
      { country: 'FR', language: null, targetGroup: null, loi: 15, ir: 30, cpi: 4.5, completes: 2 },
    ]);
  });

  it('edits the offer from the card and refuses a country listed twice', async () => {
    await http
      .put(`/api/vendors/${beta.id}/offer`)
      .set(auth)
      .send({ contactPerson: 'Ben', offers: [{ country: 'DE' }, { country: 'de' }] })
      .expect(400);
    const b = (
      await http
        .put(`/api/vendors/${beta.id}/offer`)
        .set(auth)
        .send({ contactPerson: 'Ben', offers: [{ country: 'DE', cpi: 6, completes: 10 }], offerNotes: '' })
        .expect(200)
    ).body;
    expect(b).toMatchObject({ contactPerson: 'Ben', offerNotes: null, offers: [{ country: 'DE', cpi: 6, completes: 10 }] });
    // A plain vendor update (link settings) without offer fields keeps the offer.
    await http.put(`/api/vendors/${beta.id}`).set(auth).send({ name: 'Beta', code: 'BE' }).expect(200);
    const list = (await http.get(`/api/projects/${projectId}/vendors`).set(auth).expect(200)).body;
    expect(list.find((v: { id: string }) => v.id === beta.id).offers).toHaveLength(1);
  });
});

describe('card order', () => {
  it('moves a vendor up and keeps the order for new vendors', async () => {
    const order = (
      await http
        .put(`/api/projects/${projectId}/vendors/order`)
        .set(auth)
        .send({ ids: [beta.id, gamma.id] })
        .expect(200)
    ).body;
    expect(order.map((v: { code: string }) => v.code)).toEqual(['BE', 'GM']);
    await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Delta', code: 'DL' }).expect(201);
    const list = (await http.get(`/api/projects/${projectId}/vendors`).set(auth).expect(200)).body;
    expect(list.map((v: { code: string }) => v.code)).toEqual(['BE', 'GM', 'DL']);
    await http
      .put(`/api/projects/${projectId}/vendors/order`)
      .set(auth)
      .send({ ids: ['nope'] })
      .expect(404);
  });
});

describe('live status per vendor', () => {
  it('counts completes against the offer per country, with cost at the offered CPI', async () => {
    await respond('GM', 'g1', 'DE');
    await respond('GM', 'g2', 'DE');
    await respond('GM', 'g3', 'FR');
    await respond('GM', 'g4', 'DE', false);
    await respond('BE', 'b1', 'DE');
    const stats = (await http.get(`/api/surveys/${surveyId}/vendor-stats`).set(auth).expect(200)).body;
    expect(stats.vendors.map((v: { vendorId: string }) => v.vendorId).slice(0, 2)).toEqual([beta.id, gamma.id]);
    const g = stats.vendors.find((v: { vendorId: string }) => v.vendorId === gamma.id);
    expect(g).toMatchObject({
      starts: 4,
      completes: 3,
      inProgress: 1,
      target: 6,
      progress: 50,
      cost: 22.5,
      cpi: 7.5,
      unpricedCompletes: 0,
    });
    expect(g.countries.find((c: { country: string }) => c.country === 'DE')).toMatchObject({ completes: 2, starts: 3, progress: 50 });
    expect(g.countries.find((c: { country: string }) => c.country === 'FR')).toMatchObject({ completes: 1, progress: 50 });
  });

  it('gives a country added after the offer its own line on the card, and keeps the cost as before', async () => {
    const vendorIds = [beta.id, gamma.id];
    const list = [
      { code: 'DE', target: 20, vendorIds },
      { code: 'NG', target: 636, vendorIds },
      { code: 'KE', target: null, vendorIds: [gamma.id] },
    ];
    await http.put(`/api/surveys/${surveyId}/countries`).set(auth).send({ linkMode: 'COMMON', list }).expect(200);
    await respond('BE', 'b2', 'NG');
    const stats = (await http.get(`/api/surveys/${surveyId}/vendor-stats`).set(auth).expect(200)).body;
    const b = stats.vendors.find((v: { vendorId: string }) => v.vendorId === beta.id);
    // Beta's offer has Germany only. Kenya is not one of its countries.
    expect(b.countries.map((c: { country: string }) => c.country)).toEqual(['DE', 'NG']);
    expect(b.countries[0]).toMatchObject({ completes: 1, fallbackCpi: null, target: 20 });
    expect(b.countries[1]).toMatchObject({ completes: 1, offer: null, fallbackCpi: 6, target: 636 });
    expect(b).toMatchObject({ completes: 2, cost: 12, unpricedCompletes: 0 });
  });

  it("gives one vendor's own report with only its respondents", async () => {
    const r = (await http.get(`/api/surveys/${surveyId}/vendor-stats/${gamma.id}`).set(auth).expect(200)).body;
    expect(r.vendor).toMatchObject({ code: 'GM', contactPerson: 'Asha Rao', offerNotes: 'Soft launch first' });
    expect(r.respondentsTotal).toBe(4);
    expect(r.respondents.map((x: { uid: string }) => x.uid).sort()).toEqual(['g1', 'g2', 'g3', 'g4']);
    expect(r.daily).toHaveLength(14);
    expect(r.daily.at(-1)).toMatchObject({ starts: 4, completes: 3 });
    await http.get(`/api/surveys/${surveyId}/vendor-stats/unknown`).set(auth).expect(404);
  });

  it('proposes vendor payouts at the offered CPI on the invoice', async () => {
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    const inv = (await http.get(`/api/surveys/${surveyId}/invoice`).set(auth).expect(200)).body;
    expect(inv.invoice.vendorPayouts).toEqual(
      expect.arrayContaining([
        { vendorId: gamma.id, name: 'Gamma', completes: 3, cpi: 7.5, paid: false },
        { vendorId: beta.id, name: 'Beta', completes: 2, cpi: 6, paid: false },
      ]),
    );
  });
});
