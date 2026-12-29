/**
 * Custom end variable on the survey link (Kunal, 2026-12-16): `pid` makes the link end with `?pid=`, and
 * each respondent's id is saved in a variable `pid`, also before the next publish adds it to the questionnaire.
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
import { withEndVariable } from '../src/surveys/survey-access';
import { ensureLaunchCountry } from './support/launch-country';

const run = `ev${Date.now().toString(36)}`;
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

describe('custom end variable on the survey link', () => {
  it('ends the links with ?pid=, saves the id in variable pid and exports it', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'End variable' }).expect(201)).body;
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);

    const before = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
    expect(before.idUrl).toBe(`${before.publicUrl}?uid=`);
    expect(before.access.endParam).toBeNull();
    expect(before.testUrl).toMatch(/&uid=$/);

    // Names SampCode uses itself, or that are not variable names, are refused.
    for (const endParam of ['uid', 'test', 'vid', '1pid', 'p id']) {
      await http.put(`/api/surveys/${s.id}/access`).set(auth).send({ endParam }).expect(400);
    }

    const links = (await http.put(`/api/surveys/${s.id}/access`).set(auth).send({ endParam: 'pid' }).expect(200)).body;
    expect(links.access.endParam).toBe('pid');
    expect(links.idUrl).toBe(`${links.publicUrl}?pid=`);
    expect(links.testUrl).toMatch(/\?test=[0-9a-f]{32}&pid=$/);
    // The permanent link itself does not change.
    expect(links.publicUrl).toBe(before.publicUrl);

    // Open link with the id: saved as pid, though the questionnaire (published before) has no such variable yet.
    expect(await enter(`${links.idUrl}R-1001`)).toMatchObject({ state: 'in_progress' });
    // Test link: the id is the test respondent's id too.
    expect(await enter(`${links.testUrl}T-77`)).toMatchObject({ state: 'in_progress', isTest: true });

    const csv = (await http.get(`/api/surveys/${s.id}/export?format=csv&includeTest=true`).set(auth).expect(200)).text;
    const [header, ...rows] = csv.trim().split(/\r?\n/);
    const cols = header!.split(',');
    const pid = cols.indexOf('pid');
    const uid = cols.indexOf('uid');
    expect(pid).toBeGreaterThan(0);
    const values = rows.map((r) => r.split(','));
    expect(values.map((v) => v[pid]).sort()).toEqual(['R-1001', 'T-77']);
    expect(values.some((v) => v[uid] === 'TEST-T-77')).toBe(true);
    // On the open link the end variable's value is the respondent id too.
    expect(values.some((v) => v[uid] === 'R-1001' && v[pid] === 'R-1001')).toBe(true);

    // Removing it brings back the default uid= ending.
    const off = (await http.put(`/api/surveys/${s.id}/access`).set(auth).send({ endParam: null }).expect(200)).body;
    expect(off.access.endParam).toBeNull();
    expect(off.idUrl).toBe(`${off.publicUrl}?uid=`);
    expect(off.testUrl).toMatch(/&uid=$/);
  });

  it('adds the end variable to a definition once, keeping a URL variable that already reads it', () => {
    expect(withEndVariable({ urlVariables: [] }, undefined)).toEqual({ urlVariables: [] });
    expect(withEndVariable({ urlVariables: [] }, 'pid').urlVariables).toEqual([
      { id: 'pid', param: 'pid', label: 'Respondent ID from the survey link (pid=)', numeric: false },
    ]);
    const own = { urlVariables: [{ id: 'PANEL_ID', param: 'pid', numeric: false }] };
    expect(withEndVariable(own, 'pid')).toBe(own);
  });

  it('project list names the survey its link opens (draft: questions, live: links)', async () => {
    const p = (
      await http
        .post('/api/projects')
        .set(auth)
        .send({ name: `Open ${run}` })
        .expect(201)
    ).body;
    let list = (await http.get('/api/projects').set(auth).expect(200)).body as Array<{ id: string; openSurvey: unknown }>;
    expect(list.find((x) => x.id === p.id)!.openSurvey).toBeNull();
    const s = (await http.post(`/api/projects/${p.id}/surveys`).set(auth).send({ name: 'Open me' }).expect(201)).body;
    list = (await http.get('/api/projects').set(auth).expect(200)).body;
    expect(list.find((x) => x.id === p.id)!.openSurvey).toEqual({ id: s.id, published: false });
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    list = (await http.get('/api/projects').set(auth).expect(200)).body;
    expect(list.find((x) => x.id === p.id)!.openSurvey).toEqual({ id: s.id, published: true });
  });
});
