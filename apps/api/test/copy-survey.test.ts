/**
 * Copy survey (Kunal, 2026-12-26): a copy keeps the common survey design (every page, question, logic, quota,
 * welcome page, theme and languages) and leaves out everything about sample and launch.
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

const run = `cp${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

const definition = {
  schemaVersion: 1,
  title: 'Coffee study',
  welcome: 'Thank you for taking part.',
  intro: { enabled: true, title: 'Before you begin', instructions: '- About 5 minutes.', startLabel: 'Start' },
  thankYou: 'Thanks!',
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
    { id: 'P2', condition: 'Q1 == 1', questions: [{ type: 'open', id: 'Q2', text: 'Why?' }] },
  ],
  quotas: [{ id: 'QT_YES', label: 'Coffee drinkers', condition: 'Q1 == 1', target: 50 }],
  settings: {
    allowBack: true,
    showProgress: false,
    capi: { gps: 'required', audio: 'consent', geofences: [{ label: 'Mall', lat: 51.5, lon: -0.12, radiusM: 500 }] },
  },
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

describe('Copy survey (design only)', () => {
  it('copies pages, logic, welcome page and theme, without sample, launch type or publishing', async () => {
    const src = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Coffee' }).expect(201)).body;
    await http.put(`/api/surveys/${src.id}/draft`).set(auth).send({ definition }).expect(200);
    const v = (await http.get(`/api/surveys/${src.id}/draft`).set(auth).expect(200)).body.version;
    const presentation = { ...v.presentation, theme: { ...v.presentation.theme, accent: '#7c3aed' } };
    await http
      .put(`/api/surveys/${src.id}/draft/presentation`)
      .set(auth)
      .send({ presentation, expectedUpdatedAt: v.updatedAt })
      .expect(200);
    await ensureLaunchCountry(http, src.id, auth);
    await http.post(`/api/surveys/${src.id}/publish`).set(auth).expect(201);
    // Sample and launch settings on the source.
    await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Panel', code: 'PNL' }).expect(201);
    await http.put(`/api/surveys/${src.id}/target`).set(auth).send({ targetCompletes: 300 }).expect(200);
    await http.put(`/api/surveys/${src.id}/phone`).set(auth).send({ enabled: true }).expect(200);
    await http.put(`/api/surveys/${src.id}/access`).set(auth).send({ password: 'secret-pass', responseLimit: 10 }).expect(200);

    const copy = (await http.post(`/api/surveys/${src.id}/duplicate`).set(auth).send({ name: 'Coffee wave 2' }).expect(201)).body;
    expect(copy).toMatchObject({ name: 'Coffee wave 2', status: 'DRAFT' });

    const detail = (await http.get(`/api/surveys/${copy.id}`).set(auth).expect(200)).body;
    expect(detail.liveVersionId ?? null).toBeNull();
    expect(detail.targetCompletes ?? null).toBeNull();
    expect(detail.phoneAppAt ?? null).toBeNull();
    const draft = (await http.get(`/api/surveys/${copy.id}/draft`).set(auth).expect(200)).body.version;
    const def = draft.definition;
    expect(def.pages.map((p: { id: string }) => p.id)).toEqual(['P1', 'P2']);
    expect(def.pages[1].condition).toBe('Q1 == 1');
    expect(def.quotas).toEqual(definition.quotas);
    expect(def.intro).toMatchObject(definition.intro);
    expect(def.welcome).toBe(definition.welcome);
    expect(def.thankYou).toBe('Thanks!');
    expect(def.settings).toMatchObject({ allowBack: true, showProgress: false });
    // Face-to-face (CAPI) launch settings go back to the defaults.
    expect(def.settings.capi ?? { gps: 'off', geofences: [] }).toMatchObject({ gps: 'off', geofences: [] });
    expect(draft.presentation.theme.accent).toBe('#7c3aed');

    // No vendors, no phone app, no responses, and an open link without the source's password or limit.
    const vendors = (await http.get(`/api/projects/${copy.projectId}/vendors`).set(auth).expect(200)).body;
    expect(vendors).toEqual([]);
    expect((await http.get(`/api/surveys/${copy.id}/phone`).set(auth).expect(200)).body).toMatchObject({ inPhoneApp: false });
    const access = (await http.get(`/api/surveys/${copy.id}/links`).set(auth).expect(200)).body;
    expect(access.publicUrl).not.toContain(src.id);
    expect(access.access).toMatchObject({ open: true, hasPassword: false, responseLimit: null });
    const list = (
      await http
        .get(`/api/surveys?q=${encodeURIComponent('Coffee wave 2')}`)
        .set(auth)
        .expect(200)
    ).body;
    expect(list.items[0]).toMatchObject({ id: copy.id, published: false });
    expect(list.items[0].completes ?? 0).toBe(0);
  });
});
