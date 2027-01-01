/**
 * Interactive end pages (Kunal, 2026-12-26, ADR 0060): every outcome comes with an end page heading and a
 * countdown; when no end link is set the respondent goes to www.sampledge.com after 5 seconds.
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

const run = `ep${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

const definition = {
  schemaVersion: 1,
  title: 'End page study',
  terminations: [{ id: 'T_NO', condition: 'Q1 == 2', status: 'terminate' }],
  pages: [
    {
      id: 'P1',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Do you drink coffee?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ],
        },
      ],
    },
  ],
};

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
});

afterAll(async () => {
  await app?.close();
});

async function publish() {
  const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'End pages' }).expect(201)).body;
  await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, s.id, auth);
  await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
  const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
  return { key: new URL(links.publicUrl).pathname.split('/').pop()!, testUrl: links.testUrl as string | undefined };
}

async function finish(key: string, uid: string, q1: number) {
  const start = (await http.post(`/api/public/s/${key}/start`).send({ query: { uid } }).expect(200)).body;
  return (
    await http
      .post(`/api/public/r/${start.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: q1 } })
      .expect(200)
  ).body;
}

describe('End pages', () => {
  it('sends live respondents without an end link to www.sampledge.com after 5 seconds', async () => {
    const { key } = await publish();
    const done = await finish(key, 'ep1', 1);
    expect(done).toMatchObject({ state: 'finished', status: 'complete', redirectUrl: 'https://www.sampledge.com', isTest: false });
    expect(done.end).toEqual({
      title: 'Survey complete!',
      delaySeconds: 5,
      fallback: true,
      redirecting: 'Taking you to {site} in {n} s',
      continueLabel: 'Continue now',
      stayLabel: 'Stay on this page',
      paused: 'Redirect paused.',
    });

    const out = await finish(key, 'ep2', 2);
    expect(out).toMatchObject({ state: 'finished', status: 'terminate', redirectUrl: 'https://www.sampledge.com' });
    expect(out.end).toMatchObject({ title: 'Not a match this time', delaySeconds: 5, fallback: true });
  });

  it('keeps test responses on the end page', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'End pages test' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    const { url } = (await http.post(`/api/surveys/${s.id}/links`).set(auth).send({ test: true }).expect(201)).body;
    const u = new URL(url);
    const start = (
      await http
        .post(`/api/public/s/${u.pathname.split('/').pop()}/start`)
        .send({ query: Object.fromEntries(u.searchParams) })
        .expect(200)
    ).body;
    expect(start.isTest).toBe(true);
    const done = (
      await http
        .post(`/api/public/r/${start.token}/answers`)
        .send({ pageId: 'P1', answers: { Q1: 2 } })
        .expect(200)
    ).body;
    expect(done).toMatchObject({ status: 'terminate', redirectUrl: null, isTest: true });
    expect(done.end).toMatchObject({ title: 'Not a match this time', delaySeconds: 0, fallback: false });
  });

  it('imports a termination written as a conditions list and shows its own message (Kunal 2027-01-01)', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Generated' }).expect(201)).body;
    const generated = {
      ...definition,
      terminations: [
        { id: 'T1', conditions: [{ questionId: 'Q1', operator: 'equals', value: 2 }], message: 'This study is for coffee drinkers only.' },
      ],
    };
    const saved = (await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: generated }).expect(200)).body;
    expect(JSON.stringify(saved)).toContain('selected(Q1, 2)');
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
    const key = new URL(links.publicUrl).pathname.split('/').pop()!;
    const out = await finish(key, 'ep-gen1', 2);
    expect(out).toMatchObject({ state: 'finished', status: 'terminate', message: 'This study is for coffee drinkers only.' });
    expect((await finish(key, 'ep-gen2', 1)).status).toBe('complete');
  });
});
