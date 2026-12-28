/**
 * Issue #141: surveys are filed under their client, not under project folders. POST /api/surveys makes a
 * survey for a client (the project behind it is made for it), and GET /api/surveys filters by client.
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

const run = `sbc${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let other: Record<string, string>;

async function register(name: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({
      organization: `${name} ${run}`,
      name: 'Admin',
      email: `${name.toLowerCase()}-${run}@test.zapx`,
      password: 'correct-horse-battery',
    })
    .expect(201);
  return { Authorization: `Bearer ${reg.body.token}` };
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  auth = await register('Org');
  other = await register('Other');
});

afterAll(async () => {
  await app?.close();
});

describe('surveys by client (issue #141)', () => {
  it('creates a survey for a client without a project folder and filters the list by client', async () => {
    const acme = (await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'Acme' }).expect(201)).body;
    const beta = (await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'Beta' }).expect(201)).body;

    const a = (await http.post('/api/surveys').set(auth).send({ name: 'Acme wave 1', clientId: acme.id, category: 'B2C' }).expect(201))
      .body;
    const b = (await http.post('/api/surveys').set(auth).send({ name: 'Beta check', clientId: beta.id }).expect(201)).body;
    const n = (await http.post('/api/surveys').set(auth).send({ name: 'No client survey' }).expect(201)).body;

    // The project behind it carries the client and category.
    const detail = (await http.get(`/api/projects/${a.projectId}`).set(auth).expect(200)).body;
    expect(detail).toMatchObject({ name: 'Acme wave 1', client: 'Acme', clientId: acme.id, category: 'B2C' });

    const names = async (clientId?: string) =>
      (
        await http
          .get(`/api/surveys${clientId ? `?clientId=${clientId}` : ''}`)
          .set(auth)
          .expect(200)
      ).body.items.map((s: { name: string }) => s.name);
    expect(await names(acme.id)).toEqual(['Acme wave 1']);
    expect(await names(beta.id)).toEqual(['Beta check']);
    expect(await names('none')).toEqual(['No client survey']);
    expect((await names()).sort()).toEqual(['Acme wave 1', 'Beta check', 'No client survey']);
    const row = (await http.get(`/api/surveys?clientId=${acme.id}`).set(auth).expect(200)).body.items[0];
    expect(row).toMatchObject({ client: 'Acme', clientId: acme.id, category: 'B2C' });
    expect(n.id).toBeTruthy();
    expect(b.id).toBeTruthy();
  });

  it('refuses a client of another organization and leaves no empty project behind on errors', async () => {
    const theirs = (await http.post('/api/companies').set(other).send({ kind: 'CLIENT', name: 'Theirs' }).expect(201)).body;
    await http.post('/api/surveys').set(auth).send({ name: 'Nope', clientId: theirs.id }).expect(404);
    const before = (await http.get('/api/projects').set(auth).expect(200)).body.length;
    await http.post('/api/surveys').set(auth).send({ name: 'Bad template', template: 'no-such-template' }).expect(400);
    expect((await http.get('/api/projects').set(auth).expect(200)).body.length).toBe(before);
  });

  it('issue #144: a duplicate is a survey of its own and the list shows publish information', async () => {
    const acme = (await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: `Dup client` }).expect(201)).body;
    const src = (await http.post('/api/surveys').set(auth).send({ name: 'Dup source', clientId: acme.id, category: 'B2B' }).expect(201))
      .body;
    const definition = {
      schemaVersion: 1,
      title: 'Dup',
      pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'Age?', min: 0, max: 120 }] }],
    };
    await http.put(`/api/surveys/${src.id}/draft`).set(auth).send({ definition }).expect(200);
    await ensureLaunchCountry(http, src.id, auth);
    await http.post(`/api/surveys/${src.id}/publish`).set(auth).expect(201);
    const copy = (await http.post(`/api/surveys/${src.id}/duplicate`).set(auth).send({}).expect(201)).body;
    // Its own project record (own vendors, end links and tracking), same client and category.
    expect(copy.projectId).not.toBe(src.projectId);
    expect((await http.get(`/api/projects/${copy.projectId}`).set(auth).expect(200)).body).toMatchObject({
      name: 'Dup source (copy)',
      clientId: acme.id,
      category: 'B2B',
    });
    const rows = (await http.get(`/api/surveys?clientId=${acme.id}`).set(auth).expect(200)).body.items;
    const pub = rows.find((r: { id: string }) => r.id === src.id);
    expect(pub).toMatchObject({ published: true, liveVersion: 1 });
    expect(pub.lastPublishedAt).toBeTruthy();
    expect(rows.find((r: { id: string }) => r.id === copy.id)).toMatchObject({ published: false, liveVersion: null });
  });
});
