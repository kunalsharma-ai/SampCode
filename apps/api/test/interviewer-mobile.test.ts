/**
 * Interviewer mobile app (ADR 0082): surveys are assigned to interviewers (Users & permissions or the
 * survey's Interviewers tab); the interviewer's app lists only those; an interview starts with or
 * without a voice recording, runs in the online runtime, and the recording is kept with the response.
 * Every new respondent's device telemetry is kept readable for the response list and the export.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { buildTelemetry, parseUserAgent } from '../src/interview/telemetry';
import { ensureLaunchCountry } from './support/launch-country';

const demo = JSON.parse(readFileSync(join(__dirname, '../../../docs/examples/demo-screener.json'), 'utf8'));
const run = `im${Date.now().toString(36)}`;
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.39 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
/** The start of an M4A file (what the phone's recorder writes), then audio bytes. */
const M4A = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypM4A '), Buffer.alloc(3000, 7)]);

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let programmer: Record<string, string>;
let projectId: string;

async function member(name: string, role: string, extra: Record<string, unknown> = {}) {
  const email = `${name}-${run}@test.zapx`;
  const body = (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name, email, password: 'member-password-1', role, ...extra })
      .expect(201)
  ).body;
  const token = (await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200)).body.token;
  return { id: body.id as string, body, headers: { Authorization: `Bearer ${token}` } };
}
async function survey(name: string, publish = true) {
  const id = (await http.post(`/api/projects/${projectId}/surveys`).set(admin).send({ name }).expect(201)).body.id as string;
  await http.put(`/api/surveys/${id}/draft`).set(admin).send({ definition: demo }).expect(200);
  if (publish) {
    await ensureLaunchCountry(http, id, admin);
    await http.post(`/api/surveys/${id}/publish`).set(admin).expect(201);
  }
  return id;
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' });
  admin = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (await http.post('/api/projects').set(admin).send({ name: 'Field study' }).expect(201)).body.id;
  programmer = (await member('pat', 'PROGRAMMER')).headers;
});

afterAll(async () => {
  await app?.close();
});

describe('device telemetry', () => {
  it('reads system, browser and model from user agents and hints', () => {
    expect(parseUserAgent(ANDROID)).toEqual({
      os: 'Android',
      osVersion: '14',
      browser: 'Chrome',
      browserVersion: '131',
      model: 'SM-S918B',
    });
    expect(parseUserAgent(IPHONE)).toMatchObject({
      os: 'iOS',
      osVersion: '17.5',
      browser: 'Safari',
      browserVersion: '17',
      model: 'iPhone',
    });
    expect(parseUserAgent(WINDOWS)).toMatchObject({ os: 'Windows', osVersion: '10/11', browser: 'Edge', browserVersion: '131' });
    expect(buildTelemetry(WINDOWS, 'desktop', { screen: '1920x1080x24' }, { platformVersion: '15.0.0' })).toMatchObject({
      os: 'Windows',
      osVersion: '11',
      screen: '1920x1080',
    });
    expect(parseUserAgent(undefined)).toMatchObject({ os: 'Unknown', browser: 'Unknown' });
  });

  it('keeps the telemetry of a new respondent on the open link and exports it', async () => {
    const id = await survey('Telemetry survey');
    const started = (
      await http
        .post(`/api/public/s/${id}/start`)
        .set({ 'User-Agent': ANDROID })
        .send({
          query: {},
          client: {
            touch: true,
            screenShortSide: 412,
            traits: { screen: '412x915x24', tz: 'Asia/Kolkata', langs: 'en-IN', platform: 'Linux armv8l', cores: 8, memory: 8, touch: 5 },
            telemetry: { viewport: '412x780', pixelRatio: 2.625, connection: '4g', model: 'SM-S918B', platformVersion: '14.0.0' },
          },
        })
        .expect(200)
    ).body;
    expect(started.state).toBe('in_progress');
    const r = await prisma.response.findFirstOrThrow({ where: { surveyId: id } });
    expect(r.telemetry).toEqual({
      device: 'mobile',
      os: 'Android',
      osVersion: '14',
      browser: 'Chrome',
      browserVersion: '131',
      model: 'SM-S918B',
      screen: '412x915',
      viewport: '412x780',
      pixelRatio: 2.63,
      languages: 'en-IN',
      timeZone: 'Asia/Kolkata',
      touchPoints: 5,
      cores: 8,
      memoryGb: 8,
      connection: '4g',
    });
    // Junk hints are refused without failing the start.
    await http
      .post(`/api/public/s/${id}/start`)
      .set({ 'User-Agent': IPHONE })
      .send({ query: {}, client: { telemetry: { viewport: 'x'.repeat(500) } } })
      .expect(200);

    const list = (await http.get(`/api/surveys/${id}/responses`).set(admin).expect(200)).body;
    expect(list.find((x: { id: string }) => x.id === r.id).telemetry).toMatchObject({ os: 'Android', model: 'SM-S918B' });
    const csv = (await http.get(`/api/surveys/${id}/export?format=csv`).set(admin).expect(200)).text;
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    const cols = head!.split(',');
    const row = lines.find((l) => l.startsWith(r.id))!.split(',');
    expect(row[cols.indexOf('device_os')]).toBe('Android');
    expect(row[cols.indexOf('device_model')]).toBe('SM-S918B');
    expect(row[cols.indexOf('device_time_zone')]).toBe('Asia/Kolkata');
    expect(row[cols.indexOf('device_connection')]).toBe('4g');
  });
});

