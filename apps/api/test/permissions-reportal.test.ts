/**
 * Issue #145: members with permission checkboxes (create, edit, publish, delete, export, reportal), and a
 * reportal link per survey that is public or for signed-in members who can see the survey.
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

const run = `prm${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let admin: Record<string, string>;

const definition = {
  schemaVersion: 1,
  title: 'Perm',
  pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'numeric', text: 'Age?', min: 0, max: 120 }] }],
};

async function login(email: string, password: string) {
  const r = await http.post('/api/auth/login').send({ email, password }).expect(200);
  return { Authorization: `Bearer ${r.body.token}` };
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Perm ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('permissions (issue #145 checkboxes, read as the ADR 0072 grid)', () => {
  it('still accepts the old checkboxes from older clients and limits a programmer to them', async () => {
    const email = `pat-${run}@test.zapx`;
    const made = (
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: 'Pat', email, password: 'member-password-1', role: 'PROGRAMMER', permissions: ['survey.edit'] })
        .expect(201)
    ).body;
    // "Edit surveys" alone: surveys view + edit, no publish, delete, downloads or reportal sharing.
    expect(made.access).toMatchObject({
      surveys: ['view', 'edit'],
      launch: [],
      exports: [],
      reportal: ['view'],
      companies: ['view', 'edit', 'delete'],
    });
    expect(made.permissions).toBeUndefined();
    const pat = await login(email, 'member-password-1');
    expect((await http.get('/api/auth/me').set(pat).expect(200)).body.permissions).toEqual(['survey.create', 'survey.edit']);

    // Adding a survey is editing now; publishing, archiving, deleting and reportal sharing are refused.
    const s = (await http.post('/api/surveys').set(pat).send({ name: 'Perm survey' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(pat).send({ definition }).expect(200);
    const refused = await http.post(`/api/surveys/${s.id}/publish`).set(pat).expect(403);
    expect(refused.body).toMatchObject({ code: 'PERMISSION_DENIED', option: 'launch', action: 'edit' });
    await http.post(`/api/surveys/${s.id}/archive`).set(pat).expect(403);
    // ADR 0078: restore and permanent delete are for admins only, even with the member's own password.
    await http.post(`/api/surveys/${s.id}/restore`).set(pat).send({ currentPassword: 'member-password-1' }).expect(403);
    await http.delete(`/api/surveys/${s.id}/permanent`).set(pat).send({ currentPassword: 'member-password-1' }).expect(403);
    await http.delete(`/api/surveys/${s.id}`).set(pat).expect(403);
    await http.put(`/api/surveys/${s.id}/reportal`).set(pat).send({ enabled: true }).expect(403);
    await http.get(`/api/surveys/${s.id}`).set(pat).expect(200);

    // Ticking every old box again stores full access (null); a role change to interviewer clears the grid.
    const all = ['survey.create', 'survey.edit', 'survey.publish', 'survey.delete', 'data.export', 'reportal.manage'];
    expect((await http.patch(`/api/users/${made.id}`).set(admin).send({ permissions: all }).expect(200)).body.access).toBeNull();
    await ensureLaunchCountry(http, s.id, pat);
    await http.post(`/api/surveys/${s.id}/publish`).set(pat).expect(201);
    await http
      .patch(`/api/users/${made.id}`)
      .set(admin)
      .send({ permissions: ['survey.create'] })
      .expect(200);
    await http.put(`/api/surveys/${s.id}/draft`).set(pat).send({ definition }).expect(403);
    expect(
      (
        await http
          .patch(`/api/users/${made.id}`)
          .set(admin)
          .send({ role: 'INTERVIEWER', currentPassword: 'correct-horse-battery' })
          .expect(200)
      ).body.access,
    ).toBeNull();
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: 'Bad', email: `bad-${run}@test.zapx`, password: 'member-password-1', role: 'PROGRAMMER', permissions: ['nope'] })
      .expect(400);
    // Administrators have every permission.
    expect((await http.get('/api/auth/me').set(admin).expect(200)).body.permissions).toEqual(all);
  });
});

describe('reportal link (issue #145)', () => {
  it('shares a survey status report publicly or with signed-in members only', async () => {
    const s = (await http.post('/api/surveys').set(admin).send({ name: 'Report survey', title: 'Acme panel' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(admin).send({ definition }).expect(200);
    await ensureLaunchCountry(http, s.id, admin);
    await http.post(`/api/surveys/${s.id}/publish`).set(admin).expect(201);
    await http.put(`/api/surveys/${s.id}/target`).set(admin).send({ targetCompletes: 50 }).expect(200);
    expect((await http.get(`/api/surveys/${s.id}/reportal`).set(admin).expect(200)).body).toMatchObject({ enabled: false, url: null });

    const on = (await http.put(`/api/surveys/${s.id}/reportal`).set(admin).send({ enabled: true, mode: 'PUBLIC' }).expect(200)).body;
    expect(on).toMatchObject({ enabled: true, mode: 'PUBLIC' });
    const token = String(on.url).split('/reportal/')[1]!;
    expect(token.length).toBeGreaterThan(20);
    const report = (await http.get(`/api/public/reportal/${token}`).expect(200)).body;
    expect(report.survey).toMatchObject({ name: 'Report survey', title: 'Acme panel', status: 'LIVE', published: true, liveVersion: 1 });
    expect(report).toMatchObject({ target: 50, progress: 0, counts: { started: 0, completes: 0 } });
    expect(report.daily).toHaveLength(14);

    // Members only: the public address asks for sign-in; a member of the organization sees it; others do not.
    await http.put(`/api/surveys/${s.id}/reportal`).set(admin).send({ enabled: true, mode: 'MEMBERS' }).expect(200);
    expect((await http.get(`/api/public/reportal/${token}`).expect(401)).body.code).toBe('REPORTAL_SIGN_IN');
    await http.get(`/api/reportal/${token}`).expect(401);
    expect((await http.get(`/api/reportal/${token}`).set(admin).expect(200)).body.survey.name).toBe('Report survey');
    const stranger = await http
      .post('/api/auth/register')
      .send({ organization: `Other ${run}`, name: 'Other', email: `other-${run}@test.zapx`, password: 'correct-horse-battery' })
      .expect(201);
    await http
      .get(`/api/reportal/${token}`)
      .set({ Authorization: `Bearer ${stranger.body.token}` })
      .expect(404);

    // A new link retires the old one; switching off retires it too.
    const fresh = (
      await http.put(`/api/surveys/${s.id}/reportal`).set(admin).send({ enabled: true, mode: 'PUBLIC', newLink: true }).expect(200)
    ).body;
    expect(fresh.url).not.toBe(on.url);
    await http.get(`/api/public/reportal/${token}`).expect(404);
    await http.put(`/api/surveys/${s.id}/reportal`).set(admin).send({ enabled: false }).expect(200);
    await http.get(`/api/public/reportal/${String(fresh.url).split('/reportal/')[1]}`).expect(404);
  });
});
