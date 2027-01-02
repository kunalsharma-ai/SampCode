/**
 * Welcome page (Kunal, 2026-12-25, ADR 0058): a survey-level introduction with instructions and a Start
 * button, shown before the first question on live and test links.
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

const run = `wp${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Thank you for taking part.',
  intro: {
    enabled: true,
    title: 'Before you begin',
    instructions: '- It takes about 5 minutes.\n- There are no right or wrong answers.',
    startLabel: "Let's go",
  },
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
    { id: 'P2', questions: [{ type: 'open', id: 'Q2', text: 'Why?' }] },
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

async function publishedLinkKey(def: unknown) {
  const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Welcome page' }).expect(201)).body;
  await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: def }).expect(200);
  await ensureLaunchCountry(http, s.id, auth);
  await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
  const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
  return { id: s.id as string, key: new URL(links.publicUrl).pathname.split('/').pop()! };
}

describe('Welcome page', () => {
  it('comes with the first page only, with its instructions and Start button text', async () => {
    const { id, key } = await publishedLinkKey(definition);
    const start = (
      await http
        .post(`/api/public/s/${key}/start`)
        .send({ query: { uid: 'wp1' } })
        .expect(200)
    ).body;
    expect(start.state).toBe('in_progress');
    expect(start.isFirstPage).toBe(true);
    expect(start.survey.intro).toEqual({
      title: 'Before you begin',
      instructions: '- It takes about 5 minutes.\n- There are no right or wrong answers.',
      startLabel: "Let's go",
    });
    expect(start.survey.welcome).toBe('Thank you for taking part.');
    expect(start.look.ui.start).toBe('Start survey');

    const next = (
      await http
        .post(`/api/public/r/${start.token}/answers`)
        .send({ pageId: 'P1', answers: { Q1: 1 } })
        .expect(200)
    ).body;
    expect(next.page.id).toBe('P2');
    expect(next.survey.intro).toBeUndefined();

    // The draft keeps the settings as typed; turning it off removes the page.
    const draft = (await http.get(`/api/surveys/${id}/draft`).set(auth).expect(200)).body;
    expect(draft.version.definition.intro).toMatchObject({ enabled: true, startLabel: "Let's go" });
    const off = await publishedLinkKey({ ...definition, intro: { ...definition.intro, enabled: false } });
    const plain = (
      await http
        .post(`/api/public/s/${off.key}/start`)
        .send({ query: { uid: 'wp2' } })
        .expect(200)
    ).body;
    expect(plain.survey.intro).toBeUndefined();
    expect(plain.survey.welcome).toBe('Thank you for taking part.');
  });

  it('sends the designed content and background, and the Thank you page to respondents who complete (issue #264)', async () => {
    const { key } = await publishedLinkKey({
      ...definition,
      intro: { ...definition.intro, content: '<h2>Hello</h2><p>Welcome</p>', background: { color: '#1e3a8a', textColor: '#ffffff' } },
      outro: {
        enabled: true,
        title: 'Thank you!',
        content: '<p>All done.</p>',
        buttonLabel: 'Visit us',
        buttonUrl: 'https://www.sampledge.com',
        background: { color: '#ecfdf5' },
      },
      terminations: [{ id: 'T1', condition: 'Q1 == 2' }],
    });
    const start = (
      await http
        .post(`/api/public/s/${key}/start`)
        .send({ query: { uid: 'wp3' } })
        .expect(200)
    ).body;
    expect(start.survey.intro).toMatchObject({
      content: '<h2>Hello</h2><p>Welcome</p>',
      background: { color: '#1e3a8a', textColor: '#ffffff' },
    });
    await http
      .post(`/api/public/r/${start.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: 1 } })
      .expect(200);
    const done = (
      await http
        .post(`/api/public/r/${start.token}/answers`)
        .send({ pageId: 'P2', answers: { Q2: 'Because' } })
        .expect(200)
    ).body;
    expect(done.state).toBe('finished');
    expect(done.status).toBe('complete');
    expect(done.thanks).toEqual({
      title: 'Thank you!',
      content: '<p>All done.</p>',
      button: { label: 'Visit us', url: 'https://www.sampledge.com' },
      background: { color: '#ecfdf5' },
    });
    // No end link of its own: the designed page stays (no 5 s move to the Sampledge site).
    expect(done.redirectUrl).toBeNull();

    // Terminated respondents keep the normal end page.
    const s2 = (
      await http
        .post(`/api/public/s/${key}/start`)
        .send({ query: { uid: 'wp4' } })
        .expect(200)
    ).body;
    const out = (
      await http
        .post(`/api/public/r/${s2.token}/answers`)
        .send({ pageId: 'P1', answers: { Q1: 2 } })
        .expect(200)
    ).body;
    expect(out.state).toBe('finished');
    expect(out.status).not.toBe('complete');
    expect(out.thanks).toBeUndefined();
  });
});