describe('interviewer mobile app', () => {
  it('assigns surveys to interviewers on Users & permissions and lists only those in the app', async () => {
    const a = await survey('Assigned A');
    const b = await survey('Assigned B');
    const other = await survey('Not assigned');
    const draft = await survey('Draft only', false);
    const ana = await member('ana', 'INTERVIEWER', { surveyIds: [a, draft] });
    expect(ana.body.surveyIds).toEqual([a, draft]);
    const list = (await http.get('/api/users').set(admin).expect(200)).body;
    expect(list.find((m: { id: string }) => m.id === ana.id).surveyIds.sort()).toEqual([a, draft].sort());

    // Replace the list: B added, the draft taken away.
    const patched = (
      await http
        .patch(`/api/users/${ana.id}`)
        .set(admin)
        .send({ surveyIds: [a, b] })
        .expect(200)
    ).body;
    expect(patched.surveyIds).toEqual([a, b]);
    expect((await prisma.capiAssignment.findFirstOrThrow({ where: { surveyId: draft, interviewerId: ana.id } })).active).toBe(false);
    await http
      .patch(`/api/users/${ana.id}`)
      .set(admin)
      .send({ surveyIds: ['nope'] })
      .expect(400);
    // Programmers cannot be given a survey list here.
    const pat = (await http.get('/api/users').set(admin).expect(200)).body.find((m: { role: string }) => m.role === 'PROGRAMMER');
    await http
      .patch(`/api/users/${pat.id}`)
      .set(admin)
      .send({ surveyIds: [a] })
      .expect(400);

    // A programmer can also assign from the survey's Interviewers tab.
    await http.post(`/api/surveys/${other}/capi/assignments`).set(programmer).send({ interviewerId: ana.id, target: 5 }).expect(201);

    const mine = (await http.get('/api/capi/mobile/surveys').set(ana.headers).expect(200)).body;
    expect(mine.map((s: { id: string }) => s.id).sort()).toEqual([a, b, other].sort());
    expect(mine.find((s: { id: string }) => s.id === other)).toMatchObject({
      name: 'Not assigned',
      projectName: 'Field study',
      live: true,
      launch: 'online',
      target: 5,
      completes: 0,
      interviews: 0,
    });
    expect(mine[0].consentText).toMatch(/record/i);
    // Only interviewers use these routes.
    await http.get('/api/capi/mobile/surveys').set(admin).expect(403);
  });

  it('starts a recorded interview on the phone, runs the online survey and keeps the recording', async () => {
    const id = await survey('Recorded on phone');
    const ana = await member('ana2', 'INTERVIEWER', { surveyIds: [id] });
    const bob = await member('bob2', 'INTERVIEWER');

    await http.post(`/api/capi/mobile/surveys/${id}/interviews`).set(bob.headers).send({ record: true }).expect(404);
    await http.post(`/api/capi/mobile/surveys/${id}/interviews`).set(ana.headers).send({}).expect(400);
    const started = (
      await http
        .post(`/api/capi/mobile/surveys/${id}/interviews`)
        .set({ ...ana.headers, 'User-Agent': 'okhttp/4.12.0' })
        .send({
          record: true,
          respondent: 'Meera',
          device: {
            app: 'SampCode 1.0.0',
            os: 'Android',
            osVersion: '14',
            model: 'Samsung SM-S918B',
            screen: '412x915',
            timeZone: 'Asia/Kolkata',
          },
        })
        .expect(200)
    ).body;
    expect(started).toMatchObject({ record: true });
    expect(started.uid).toMatch(/^M-/);
    expect(started.runtimeUrl).toMatch(/\/r\/[A-Za-z0-9_-]+$/);
    const token = started.runtimeUrl.split('/r/')[1];

    // The survey runs exactly as online: the runtime serves the first page for the session.
    expect((await http.get(`/api/public/r/${token}`).expect(200)).body.state).toBe('in_progress');

    const r = await prisma.response.findUniqueOrThrow({ where: { id: started.responseId } });
    expect(r).toMatchObject({ mode: 'CAPI', interviewerId: ana.id, device: 'mobile', location: { audio: 'recorded' } });
    expect(r.telemetry).toMatchObject({
      os: 'Android',
      osVersion: '14',
      model: 'Samsung SM-S918B',
      app: 'SampCode 1.0.0',
      timeZone: 'Asia/Kolkata',
    });

    // The recording: only the interviewer's own interview, only audio.
    await http
      .post(`/api/capi/mobile/interviews/${started.responseId}/recording`)
      .set(bob.headers)
      .attach('file', M4A, 'a.m4a')
      .expect(403);
    await http
      .post(`/api/capi/mobile/interviews/${started.responseId}/recording`)
      .set(ana.headers)
      .attach('file', Buffer.from('not audio at all'), 'a.m4a')
      .expect(400);
    const up = (
      await http
        .post(`/api/capi/mobile/interviews/${started.responseId}/recording`)
        .set(ana.headers)
        .attach('file', M4A, 'a.m4a')
        .expect(200)
    ).body;
    // A retried upload answers the same recording.
    const again = (
      await http
        .post(`/api/capi/mobile/interviews/${started.responseId}/recording`)
        .set(ana.headers)
        .attach('file', M4A, 'a.m4a')
        .expect(200)
    ).body;
    expect(again.id).toBe(up.id);

    const mine = (await http.get(`/api/capi/mobile/surveys/${id}/interviews`).set(ana.headers).expect(200)).body;
    expect(mine[0]).toMatchObject({ id: started.responseId, respondent: 'Meera', status: 'IN_PROGRESS', recording: 'saved' });

    // Studio: the response list plays the recording and shows the interviewer.
    const responses = (await http.get(`/api/surveys/${id}/responses`).set(admin).expect(200)).body;
    const row = responses.find((x: { id: string }) => x.id === started.responseId);
    expect(row).toMatchObject({ mode: 'CAPI', interviewer: { name: 'ana2' } });
    expect(row.recordings).toEqual([expect.objectContaining({ id: up.id, contentType: 'audio/mp4' })]);

    // Without recording: nothing to upload, marked declined.
    const plain = (await http.post(`/api/capi/mobile/surveys/${id}/interviews`).set(ana.headers).send({ record: false }).expect(200)).body;
    expect((await prisma.response.findUniqueOrThrow({ where: { id: plain.responseId } })).location).toEqual({ audio: 'declined' });

    // Unassigned or on hold: no new interviews.
    await http.patch(`/api/users/${ana.id}`).set(admin).send({ surveyIds: [] }).expect(200);
    await http.post(`/api/capi/mobile/surveys/${id}/interviews`).set(ana.headers).send({ record: false }).expect(404);
    expect((await http.get('/api/capi/mobile/surveys').set(ana.headers).expect(200)).body).toEqual([]);
  });
});
