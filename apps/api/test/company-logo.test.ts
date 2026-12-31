/** Kunal (2026-12-31): a company (client) logo can be uploaded on the Companies form. */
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

const run = `clg${Date.now().toString(36)}`;
// A 1x1 PNG.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;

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

describe('Company logo', () => {
  it('saves, lists, replaces and removes a PNG logo, and refuses SVG and oversized pictures', async () => {
    const c = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({ kind: 'CLIENT', name: `Acme ${run}`, logo: PNG })
        .expect(201)
    ).body;
    expect(c.logo).toBe(PNG);
    const list = (await http.get('/api/companies').set(auth).expect(200)).body as Array<{ id: string; logo: string | null }>;
    expect(list.find((x) => x.id === c.id)?.logo).toBe(PNG);

    // SVG can carry script, so only PNG, JPEG and WebP are taken.
    await http.put(`/api/companies/${c.id}`).set(auth).send({ name: c.name, logo: 'data:image/svg+xml;base64,PHN2Zy8+' }).expect(400);
    // Over 200 KB.
    await http
      .put(`/api/companies/${c.id}`)
      .set(auth)
      .send({ name: c.name, logo: `data:image/png;base64,${'A'.repeat(300_000)}` })
      .expect(400);

    const removed = (await http.put(`/api/companies/${c.id}`).set(auth).send({ name: c.name, logo: '' }).expect(200)).body;
    expect(removed.logo).toBeNull();
  });
});
