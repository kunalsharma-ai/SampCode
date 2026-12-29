/**
 * Multi-country surveys (Kunal, 2026-12-26, ADR 0061): countries on a survey, one common link or a link
 * per country, the vendors of each country, and vendor end links that work in every country unless a
 * country gets its own.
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

const run = `mc${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;
let surveyId: string;
let alpha: { id: string; code: string };
let beta: { id: string; code: string };

const definition = {
  schemaVersion: 1,
  title: 'Countries study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};
const ALPHA_END = 'https://alpha.example/end?s=[STATUS]&id=[UID]';
const ALPHA_FR_END = 'https://alpha.example/fr?s=[STATUS]&id=[UID]';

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
  const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Countries' }).expect(201)).body;
  surveyId = s.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  const all = { complete: ALPHA_END, terminate: ALPHA_END, quota_full: ALPHA_END, security_reject: ALPHA_END };
  alpha = (
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({ name: 'Alpha', code: 'ALPHA', staticUrls: all, countryRedirects: { FR: { urls: { terminate: ALPHA_FR_END }, words: {} } } })
      .expect(201)
  ).body;
  beta = (
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({ name: 'Beta', code: 'BETA', staticUrls: { complete: 'https://beta.example/c?id=[UID]' } })
      .expect(201)
  ).body;
});

afterAll(async () => {
  await app?.close();
});

async function enter(link: string, uid: string) {
  const u = new URL(link + uid);
  return (
    await http
      .post(`/api/public/s/${u.pathname.split('/').pop()}/start`)
      .send({ query: Object.fromEntries(u.searchParams) })
      .expect(200)
  ).body;
}

describe('Multi-country surveys', () => {
  it('a survey launches only with a country (ADR 0064)', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'No market yet' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);
    const refused = await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(422);
    expect(refused.body).toMatchObject({ code: 'COUNTRY_REQUIRED', message: expect.stringMatching(/at least one country/) });
    await http
      .put(`/api/surveys/${s.id}/countries`)
      .set(auth)
      .send({ linkMode: 'COMMON', list: [{ code: 'IN', target: 50, vendorIds: [alpha.id] }] })
      .expect(200);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    // A launched survey keeps at least one country; republishing works as before.
    await http.put(`/api/surveys/${s.id}/countries`).set(auth).send({ linkMode: 'COMMON', list: [] }).expect(422);
    await http
      .put(`/api/surveys/${s.id}/draft`)
      .set(auth)
      .send({ definition: { ...definition, title: 'Version 2' } })
      .expect(200);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
  });

  it('saves countries with their vendors; vendors added after launch join its countries', async () => {
    // Launched in Germany before the vendors existed: both joined Germany when they were added.
    const first = (await http.get(`/api/surveys/${surveyId}/countries`).set(auth).expect(200)).body;
    expect(first).toEqual({
      linkMode: 'COMMON',
      list: [{ code: 'DE', name: 'Germany', target: null, vendorIds: [alpha.id, beta.id], completes: 0 }],
    });

    await http
      .put(`/api/surveys/${surveyId}/countries`)
      .set(auth)
      .send({ linkMode: 'COMMON', list: [{ code: 'XX', vendorIds: [] }] })
      .expect(400);
    await http
      .put(`/api/surveys/${surveyId}/countries`)
      .set(auth)
      .send({ linkMode: 'COMMON', list: [{ code: 'DE' }, { code: 'de' }] })
      .expect(400);
    await http
      .put(`/api/surveys/${surveyId}/countries`)
      .set(auth)
      .send({ linkMode: 'COMMON', list: [{ code: 'DE', vendorIds: ['nope'] }] })
      .expect(404);

    const saved = (
      await http
        .put(`/api/surveys/${surveyId}/countries`)
        .set(auth)
        .send({
          linkMode: 'PER_COUNTRY',
          list: [
            { code: 'de', target: 100, vendorIds: [alpha.id, beta.id] },
            { code: 'FR', vendorIds: [alpha.id] },
          ],
        })
        .expect(200)
    ).body;
    expect(saved.linkMode).toBe('PER_COUNTRY');
    expect(saved.list).toEqual([
      { code: 'DE', name: 'Germany', target: 100, vendorIds: [alpha.id, beta.id], completes: 0 },
      { code: 'FR', name: 'France', target: null, vendorIds: [alpha.id], completes: 0 },
    ]);
  });

  it('gives each country its own links with cc=, respondent id last', async () => {
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    expect(links.countries.linkMode).toBe('PER_COUNTRY');
    const de = links.countries.list.find((c: { code: string }) => c.code === 'DE');
    expect(de.publicUrl).toMatch(new RegExp(`/s/${surveyId}\\?cc=DE&uid=$`));
    expect(de.testUrl).toMatch(/\?test=[0-9a-f]+&cc=DE&uid=$/);
    expect(de.live.map((l: { code: string }) => l.code)).toEqual(['ALPHA', 'BETA']);
    expect(de.live[0].template).toMatch(/\?vid=ALPHA&cc=DE&uid=$/);
    expect(de.live[0].testTemplate).toMatch(/\?vid=ALPHA&cc=DE&test=[0-9a-f]+&uid=$/);
    const fr = links.countries.list.find((c: { code: string }) => c.code === 'FR');
    expect(fr.live.map((l: { code: string }) => l.code)).toEqual(['ALPHA']);
    // The common vendor links stay as they were.
    expect(links.live[0].template).toMatch(/\?vid=ALPHA&uid=$/);
  });

  it('lets in respondents of the survey countries and screens out the rest with the vendor terminate link', async () => {
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const de = links.countries.list.find((c: { code: string }) => c.code === 'DE');
    const fr = links.countries.list.find((c: { code: string }) => c.code === 'FR');

    const ok = await enter(de.live[1].template, 'B-DE-1');
    expect(ok.state).toBe('in_progress');

    // Beta does not send to France: screened out.
    const betaFr = await enter(de.live[1].template.replace('cc=DE', 'cc=FR'), 'B-FR-1');
    expect(betaFr.state).toBe('finished');
    expect(betaFr.status).toBe('terminate');

    // A country that is not in the survey: Alpha's common terminate link (no special link needed).
    const us = await enter(de.live[0].template.replace('cc=DE', 'cc=us'), 'A-US-1');
    expect(us).toMatchObject({ state: 'finished', status: 'terminate' });
    expect(us.redirectUrl).toBe('https://alpha.example/end?s=terminate&id=A-US-1');

    // Alpha in France: let in, and its own French end link is used there.
    const a = await enter(fr.live[0].template, 'A-FR-1');
    expect(a.state).toBe('in_progress');
    const preview = (
      await http
        .post(`/api/vendors/${alpha.id}/redirect-preview`)
        .set(auth)
        .send({ status: 'terminate', uid: 'A-FR-1', country: 'FR' })
        .expect(201)
    ).body;
    expect(preview.url).toBe('https://alpha.example/fr?s=terminate&id=A-FR-1');

    // Test links are never turned away.
    const t = await enter(de.live[1].testTemplate.replace('cc=DE', 'cc=US'), 'T1');
    expect(t.state).toBe('in_progress');

    // Common link without a country (and no location): let in.
    const common = await enter(links.live[1].template, 'B-NONE-1');
    expect(common.state).toBe('in_progress');
  });

  it('uses the country end link of the vendor and counts completes per country', async () => {
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const de = links.countries.list.find((c: { code: string }) => c.code === 'DE');
    const s = await enter(de.live[0].template, 'A-DE-9');
    const done = (await http.post(`/api/public/r/${s.token}/answers`).send({ pageId: 'P1', answers: {} }).expect(200)).body;
    expect(done).toMatchObject({ state: 'finished', status: 'complete' });
    expect(done.redirectUrl).toBe('https://alpha.example/end?s=complete&id=A-DE-9');
    const list = (await http.get(`/api/surveys/${surveyId}/countries`).set(auth).expect(200)).body.list;
    expect(list.find((c: { code: string }) => c.code === 'DE').completes).toBe(1);
    expect(list.find((c: { code: string }) => c.code === 'FR').completes).toBe(0);

    // A deleted vendor drops out of the country lists.
    await http.delete(`/api/vendors/${beta.id}`).set(auth).expect(204);
    const after = (await http.get(`/api/surveys/${surveyId}/countries`).set(auth).expect(200)).body.list;
    expect(after.find((c: { code: string }) => c.code === 'DE').vendorIds).toEqual([alpha.id]);
  });
});
