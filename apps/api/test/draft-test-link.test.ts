/**
 * The survey's test link works from the moment it has questions, before the first publish (2026-12-16).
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

const run = `dt${Date.now().toString(36)}`;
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

function pathAndQuery(url: string) {
  const u = new URL(url);
  return { key: u.pathname.split('/').pop()!, query: Object.fromEntries(u.searchParams) };
}

async function enter(url: string, extra: Record<string, unknown> = {}) {
  const { key, query } = pathAndQuery(url);
  return (
    await http
      .post(`/api/public/s/${key}/start`)
      .send({ query, ...extra })
      .expect(200)
  ).body;
}

describe('test link before the first publish (2026-12-16)', () => {
  it('runs the current draft as a test; real respondents wait for the publish', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Draft test' }).expect(201)).body;
    const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
    expect(links.published).toBe(false);

    // Questions added to the draft are what the test link shows.
    const draft = (await http.get(`/api/surveys/${s.id}/draft`).set(auth).expect(200)).body.version;
    const def = { ...draft.definition, title: 'Draft only' };
    def.pages[0].questions[0].text = 'Asked before publishing?';
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: def, expectedUpdatedAt: draft.updatedAt }).expect(200);

    const t = await enter(links.testUrl);
    expect(t).toMatchObject({ state: 'in_progress', isTest: true });
    expect(JSON.stringify(t.page)).toContain('Asked before publishing?');

    // Not a test: the public link and a forged test key still get nothing.
    expect(await enter(links.publicUrl)).toMatchObject({ state: 'unavailable' });
    expect(await enter(`${links.publicUrl}?test=${'0'.repeat(32)}&uid=`)).toMatchObject({ state: 'unavailable' });
    const detail = (await http.get(`/api/surveys/${s.id}`).set(auth).expect(200)).body;
    expect(detail.status).toBe('DRAFT');

    // After publishing, the test link runs the live version.
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    expect(await enter(links.testUrl)).toMatchObject({ state: 'in_progress', isTest: true });
  });
});
