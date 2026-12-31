/**
 * Eye tracking and face coding as security checks (Kunal, 2026-12-31, ADR 0088): set at the same levels as
 * the other checks, respondents give consent first (declining or no camera ends politely, nothing kept),
 * the device sends only counts, and the super admin turns them on or off per plan.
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
import { cameraFrame, summarizeFrames, type CameraFrame } from '@zapx/quality-core';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { PlanCatalogService } from '../src/super-admin/plan-catalog.service';
import { ensureLaunchCountry } from './support/launch-country';

const run = `cam${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let surveyId: string;
let tenantId: string;
let alphaId: string;

const definition = {
  schemaVersion: 1,
  title: 'Camera study',
  language: 'en',
  pages: [
    { id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'First?', required: false }] },
    { id: 'P2', questions: [{ type: 'open', id: 'Q2', text: 'Second?', required: false }] },
  ],
};

const browser = {
  automation: false,
  cookies: true,
  traits: { screen: '1920x1080x24', tz: 'Europe/Berlin', langs: 'en', platform: 'Linux' },
};
let n = 0;
const uid = () => `U${run}${++n}`;

const look = (over: Partial<Parameters<typeof cameraFrame>[0]> = {}) =>
  cameraFrame({ faces: 1, blend: { mouthSmileLeft: 0.4, mouthSmileRight: 0.4 }, nose: { x: 0.5, y: 0.5 }, yaw: 0, ...over });
const blink = () => cameraFrame({ faces: 1, blend: { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 }, nose: { x: 0.5, y: 0.5 } });
const frames = (k: number, f: () => CameraFrame) => Array.from({ length: k }, f);
/** A real person looking at the screen who blinks once. */
const person = () => summarizeFrames([...frames(20, () => look()), blink(), look()]);

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  const projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Camera' }).expect(201)).body.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  alphaId = (await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Alpha', code: 'ALPHA' }).expect(201)).body.id;
  tenantId = (await app.get(PrismaService).survey.findUniqueOrThrow({ where: { id: surveyId }, select: { tenantId: true } })).tenantId;
});

afterAll(async () => {
  await app?.close();
});

async function start(query: Record<string, string>, extra: Record<string, unknown> = {}) {
  return (
    await http
      .post(`/api/public/s/${surveyId}/start`)
      .send({ query, client: browser, ...extra })
      .expect(200)
  ).body;
}
const setSurvey = (layer: Record<string, boolean | null>) => http.put(`/api/surveys/${surveyId}/security`).set(auth).send(layer);

describe('Camera checks in the security list', () => {
  it('are listed with the other checks, off by default, at every level', async () => {
    const org = (await http.get('/api/organization/security').set(auth).expect(200)).body;
    const keys = org.checks.map((c: { key: string }) => c.key);
    expect(keys).toEqual(expect.arrayContaining(['eyeTracking', 'faceCoding']));
    expect(org.unavailable.eyeTracking).toBeUndefined();
    expect(org.setupLinks.faceCoding.href).toBe('/settings/plan');
    await http.put('/api/organization/security').set(auth).send({ eyeTracking: true }).expect(200);
    await http.put(`/api/vendors/${alphaId}/security`).set(auth).send({ eyeTracking: false }).expect(200);
    const s = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
    expect(s.effective.eyeTracking).toMatchObject({ on: true, from: 'organization' });
    expect(s.effective.faceCoding).toMatchObject({ on: false, from: 'default' });
    // The vendor override wins: no camera step for that vendor.
    expect((await start({ vid: 'ALPHA', uid: uid() })).state).toBe('in_progress');
    await http.put('/api/organization/security').set(auth).send({}).expect(200);
    await http.put(`/api/vendors/${alphaId}/security`).set(auth).send({}).expect(200);
  });
});

