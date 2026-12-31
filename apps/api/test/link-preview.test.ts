/**
 * Kunal (2026-12-31): a shared survey link shows the welcome heading, welcome text and welcome picture as a card
 * in WhatsApp, email and app link readers (Open Graph tags from /api/public/s/:id/preview).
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

const run = `lp${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

const definition = {
  schemaVersion: 1,
  title: 'Coffee habits 2027',
  welcome: 'Tell us how you <b>drink coffee</b>. It takes about 5 minutes.',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'How many cups a day?', min: 0, max: 20 }] }],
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
      .send({ name: `Preview ${run}` })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
});

describe('Survey link preview', () => {
  it('stays generic before publishing, then shows heading, welcome text and picture', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Internal name ACME-123' }).expect(201)).body;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const media = (await http.post(`/api/surveys/${s.id}/media`).set(auth).attach('file', png, 'cover.png').expect(201)).body;
    const def = {
      ...definition,
      welcomeImage: { kind: 'image', id: media.id, alt: 'Coffee cup' },
      intro: { enabled: true, title: 'Your coffee, your say "2027"' },
    };
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: def }).expect(200);

    const before = await http.get(`/api/public/s/${s.id}/preview`).expect(200);
    expect(before.headers['content-type']).toMatch(/text\/html/);
    expect(before.text).toContain('<meta property="og:title" content="Survey" />');
    expect(before.text).not.toContain('og:image');

    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    const page = (await http.get(`/api/public/s/${s.id}/preview`).expect(200)).text;
    expect(page).toContain('<meta property="og:title" content="Your coffee, your say &quot;2027&quot;" />');
    expect(page).toContain('<meta property="og:description" content="Tell us how you drink coffee. It takes about 5 minutes." />');
    expect(page).toMatch(new RegExp(`<meta property="og:image" content="http[^"]+/api/public/media/${media.id}" />`));
    expect(page).toMatch(new RegExp(`og:url" content="http[^"]+/s/${s.id}"`));
    expect(page).toContain('summary_large_image');
    // Never the internal survey name.
    expect(page).not.toContain('ACME-123');

    // Unknown links and odd ids get the generic card, never an error page.
    expect((await http.get('/api/public/s/nope-nope/preview').expect(200)).text).toContain('content="Survey"');
    expect((await http.get('/api/public/s/%3Cscript%3E/preview').expect(200)).text).not.toContain('<script>');
  });
});
