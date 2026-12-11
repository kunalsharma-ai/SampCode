/**
 * 2026-12: saving a survey never fails on an internal ID. A page ID copied from a page title (with
 * spaces, dots and other punctuation) is made safe silently; titles, welcome text and question text
 * keep every character exactly as written.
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

const run = `pi${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('saving a draft with a page ID taken from its title', () => {
  it('saves, stores a safe page ID and keeps the text as written', async () => {
    const projectId = (
      await http
        .post('/api/projects')
        .set(auth)
        .send({ name: `P ${run}` })
        .expect(201)
    ).body.id;
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Screener Check' }).expect(201)).body;
    const draft = (await http.get(`/api/surveys/${s.id}/draft`).set(auth).expect(200)).body.version;
    const pageTitle = 'Welcome to demo survey. please proceed';
    const def = {
      ...draft.definition,
      title: 'Screener Check: "50%" & more?',
      welcome: 'Welcome to text survey please proceed for the survey testing… (£, é, 日本)',
      pages: [{ ...draft.definition.pages[0], id: pageTitle, title: pageTitle }, ...draft.definition.pages.slice(1)],
    };
    const saved = await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: def, expectedUpdatedAt: draft.updatedAt });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    const stored = saved.body.version.definition;
    expect(stored.pages[0].id).toBe('Welcome_to_demo_survey_please_proceed');
    expect(stored.pages[0].title).toBe(pageTitle);
    expect(stored.title).toBe(def.title);
    expect(stored.welcome).toBe(def.welcome);
  });
});
