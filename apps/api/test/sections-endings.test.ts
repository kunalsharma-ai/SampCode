/**
 * Section covers and end page variants (ADR 0105): a page's section cover reaches the respondent screen, and
 * surveys with a panel get the panel's end page wording per outcome, unless the survey sets its own or a
 * termination rule has a message. Surveys without a panel keep the standard messages.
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

const run = `sec${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;

const definition = {
  schemaVersion: 1,
  title: 'Sections study',
  terminations: [
    { id: 'T_NO', condition: 'Q1 == 2', status: 'terminate' },
    { id: 'T_RULE', condition: 'Q1 == 3', status: 'terminate', message: 'Sorry, this study is for coffee drinkers only.' },
  ],
  pages: [
    {
      id: 'P1',
      title: 'Your habits',
      description: 'A few questions about what you drink.',
      section: { cover: true, icon: 'coffee', kicker: 'Part 1' },
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Do you drink coffee?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
            { code: 3, label: 'Never' },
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
});

afterAll(async () => {
  await app?.close();
});

async function survey(experience?: Record<string, unknown>, endPages?: Record<string, unknown>) {
  const id = (
    await http
      .post('/api/surveys')
      .set(auth)
      .send({ name: 'Sections', ...(experience ? { experience } : {}) })
      .expect(201)
  ).body.id as string;
  await http.put(`/api/surveys/${id}/draft`).set(auth).send({ definition }).expect(200);
  if (endPages) {
    const draft = (await http.get(`/api/surveys/${id}/draft`).set(auth).expect(200)).body;
    const presentation = { ...draft.version.presentation, experience: { ...draft.version.presentation.experience, endPages } };
    await http.put(`/api/surveys/${id}/draft/presentation`).set(auth).send({ presentation }).expect(200);
  }
  await ensureLaunchCountry(http, id, auth);
  await http.post(`/api/surveys/${id}/publish`).set(auth).expect(201);
  return id;
}

async function answer(id: string, uid: string, q1: number) {
  const start = (await http.post(`/api/public/s/${id}/start`).send({ query: { uid } }).expect(200)).body;
  return {
    start,
    done: (
      await http
        .post(`/api/public/r/${start.token}/answers`)
        .send({ pageId: 'P1', answers: { Q1: q1 } })
        .expect(200)
    ).body,
  };
}

describe('section covers and end page variants', () => {
  it('sends the section cover with the page, and uses the panel wording per outcome', async () => {
    const id = await survey({ panel: 'mho', audience: 'patient', topic: 'healthcare' });
    const { start, done } = await answer(id, `${run}-a`, 1);
    expect(start.page.section).toEqual({ cover: true, icon: 'coffee', kicker: 'Part 1' });
    expect(start.look.ui).toMatchObject({ sectionKicker: 'Next section', sectionStart: 'Continue' });
    expect(done).toMatchObject({
      status: 'complete',
      message: 'Your answers have been recorded. Thank you for being part of MyHealthOpinions.',
    });
    expect(done.end.title).toBe('Thank you!');
    const out = (await answer(id, `${run}-b`, 2)).done;
    expect(out).toMatchObject({ status: 'terminate', message: expect.stringContaining('different profile') });
    expect(out.end.title).toBe('Thanks for your time');
    // A termination rule's own message still wins.
    expect((await answer(id, `${run}-c`, 3)).done.message).toBe('Sorry, this study is for coffee drinkers only.');
  });

  it("uses the survey's own wording when set", async () => {
    const id = await survey(
      { panel: 't2o', audience: 'consumer', topic: 'food' },
      { terminate: { title: 'Not this time', message: 'Thanks, we will keep you in mind.' } },
    );
    const out = (await answer(id, `${run}-d`, 2)).done;
    expect(out.message).toBe('Thanks, we will keep you in mind.');
    expect(out.end.title).toBe('Not this time');
  });

  it('keeps the standard messages for surveys without a panel', async () => {
    const id = await survey();
    const { start, done } = await answer(id, `${run}-e`, 2);
    expect(start.page.section).toEqual({ cover: true, icon: 'coffee', kicker: 'Part 1' });
    expect(done.message).toBe('Thank you for your time. Unfortunately you do not qualify for this survey.');
  });
});