describe('Respondent consent', () => {
  it('asks first, with what is kept and the privacy note', async () => {
    await setSurvey({ eyeTracking: true, faceCoding: true }).expect(200);
    const c = await start({ vid: 'ALPHA', uid: uid() });
    expect(c).toMatchObject({ state: 'camera', checks: ['eyeTracking', 'faceCoding'] });
    expect(c.text.privacy).toMatch(/never recorded, stored or sent/);
    expect(c.text.decline).toMatch(/No thanks/);
  });

  it('declining ends politely as a security reject, with nothing from the camera kept', async () => {
    const id = uid();
    const c = await start({ vid: 'ALPHA', uid: id });
    const r = await start({ vid: 'ALPHA', uid: id }, { camera: { token: c.challenge, consent: false } });
    expect(r).toMatchObject({ state: 'finished', status: 'security_reject' });
    expect(r.message).toMatch(/needs the camera check/);
    const saved = await app.get(PrismaService).response.findMany({ where: { surveyId, uid: id } });
    expect(saved.every((x) => !x.camera)).toBe(true);
  });

  it('a camera that cannot be used ends politely too', async () => {
    const id = uid();
    const c = await start({ vid: 'ALPHA', uid: id });
    const r = await start({ vid: 'ALPHA', uid: id }, { camera: { token: c.challenge, consent: true, unavailable: true } });
    expect(r).toMatchObject({ state: 'finished', status: 'security_reject' });
    expect(r.message).toMatch(/could not be completed/);
  });

  it('a challenge for another respondent, or a made-up one, asks again', async () => {
    const c = await start({ vid: 'ALPHA', uid: uid() });
    const other = await start({ vid: 'ALPHA', uid: uid() }, { camera: { token: c.challenge, consent: true, summary: person() } });
    expect(other.state).toBe('camera');
    const fake = await start({ vid: 'ALPHA', uid: uid() }, { camera: { token: 'eyeTracking+faceCoding.9999999999999.x', consent: true } });
    expect(fake.state).toBe('camera');
  });

  it('a photo (no blink, no movement), nobody, or two people are turned away by face coding', async () => {
    for (const summary of [
      summarizeFrames(frames(22, () => look())),
      summarizeFrames(frames(22, () => cameraFrame({ faces: 0 }))),
      summarizeFrames(frames(22, () => cameraFrame({ faces: 2 }))),
    ]) {
      const id = uid();
      const c = await start({ vid: 'ALPHA', uid: id });
      const r = await start({ vid: 'ALPHA', uid: id }, { camera: { token: c.challenge, consent: true, summary } });
      expect(r).toMatchObject({ state: 'finished', status: 'security_reject' });
    }
    const audit = (await http.get('/api/audit?action=interview.&take=200').set(auth).expect(200)).body;
    const reasons = ((audit.items ?? audit) as Array<{ data: { reason?: string } }>).map((x) => x.data.reason ?? '');
    for (const why of ['security_face_not_live', 'security_face_none', 'security_face_many', 'security_camera_declined'])
      expect(reasons).toContain(why);
  });

  it('looking away is turned away by eye tracking', async () => {
    const id = uid();
    const c = await start({ vid: 'ALPHA', uid: id });
    const away = summarizeFrames([...frames(20, () => look({ yaw: 0.9 })), blink()]);
    const r = await start({ vid: 'ALPHA', uid: id }, { camera: { token: c.challenge, consent: true, summary: away } });
    expect(r).toMatchObject({ state: 'finished', status: 'security_reject' });
  });
});

