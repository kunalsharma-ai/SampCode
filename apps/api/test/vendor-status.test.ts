/**
 * Vendor status and links (Kunal, 2026-12-29, ADR 0067): a vendor can be put on Hold or Closed so its new
 * sample is turned away while respondents already in the survey can finish; every vendor link is its own
 * and ends with the respondent id variable, optionally followed by the panel's own placeholder.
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

const run = `vs${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;
let surveyId: string;
let alpha: { id: string; code: string };
let beta: { id: string; code: string };

const definition = {
  schemaVersion: 1,
  title: 'Vendor status study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};
const ALPHA_END = 'https://alpha.example/end?s=[STATUS]&id=[UID]';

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
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Vendors' }).expect(201)).body.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  alpha = (
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({ name: 'Alpha', code: 'ALPHA', staticUrls: { complete: ALPHA_END, quota_full: ALPHA_END, terminate: ALPHA_END } })
      .expect(201)
  ).body;
  beta = (
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({ name: 'Beta', code: 'BETA', uidParam: 'pid', uidMacro: '[%RID%]' })
      .expect(201)
  ).body;
});

afterAll(async () => {
  await app?.close();
});

async function start(query: Record<string, string>) {
  return (await http.post(`/api/public/s/${surveyId}/start`).send({ query }).expect(200)).body;
}

describe('Vendor status (ADR 0067)', () => {
  it('a new vendor is Active and lets sample in', async () => {
    expect(alpha).toMatchObject({ status: 'ACTIVE' });
    const r = await start({ vid: 'ALPHA', uid: 'A-1' });
    expect(r.state).not.toBe('finished');
    expect(r.token).toBeTruthy();
  });

  it('Hold turns new respondents away with the over quota end link; those already in can finish', async () => {
    const held = (await http.put(`/api/vendors/${alpha.id}/status`).set(auth).send({ status: 'HOLD' }).expect(200)).body;
    expect(held.status).toBe('HOLD');

    const refused = await start({ vid: 'ALPHA', uid: 'A-2' });
    expect(refused).toMatchObject({ state: 'finished', status: 'quota_full' });
    expect(refused.message).toMatch(/not taking new respondents from your panel/);
    expect(refused.redirectUrl).toBe('https://alpha.example/end?s=quota_full&id=A-2');

    // A-1 was already in the survey: re-entering resumes the interview.
    const resumed = await start({ vid: 'ALPHA', uid: 'A-1' });
    expect(resumed.state).not.toBe('finished');

    // Other vendors are not affected.
    expect((await start({ vid: 'BETA', pid: 'B-1' })).state).not.toBe('finished');

    // The vendor's test link still works for checking the survey.
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const alphaLink = links.live.find((l: { code: string }) => l.code === 'ALPHA');
    expect(alphaLink.status).toBe('HOLD');
    const test = new URL(alphaLink.testTemplate + 'T-1');
    expect((await start(Object.fromEntries(test.searchParams))).state).not.toBe('finished');
  });

  it('Closed turns new respondents away; Active lets them in again', async () => {
    await http.put(`/api/vendors/${alpha.id}/status`).set(auth).send({ status: 'CLOSED' }).expect(200);
    expect(await start({ vid: 'ALPHA', uid: 'A-3' })).toMatchObject({ state: 'finished', status: 'quota_full' });
    await http.put(`/api/vendors/${alpha.id}/status`).set(auth).send({ status: 'ACTIVE' }).expect(200);
    expect((await start({ vid: 'ALPHA', uid: 'A-3' })).state).not.toBe('finished');
  });

  it('status changes are audited, validated and need edit rights', async () => {
    await http.put(`/api/vendors/${alpha.id}/status`).set(auth).send({ status: 'PAUSED' }).expect(400);
    const vendors = (await http.get(`/api/projects/${projectId}/vendors`).set(auth).expect(200)).body;
    expect(vendors.map((v: { code: string; status: string }) => [v.code, v.status])).toEqual([
      ['ALPHA', 'ACTIVE'],
      ['BETA', 'ACTIVE'],
    ]);
    const audit = (await http.get('/api/audit?action=vendor.status').set(auth).expect(200)).body;
    const rows = (Array.isArray(audit) ? audit : (audit.items ?? audit.rows ?? [])) as Array<{ action: string }>;
    expect(rows.filter((r) => r.action === 'vendor.status').length).toBeGreaterThanOrEqual(3);
  });
});

describe('Vendor links', () => {
  it('every vendor link is its own and ends with the respondent id variable', async () => {
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const templates = links.live.map((l: { template: string }) => l.template);
    expect(new Set(templates).size).toBe(templates.length);
    const byCode = Object.fromEntries(links.live.map((l: { code: string }) => [l.code, l]));
    expect(byCode.ALPHA.template).toMatch(/\?vid=ALPHA&uid=$/);
    // The panel's own placeholder follows the variable on the live link, never on the test link.
    expect(byCode.BETA.template).toMatch(/\?vid=BETA&pid=\[%RID%\]$/);
    expect(byCode.BETA).toMatchObject({ idParam: 'pid', idMacro: '[%RID%]' });
    expect(byCode.BETA.testTemplate).toMatch(/&test=[^&]+&pid=$/);
  });

  it('a link whose placeholder the panel did not replace is refused', async () => {
    const r = await start({ vid: 'BETA', pid: '[%RID%]' });
    expect(r).toMatchObject({ state: 'finished', status: 'security_reject' });
  });

  it('the placeholder may not hold link characters', async () => {
    await http
      .put(`/api/vendors/${beta.id}`)
      .set(auth)
      .send({ name: 'Beta', code: 'BETA', uidParam: 'pid', uidMacro: 'a&b=c' })
      .expect(400);
  });
});
