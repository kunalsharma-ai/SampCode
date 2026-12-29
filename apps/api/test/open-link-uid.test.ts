/**
 * Respondent ids on survey links (Kunal, 2026-12-28): `…/s/<survey>?uid=SAMP328745327465` keeps the id as the
 * response's respondent id on the open link too, and a vendor link `?vid=<code>&uid=<id>` keeps both, so the
 * data export can be matched to each panel's own ids. An id never resumes someone else's open-link interview.
 * Own file: public starts are throttled per IP.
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

const run = `ou${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
});

async function enter(url: string) {
  const u = new URL(url);
  return (
    await http
      .post(`/api/public/s/${u.pathname.split('/').pop()}/start`)
      .send({ query: Object.fromEntries(u.searchParams) })
      .expect(200)
  ).body;
}

async function exportRows(surveyId: string) {
  const csv = (await http.get(`/api/surveys/${surveyId}/export?format=csv&status=complete,in_progress`).set(auth).expect(200)).text;
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  const cols = header!.split(',');
  return rows.map((r) => {
    const v = r.split(',');
    return { uid: v[cols.indexOf('uid')], vendor: v[cols.indexOf('vendor')] };
  });
}

describe('respondent id at the end of the survey link', () => {
  it('keeps ?uid= on the open link and ?vid=&uid= on vendor links as the respondent id', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Panel ids' }).expect(201)).body;
    await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Panel A', code: 'PA' }).expect(201);
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);

    const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
    // The survey link is offered ready for the id: …/s/<id>?uid=
    expect(links.idUrl).toBe(`${links.publicUrl}?uid=`);
    const vendor = links.live.find((l: { code: string }) => l.code === 'PA');
    expect(vendor.template).toBe(`${links.publicUrl}?vid=PA&uid=`);

    expect(await enter(`${links.idUrl}SAMP328745327465`)).toMatchObject({ state: 'in_progress', isTest: false });
    // The same id again on the open link is turned away: it can't take over the first interview.
    expect(await enter(`${links.idUrl}SAMP328745327465`)).toMatchObject({
      state: 'unavailable',
      message: expect.stringContaining('already been used'),
    });
    // No id, or one that is not an id (spaces): an anonymous id.
    expect((await enter(links.publicUrl)).state).toBe('in_progress');
    expect((await enter(`${links.idUrl}${encodeURIComponent('A B')}`)).state).toBe('in_progress');
    // Vendor link: the vendor's panellist id and the vendor are both kept.
    expect(await enter(`${vendor.template}PANEL-77`)).toMatchObject({ state: 'in_progress' });

    const rows = await exportRows(s.id);
    expect(rows).toEqual(
      expect.arrayContaining([
        { uid: 'SAMP328745327465', vendor: '' },
        { uid: 'PANEL-77', vendor: 'PA' },
      ]),
    );
    expect(rows.filter((r) => r.uid?.startsWith('P-'))).toHaveLength(2);
  });
});