describe('With consent', () => {
  it('keeps only counts: the entry check, then each page; exports get camera columns', async () => {
    const id = uid();
    const c = await start({ vid: 'ALPHA', uid: id });
    const s = await start({ vid: 'ALPHA', uid: id }, { camera: { token: c.challenge, consent: true, summary: person() } });
    expect(s).toMatchObject({ state: 'in_progress', camera: { checks: ['eyeTracking', 'faceCoding'] } });
    const prisma = app.get(PrismaService);
    let row = await prisma.response.findFirstOrThrow({ where: { surveyId, uid: id } });
    expect(row.camera).toMatchObject({ consent: true, checks: ['eyeTracking', 'faceCoding'], entry: { frames: 22, blinks: 1 }, pages: {} });

    const page1 = summarizeFrames([...frames(8, () => look()), ...frames(2, () => look({ yaw: 0.9 }))]);
    const p2 = await http
      .post(`/api/public/r/${s.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: 'a' }, signals: { interactions: 3, camera: page1 } })
      .expect(200);
    expect(p2.body).toMatchObject({ state: 'in_progress', page: { id: 'P2' } });
    // A summary that does not add up is ignored, the page still goes through.
    await http
      .post(`/api/public/r/${s.token}/answers`)
      .send({ pageId: 'P2', answers: { Q2: 'b' }, signals: { interactions: 3, camera: { ...page1, looking: 999 } } })
      .expect(200);
    row = await prisma.response.findFirstOrThrow({ where: { surveyId, uid: id } });
    expect(row.status).toBe('COMPLETE');
    expect((row.camera as { pages: Record<string, unknown> }).pages).toEqual({ P1: page1 });

    const csv = (await http.get(`/api/surveys/${surveyId}/export?format=csv`).set(auth).expect(200)).text;
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    const cols = head!.split(',');
    expect(cols).toEqual(expect.arrayContaining(['camera_consent', 'eye_attention_pct', 'face_one_person_pct', 'face_smile']));
    const line = lines.find((l) => l.includes(id))!.split(',');
    expect(line[cols.indexOf('eye_attention_pct')]).toBe('80');
    expect(line[cols.indexOf('face_one_person_pct')]).toBe('100');
  });

  it('test links never get the camera step', async () => {
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const alpha = links.live.find((l: { code: string }) => l.code === 'ALPHA');
    const test = new URL(alpha.testTemplate + 'T-1');
    expect((await start(Object.fromEntries(test.searchParams))).state).toBe('in_progress');
  });
});

describe('Plan', () => {
  it('without Camera checks in the plan: greyed out, cannot be turned on, a saved On does not run', async () => {
    const prisma = app.get(PrismaService);
    await prisma.tenant.update({ where: { id: tenantId }, data: { featureOverrides: { web: { camera_checks: false } } } });
    try {
      const s = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
      expect(s.unavailable.eyeTracking).toMatch(/plan/);
      expect(s.effective.eyeTracking).toMatchObject({ on: false, wanted: true });
      expect((await start({ vid: 'ALPHA', uid: uid() })).state).toBe('in_progress');
      await setSurvey({}).expect(200);
      const refused = await setSurvey({ faceCoding: true });
      expect(refused.status).toBe(422);
      expect(refused.body.message).toMatch(/Face coding cannot be turned on yet/);
    } finally {
      await prisma.tenant.update({ where: { id: tenantId }, data: { featureOverrides: {} } });
      await setSurvey({}).expect(200);
    }
  });

  it('plans saved before Camera checks existed get it once; a plan changed later keeps the super admin choice', async () => {
    const prisma = app.get(PrismaService);
    const old = `old-${run}`;
    const later = `new-${run}`;
    await prisma.subscriptionPlan.create({
      data: { code: old, name: 'Old', webFeatures: ['dashboard'], updatedAt: new Date('2026-12-01') },
    });
    await prisma.subscriptionPlan.create({ data: { code: later, name: 'New', webFeatures: ['dashboard'] } });
    try {
      await app.get(PlanCatalogService).ensureDefaults();
      const [a, b] = await Promise.all([
        prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: old } }),
        prisma.subscriptionPlan.findUniqueOrThrow({ where: { code: later } }),
      ]);
      expect(a.webFeatures).toEqual(['dashboard', 'camera_checks']);
      expect(b.webFeatures).toEqual(['dashboard']);
    } finally {
      await prisma.subscriptionPlan.deleteMany({ where: { code: { in: [old, later] } } });
    }
  });
});
