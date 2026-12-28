/**
 * The phone app (ADR 0059): a published survey is added to the phone app (Fieldwork > Calls) with
 * call recording; interviewers start calls in the app with typed-in details; the calls go through
 * the dialer, the recording is kept with the response, and the studio lists calls with status and
 * recordings per survey. Phone-app calls are never offered from the call-list queue.
 */
import { vi } from 'vitest';

const PORT = 5296;
vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.TWILIO_API_BASE = 'http://127.0.0.1:5296';
});

import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { TelephonyService, TwilioProvider, twilioSignature } from '../src/cati/telephony.service';
import { clearIntegrations, saveIntegration } from './support/integrations';
import { ensureLaunchCountry } from './support/launch-country';

const demo = JSON.parse(readFileSync(join(__dirname, '../../../docs/examples/demo-screener.json'), 'utf8'));
const run = `ph${Date.now().toString(36)}`;
const SID = `AC${'2'.repeat(32)}`;
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(2000, 5)]);

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let telephony: TelephonyService;
let admin: Record<string, string>;
let ana: Record<string, string>;
let bob: Record<string, string>;
let anaId: string;
let projectId: string;
let twilio: Server;

async function user(name: string, role: string) {
  const email = `${name}-${run}@test.zapx`;
  const id = (await http.post('/api/users').set(admin).send({ name, email, password: 'member-password-1', role }).expect(201)).body.id;
  const token = (await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200)).body.token;
  return { id, headers: { Authorization: `Bearer ${token}` } };
}
async function survey(name: string, publish = true) {
  const id = (await http.post(`/api/projects/${projectId}/surveys`).set(admin).send({ name }).expect(201)).body.id as string;
  await http.put(`/api/surveys/${id}/draft`).set(admin).send({ definition: demo }).expect(200);
  if (publish) {
    await ensureLaunchCountry(http, id, admin);
    await http.post(`/api/surveys/${id}/publish`).set(admin).expect(201);
  }
  await http.post(`/api/surveys/${id}/capi/assignments`).set(admin).send({ interviewerId: anaId }).expect(201);
  return id;
}
function hook(name: string, dialId: string, params: Record<string, string>) {
  const path = `/telephony/twilio/${name}?d=${encodeURIComponent(dialId)}`;
  const sig = twilioSignature('test-auth-token', `https://zapx.test/api${path}`, params);
  return http.post(`/api${path}`).set('X-Twilio-Signature', sig).type('form').send(params);
}
async function until<T>(f: () => Promise<T>, ok: (v: T) => boolean) {
  for (let i = 0; i < 50; i++) {
    const v = await f();
    if (ok(v)) return v;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('timed out');
}

beforeAll(async () => {
  twilio = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const path = req.url ?? '';
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST' && path === `/2010-04-01/Accounts/${SID}/Calls.json`)
        return res.end(JSON.stringify({ sid: `CA${randomBytes(16).toString('hex')}`, status: 'queued' }));
      if (req.method === 'GET' && /\/Recordings\/RE[0-9a-f]{32}\.mp3$/.test(path)) {
        res.setHeader('Content-Type', 'audio/mpeg');
        return res.end(MP3);
      }
      if (req.method === 'DELETE') {
        res.statusCode = 204;
        return res.end();
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise<void>((r) => twilio.listen(PORT, '127.0.0.1', r));
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  telephony = app.get(TelephonyService);
  await saveIntegration(prisma, 'twilio', {
    accountSid: SID,
    authToken: 'test-auth-token',
    callerId: '+442070000000',
    webhookBase: 'https://zapx.test/api',
  });
  telephony.useProvider(new TwilioProvider(SID, 'test-auth-token', `http://127.0.0.1:${PORT}`));
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' });
  admin = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (await http.post('/api/projects').set(admin).send({ name: 'Phone app study' }).expect(201)).body.id;
  const a = await user('ana', 'INTERVIEWER');
  anaId = a.id;
  ana = a.headers;
  bob = (await user('bob', 'INTERVIEWER')).headers;
});

afterAll(async () => {
  if (prisma) await clearIntegrations(prisma, 'twilio');
  await app?.close();
  await new Promise((r) => twilio?.close(r));
});

describe('phone app', () => {
  it('adds only published surveys, sets call recording, and takes surveys out again', async () => {
    const draft = await survey('Not yet published', false);
    expect((await http.get(`/api/surveys/${draft}/phone`).set(admin).expect(200)).body).toMatchObject({
      published: false,
      inPhoneApp: false,
      recordCalls: false,
      dialerAvailable: true,
    });
    await http.put(`/api/surveys/${draft}/phone`).set(admin).send({ enabled: true }).expect(409);
    await http.put(`/api/surveys/${draft}/phone`).set(admin).send({}).expect(400);

    const id = await survey('Recording option');
    await http.put(`/api/surveys/${id}/phone`).set(ana).send({ enabled: true }).expect(403);
    const on = (
      await http
        .put(`/api/surveys/${id}/phone`)
        .set(admin)
        .send({ enabled: true, recordCalls: true, recordingNotice: 'This call is recorded for quality.' })
        .expect(200)
    ).body;
    expect(on).toMatchObject({ inPhoneApp: true, recordCalls: true, recordingNotice: 'This call is recorded for quality.' });
    // Recording turns the dialer on for the survey.
    expect((await http.get(`/api/surveys/${id}/cati/dialer`).set(admin).expect(200)).body).toMatchObject({
      enabled: true,
      recordCalls: true,
    });
    expect((await http.put(`/api/surveys/${id}/phone`).set(admin).send({ recordCalls: false }).expect(200)).body).toMatchObject({
      inPhoneApp: true,
      recordCalls: false,
    });
    expect((await http.get('/api/phone/overview').set(admin).expect(200)).body.map((s: { id: string }) => s.id)).toContain(id);
    await http.get('/api/phone/overview').set(ana).expect(403);
    expect((await http.put(`/api/surveys/${id}/phone`).set(admin).send({ enabled: false }).expect(200)).body.inPhoneApp).toBe(false);
    expect((await http.get('/api/phone/overview').set(admin).expect(200)).body.map((s: { id: string }) => s.id)).not.toContain(id);

    // Without the dialer (no Twilio), recording cannot be turned on: Android cannot record calls in an app.
    telephony.useProvider(null);
    await clearIntegrations(prisma, 'twilio');
    const refused = await http.put(`/api/surveys/${id}/phone`).set(admin).send({ recordCalls: true }).expect(409);
    expect(refused.body.message).toMatch(/Twilio/);
    await saveIntegration(prisma, 'twilio', {
      accountSid: SID,
      authToken: 'test-auth-token',
      callerId: '+442070000000',
      webhookBase: 'https://zapx.test/api',
    });
    telephony.useProvider(new TwilioProvider(SID, 'test-auth-token', `http://127.0.0.1:${PORT}`));
  });

  it('starts a recorded call from the app, keeps the recording with the response, and lists it per survey', async () => {
    const id = await survey('Recorded phone survey');
    await http.put(`/api/surveys/${id}/phone`).set(admin).send({ enabled: true, recordCalls: true }).expect(200);

    // Only assigned interviewers see the survey in the app.
    expect((await http.get('/api/phone/surveys').set(ana).expect(200)).body).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, live: true, recordCalls: true, myCallsToday: 0 })]),
    );
    expect((await http.get('/api/phone/surveys').set(bob).expect(200)).body.map((s: { id: string }) => s.id)).not.toContain(id);
    await http.post(`/api/phone/surveys/${id}/calls`).set(bob).send({ name: 'X', phone: '+442079460100' }).expect(404);

    await http.post(`/api/phone/surveys/${id}/calls`).set(ana).send({ name: 'Riya', phone: 'abc' }).expect(409);
    await http.post(`/api/phone/surveys/${id}/calls`).set(ana).send({ name: '', phone: '+442079460100' }).expect(400);
    const c = (
      await http
        .post(`/api/phone/surveys/${id}/calls`)
        .set(ana)
        .send({ name: 'Riya Sen', phone: '+44 20 7946 0101', note: 'Prefers evenings' })
        .expect(200)
    ).body;
    expect(c).toMatchObject({ name: 'Riya Sen', phone: null, phoneHint: '…101', dialer: { record: true }, status: 'IN_CALL' });
    expect(c.code).toMatch(/^PH-[0-9A-F]{10}$/);

    // The call goes through the dialer and the interview runs in the same runtime.
    await http.put('/api/cati/me/phone').set(ana).send({ phone: '+44 7700 900555' }).expect(200);
    const dial = (await http.post(`/api/cati/cases/${c.id}/dial`).set(ana).expect(200)).body;
    expect(dial).toMatchObject({ record: true });
    expect((await hook('answer', dial.id, {}).expect(200)).text).toContain('+442079460101');
    const { responseId, runtimeUrl } = (await http.post(`/api/cati/cases/${c.id}/interview`).set(ana).expect(200)).body;
    expect(runtimeUrl).toMatch(/\/r\//);
    await hook('bridged', dial.id, { DialCallStatus: 'completed', DialCallDuration: '65' }).expect(200);
    await hook('status', dial.id, { CallStatus: 'completed' }).expect(204);
    await hook('recording', dial.id, { RecordingSid: `RE${'c'.repeat(32)}`, RecordingStatus: 'completed' }).expect(204);
    const stored = await until(
      () => prisma.catiDial.findUniqueOrThrow({ where: { id: dial.id } }),
      (d) => d.recordingStatus !== 'pending',
    );
    expect(stored.recordingStatus).toBe('stored');
    await http
      .post(`/api/cati/cases/${c.id}/disposition`)
      .set(ana)
      .send({ disposition: 'callback', callbackAt: new Date(Date.now() + 3_600_000) })
      .expect(200);

    // Studio: the survey's calls with status and recording; the response list plays it too.
    const calls = (await http.get(`/api/surveys/${id}/phone/calls`).set(admin).expect(200)).body;
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      name: 'Riya Sen',
      phoneHint: '…101',
      note: 'Prefers evenings',
      interviewer: 'ana',
      state: 'callback',
      talkSeconds: 65,
      response: { id: responseId, status: 'IN_PROGRESS' },
      recording: { status: 'stored', url: `/api/captures/${stored.captureId}` },
    });
    const responses = (await http.get(`/api/surveys/${id}/responses`).set(admin).expect(200)).body;
    expect(responses.find((r: { id: string }) => r.id === responseId).recordings).toEqual([
      expect.objectContaining({ id: stored.captureId, url: `/api/captures/${stored.captureId}`, contentType: 'audio/mpeg' }),
    ]);
    const audio = await http.get(`/api/captures/${stored.captureId}`).set(admin).expect(200);
    expect(audio.headers['content-type']).toBe('audio/mpeg');
    const overview = (await http.get('/api/phone/overview').set(admin).expect(200)).body.find((s: { id: string }) => s.id === id);
    expect(overview).toMatchObject({
      status: 'LIVE',
      calls: 1,
      callbacks: 1,
      interviewed: 0,
      recordings: 1,
      recordCalls: true,
      interviewers: ['ana'],
    });
    // The interviewer's name is a data column: in the response list and in the download (interviewer_name).
    expect(responses.find((r: { id: string }) => r.id === responseId).interviewer).toEqual({ name: 'ana' });
    const csv = (await http.get(`/api/surveys/${id}/export?format=csv`).set(admin).expect(200)).text;
    const [head, ...lines] = csv.trim().split(/\r?\n/);
    const cols = head.split(',');
    const row = lines.find((l) => l.startsWith(responseId))!.split(',');
    expect(row[cols.indexOf('interviewer_name')]).toBe('ana');
    expect(row[cols.indexOf('interviewer')]).toBe(`ana-${run}@test.zapx`);

    // The call is the interviewer's own: never offered from the queue, but they can call it again.
    expect((await http.post(`/api/cati/surveys/${id}/next`).set(ana).expect(200)).body.case).toBeNull();
    // An open phone-app call is not the interviewer's call-list case either.
    await http.post(`/api/phone/calls/${c.id}/again`).set(ana).expect(200);
    expect((await http.get('/api/cati/surveys').set(ana).expect(200)).body.find((s: { id: string }) => s.id === id)).toMatchObject({
      mine: 0,
    });
    expect((await http.post(`/api/cati/surveys/${id}/next`).set(ana).expect(200)).body.case).toBeNull();
    expect((await http.get(`/api/phone/surveys/${id}/calls`).set(ana).expect(200)).body[0]).toMatchObject({ id: c.id, state: 'in_call' });
    await http.post(`/api/phone/calls/${c.id}/again`).set(admin).expect(403);
    expect((await http.post(`/api/phone/calls/${c.id}/again`).set(ana).expect(200)).body).toMatchObject({ id: c.id, status: 'IN_CALL' });
  });

  it('dials by hand when calls are not recorded, and respects do-not-call and hold', async () => {
    const id = await survey('Unrecorded');
    await http.put(`/api/surveys/${id}/phone`).set(admin).send({ enabled: true }).expect(200);
    const c = (await http.post(`/api/phone/surveys/${id}/calls`).set(ana).send({ name: 'Ola', phone: '+442079460200' }).expect(200)).body;
    expect(c).toMatchObject({ phone: '+442079460200', dialer: null });
    await http.post(`/api/cati/cases/${c.id}/disposition`).set(ana).send({ disposition: 'refused' }).expect(200);
    await http.post(`/api/phone/calls/${c.id}/again`).set(ana).expect(409);

    await http
      .post('/api/cati/do-not-call')
      .set(admin)
      .send({ phones: ['+442079460201'] })
      .expect(200);
    await http.post(`/api/phone/surveys/${id}/calls`).set(ana).send({ name: 'No', phone: '+44 20 7946 0201' }).expect(409);

    await http.post(`/api/surveys/${id}/status`).set(admin).send({ status: 'PAUSED' }).expect(201);
    await http.post(`/api/phone/surveys/${id}/calls`).set(ana).send({ name: 'Later', phone: '+442079460202' }).expect(409);
  });

  it('lists, assigns and adds interviewers of a phone survey (Kunal 2026-12-26)', async () => {
    const id = await survey('Interviewer assignment');
    const list = (await http.get(`/api/surveys/${id}/phone/interviewers`).set(admin).expect(200)).body;
    expect(list.canAddInterviewers).toBe(true);
    const anaRow = list.interviewers.find((i: { id: string }) => i.id === anaId);
    expect(anaRow).toMatchObject({ name: 'ana', assigned: true });
    const bobId = list.interviewers.find((i: { name: string }) => i.name === 'bob').id as string;
    expect(list.interviewers.find((i: { id: string }) => i.id === bobId).assigned).toBe(false);

    // Interviewers cannot change assignments; the list becomes exactly the ticked interviewers.
    await http
      .put(`/api/surveys/${id}/phone/interviewers`)
      .set(ana)
      .send({ interviewerIds: [anaId] })
      .expect(403);
    const set = (
      await http
        .put(`/api/surveys/${id}/phone/interviewers`)
        .set(admin)
        .send({ interviewerIds: [bobId] })
        .expect(200)
    ).body;
    expect(set.interviewers.filter((i: { assigned: boolean }) => i.assigned).map((i: { id: string }) => i.id)).toEqual([bobId]);
    await http.put(`/api/surveys/${id}/phone`).set(admin).send({ enabled: true }).expect(200);
    expect((await http.get('/api/phone/surveys').set(bob).expect(200)).body.map((s: { id: string }) => s.id)).toContain(id);
    expect((await http.get('/api/phone/surveys').set(ana).expect(200)).body.map((s: { id: string }) => s.id)).not.toContain(id);
    // Only interviewers of the organization can be assigned.
    const admins = await prisma.user.findFirstOrThrow({ where: { email: `admin-${run}@test.zapx` } });
    await http
      .put(`/api/surveys/${id}/phone/interviewers`)
      .set(admin)
      .send({ interviewerIds: [admins.id] })
      .expect(404);

    // An administrator adds a new interviewer from the launch page: a team member with the interviewer role.
    const email = `new-${run}@test.zapx`;
    await http.post(`/api/surveys/${id}/phone/interviewers`).set(admin).send({ name: 'Neha Rao', email, password: 'short' }).expect(400);
    const added = (
      await http
        .post(`/api/surveys/${id}/phone/interviewers`)
        .set(admin)
        .send({ name: 'Neha Rao', email, password: 'neha-phone-pass-1' })
        .expect(201)
    ).body;
    expect(added.interviewer).toMatchObject({ name: 'Neha Rao', email, assigned: true });
    expect(added.interviewers.find((i: { email: string }) => i.email === email).assigned).toBe(true);
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).role).toBe('INTERVIEWER');
    await http
      .post(`/api/surveys/${id}/phone/interviewers`)
      .set(admin)
      .send({ name: 'Again', email, password: 'neha-phone-pass-1' })
      .expect(409);
    const token = (await http.post('/api/auth/login').send({ email, password: 'neha-phone-pass-1' }).expect(200)).body.token;
    expect(
      (
        await http
          .get('/api/phone/surveys')
          .set({ Authorization: `Bearer ${token}` })
          .expect(200)
      ).body.map((s: { id: string }) => s.id),
    ).toContain(id);
    // assign: false only creates the member (the launch pop-up assigns on publish).
    const later = (
      await http
        .post(`/api/surveys/${id}/phone/interviewers`)
        .set(admin)
        .send({ name: 'Later One', email: `later-${run}@test.zapx`, password: 'later-phone-pass-1', assign: false })
        .expect(201)
    ).body;
    expect(later.interviewer.assigned).toBe(false);
    expect(
      (await http.get('/api/phone/overview').set(admin).expect(200)).body.find((s: { id: string }) => s.id === id).interviewers,
    ).toEqual(['bob', 'Neha Rao']);

    // Programmers may assign but not add accounts.
    const prog = await user('pat', 'PROGRAMMER');
    const asProg = (await http.get(`/api/surveys/${id}/phone/interviewers`).set(prog.headers).expect(200)).body;
    expect(asProg.canAddInterviewers).toBe(false);
    await http
      .post(`/api/surveys/${id}/phone/interviewers`)
      .set(prog.headers)
      .send({ name: 'X', email: `x-${run}@test.zapx`, password: 'x-phone-pass-123' })
      .expect(403);
    await http
      .put(`/api/surveys/${id}/phone/interviewers`)
      .set(prog.headers)
      .send({ interviewerIds: [bobId, anaId] })
      .expect(200);
  });
});
