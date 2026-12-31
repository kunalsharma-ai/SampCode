/**
 * Settings > Email (SMTP) (Kunal, 2026-12-30, ADR 0074): each organization picks SampCode's shared mail
 * server or its own SMTP server (password sealed, never sent back), tests it, and chooses which events
 * send email with editable templates. A local SMTP server (smtp-server) plays the organization's server;
 * SMTP_TEST_ENDPOINT points the transport at it.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.SMTP_TEST_ENDPOINT = 'smtp://127.0.0.1:9';
});

import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { resetConfig } from '../src/config';
import { EmailSettingsService } from '../src/notifications/email-settings.service';
import { renderEmail, unknownPlaceholders, eventFor, readEventSettings } from '../src/notifications/email-events';
import { clearIntegrations, saveIntegration } from './support/integrations';
import { ensureLaunchCountry } from './support/launch-country';

const run = `em${Date.now().toString(36)}`;
const USER = 'surveys@acme-research.example';
const PASSWORD = 'org-smtp-app-password-0123'; // secret-scan:allow (fake test value)

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let email: EmailSettingsService;
let auth: Record<string, string>;
let viewer: Record<string, string>;
let viewerId: string;
let tenantId: string;
let projectId: string;
let surveyId: string;
let smtp: SMTPServer;
let acceptPassword = PASSWORD;
const mails: Array<{ from: string; to: string[]; raw: string }> = [];

const definition = {
  schemaVersion: 1,
  title: 'Email study',
  pages: [
    {
      id: 'P1',
      questions: [
        { type: 'open', id: 'NAME', text: 'Your name', required: false },
        { type: 'open', id: 'MAIL', text: 'Your email', format: 'email', required: false },
      ],
    },
  ],
};

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false,
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    onAuth(a, _s, cb) {
      return a.username === USER && a.password === acceptPassword
        ? cb(null, { user: a.username })
        : cb(Object.assign(new Error('Authentication Failed'), { responseCode: 535 }));
    },
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (c: Buffer) => (raw += c.toString()));
      stream.on('end', () => {
        mails.push({
          from: session.envelope.mailFrom ? session.envelope.mailFrom.address : '',
          to: session.envelope.rcptTo.map((r) => r.address),
          raw,
        });
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, '127.0.0.1', () => r()));
  process.env.SMTP_TEST_ENDPOINT = `smtp://127.0.0.1:${(smtp.server.address() as AddressInfo).port}`;
  resetConfig();

  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  email = app.get(EmailSettingsService);
  // The shared mail server is off, so only the organization's own server can send.
  await clearIntegrations(prisma, 'smtp', 'sendgrid');

  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Acme ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(auth).expect(200)).body.tenant.id;
  viewerId = (
    await http
      .post('/api/users')
      .set(auth)
      .send({ name: 'Viewer', email: `viewer-${run}@test.zapx`, password: 'member-password-1', role: 'VIEWER', projectScope: 'ALL' })
      .expect(201)
  ).body.id;
  const login = await http
    .post('/api/auth/login')
    .send({ email: `viewer-${run}@test.zapx`, password: 'member-password-1' })
    .expect(200);
  viewer = { Authorization: `Bearer ${login.body.token}` };

  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `CSAT ${run}` })
      .expect(201)
  ).body.id;
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Customer care' }).expect(201)).body.id;
  // ADR 0080: a viewer is on the survey team only for the surveys picked for them.
  await http
    .patch(`/api/users/${viewerId}`)
    .set(auth)
    .send({ surveyIds: [surveyId] })
    .expect(200);
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['IN']);
});

afterAll(async () => {
  await app?.close();
  await new Promise<void>((r) => (smtp ? smtp.close(() => r()) : r()));
});

const ownServer = (extra: Record<string, unknown> = {}) => ({
  mode: 'own',
  smtp: { host: 'smtp.acme-mail.example', port: '465', security: 'ssl', user: USER, password: PASSWORD, ...extra },
  fromName: 'Acme Research',
  replyTo: 'support@acme-research.example',
});

async function waitFor<T>(fn: () => Promise<T | null | undefined | false>, ms = 8000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 100));
  }
}

describe('templates (pure)', () => {
  it('fills placeholders, keeps the subject on one line and refuses unknown placeholders', () => {
    const r = renderEmail(
      'survey_live',
      { subject: '{{survey.title}}\nis live', body: '' },
      { 'survey.title': 'CSAT', 'survey.url': 'https://x/s/1', 'project.name': 'P' },
    );
    expect(r.subject).toBe('CSAT is live');
    expect(r.text).toContain('https://x/s/1');
    expect(unknownPlaceholders('survey_live', 'Hi {{survey.title}} {{respondent.id}} {{oops')).toEqual(['respondent.id', '{{…}}']);
    expect(unknownPlaceholders('respondent_complete', 'Ref {{respondent.id}}')).toEqual([]);
  });

  it('maps platform events: first publish and status changes, complete responses only', () => {
    expect(eventFor('survey.published', { firstPublish: true })).toBe('survey_live');
    expect(eventFor('survey.published', { firstPublish: false })).toBeNull();
    expect(eventFor('survey.status_changed', { to: 'PAUSED' })).toBe('survey_hold');
    expect(eventFor('survey.status_changed', { to: 'CLOSED' })).toBe('survey_closed');
    expect(eventFor('response.finished', { status: 'terminate' })).toBeNull();
    expect(eventFor('response.finished', { status: 'complete' })).toBe('response_complete');
    expect(readEventSettings({ quota_full: { enabled: 'yes' } }).quota_full.enabled).toBe(false);
  });

  it("finds the respondent's address in the first email question, then the link's email variable", () => {
    const def = definition as never;
    expect(EmailSettingsService.respondentEmail(def, { MAIL: ' Asha@Example.com ' }, {})).toBe('asha@example.com');
    expect(EmailSettingsService.respondentEmail(def, { MAIL: 'not-an-email' }, { email: 'link@example.com' })).toBe('link@example.com');
    expect(EmailSettingsService.respondentEmail(def, { NAME: 'x@y.com' }, {})).toBeNull();
  });
});

describe('Settings > Email (SMTP)', () => {
  it('starts on the shared server, which is off here, with every event off', async () => {
    const s = (await http.get('/api/email-settings').set(auth).expect(200)).body;
    expect(s.mode).toBe('platform');
    expect(s.status.state).toBe('off');
    expect(s.events.map((e: { key: string }) => e.key)).toEqual([
      'respondent_complete',
      'survey_live',
      'survey_hold',
      'survey_closed',
      'quota_full',
      'target_reached',
      'completes_milestone',
    ]);
    expect(s.events.every((e: { setting: { enabled: boolean } }) => !e.setting.enabled)).toBe(true);
    // Every mail account is listed, wherever it is set up; none is yet.
    expect(s.accounts.map((a: { id: string; state: string }) => [a.id, a.state])).toEqual([
      ['own', 'off'],
      ['shared_smtp', 'off'],
      ['sendgrid', 'off'],
      ['support_mailbox', 'off'],
    ]);
  });

  it('only admins can open it; API keys (never admin) cannot', async () => {
    await http.get('/api/email-settings').set(viewer).expect(403);
    const key = (await http.post('/api/api-keys').set(auth).send({ name: 'Sync key', role: 'PROGRAMMER' }).expect(201)).body.key;
    await http
      .get('/api/email-settings')
      .set({ Authorization: `Bearer ${key}` })
      .expect(403);
  });

  it('validates the server: public name, port matching the security, a From address', async () => {
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ host: '10.0.0.5' }))
      .expect(400);
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ host: 'mail.localhost' }))
      .expect(400);
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ port: '587' }))
      .expect(400);
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ user: 'apikey' }))
      .expect(400);
    await http
      .put('/api/email-settings')
      .set(auth)
      .send({ mode: 'own', smtp: { ...ownServer().smtp, password: undefined } })
      .expect(400);
  });

  it('saves the own server: the password is sealed in the database and never sent back', async () => {
    const res = await http.put('/api/email-settings').set(auth).send(ownServer()).expect(200);
    expect(JSON.stringify(res.body)).not.toContain(PASSWORD);
    expect(res.body.smtp).toMatchObject({
      host: 'smtp.acme-mail.example',
      port: '465',
      security: 'ssl',
      user: USER,
      passwordSet: true,
      passwordHint: '0123',
    });
    expect(res.body.status.state).toBe('untested');
    const row = await prisma.emailSettings.findUnique({ where: { tenantId } });
    expect(row!.smtpPasswordEnc).toBeTruthy();
    expect(row!.smtpPasswordEnc).not.toContain(PASSWORD);
    const get = await http.get('/api/email-settings').set(auth).expect(200);
    expect(JSON.stringify(get.body)).not.toContain(PASSWORD);

    // Saving again without a password keeps the saved one.
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ password: '' }))
      .expect(200);
    expect((await prisma.emailSettings.findUnique({ where: { tenantId } }))!.smtpPasswordEnc).toBe(row!.smtpPasswordEnc);
    const audit = await prisma.auditEvent.findFirst({ where: { tenantId, action: 'email_settings.save' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(audit?.data)).not.toContain(PASSWORD);
  });

  it('Test connection signs in; Send test email delivers with the From name and reply-to', async () => {
    const t = (await http.post('/api/email-settings/test').set(auth).expect(200)).body;
    expect(t).toMatchObject({ ok: true });
    expect(t.status.state).toBe('connected');

    const sent = (await http.post('/api/email-settings/send-test').set(auth).send({ to: 'kunal@acme-research.example' }).expect(200)).body;
    expect(sent.ok).toBe(true);
    const mail = mails.at(-1)!;
    expect(mail.to).toEqual(['kunal@acme-research.example']);
    expect(mail.from).toBe(USER);
    expect(mail.raw).toMatch(/From: Acme Research <surveys@acme-research\.example>/);
    expect(mail.raw).toMatch(/Reply-To: support@acme-research\.example/);
    const log = (await http.get('/api/email-settings/messages').set(auth).expect(200)).body;
    expect(log[0]).toMatchObject({ event: 'test', state: 'SENT', toEmail: 'kunal@acme-research.example' });
  });

  it('a wrong password shows the server as not working, with a clear reason', async () => {
    acceptPassword = 'something-else';
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ password: 'wrong-password-9999' }))
      .expect(200);
    const t = (await http.post('/api/email-settings/test').set(auth).expect(200)).body;
    expect(t.ok).toBe(false);
    expect(t.message).toMatch(/rejected the sender email or password/);
    expect(t.status.state).toBe('failed');
    acceptPassword = PASSWORD;
    await http.put('/api/email-settings').set(auth).send(ownServer()).expect(200);
  });

  it('refuses unknown placeholders in templates', async () => {
    const res = await http
      .put('/api/email-settings')
      .set(auth)
      .send({ mode: 'own', events: { survey_live: { enabled: true, subject: 'Live: {{survey.name}}' } } })
      .expect(400);
    expect(JSON.stringify(res.body)).toMatch(/unknown placeholder \{\{survey\.name\}\}/);
  });

  it('survey launched, hold and closed emails go to the team and extra addresses with the edited template', async () => {
    await http
      .put('/api/email-settings')
      .set(auth)
      .send({
        mode: 'own',
        events: {
          survey_live: {
            enabled: true,
            team: true,
            extra: ['client@acme-client.example'],
            subject: 'LIVE {{survey.title}} / {{project.name}}',
          },
          survey_hold: { enabled: true, team: false, admins: true },
          survey_closed: { enabled: false },
        },
      })
      .expect(200);
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    const live = await prisma.emailMessage.findMany({ where: { tenantId, event: 'survey_live' } });
    // The survey team: admins and members who can open the project (the viewer was given this survey).
    expect(live.map((m) => m.toEmail).sort()).toEqual([`admin-${run}@test.zapx`, 'client@acme-client.example', `viewer-${run}@test.zapx`]);
    expect(live[0]!.subject).toBe(`LIVE Customer care / CSAT ${run}`);
    expect(live[0]!.text).toContain(`/surveys/${surveyId}`);

    // Publishing a live survey again is not a launch.
    await http
      .put(`/api/surveys/${surveyId}/draft`)
      .set(auth)
      .send({ definition: { ...definition, title: 'Email study v2' } })
      .expect(200);
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(await prisma.emailMessage.count({ where: { tenantId, event: 'survey_live' } })).toBe(3);

    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'PAUSED' }).expect(201);
    expect((await prisma.emailMessage.findMany({ where: { tenantId, event: 'survey_hold' } })).map((m) => m.toEmail)).toEqual([
      `admin-${run}@test.zapx`,
    ]);
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'LIVE' }).expect(201);

    // The worker sends them.
    const before = mails.length;
    const out = await email.deliverDue();
    expect(out.sent).toBeGreaterThanOrEqual(3);
    expect(mails.length - before).toBe(out.sent);
    expect(mails.slice(before).some((m) => m.raw.includes(`LIVE Customer care`))).toBe(true);
  });

  it('a complete sends the respondent a thank-you, once, and the target and every-N alerts', async () => {
    await http.put(`/api/surveys/${surveyId}/target`).set(auth).send({ targetCompletes: 1 }).expect(200);
    await http
      .put('/api/email-settings')
      .set(auth)
      .send({
        mode: 'own',
        events: {
          respondent_complete: { enabled: true, body: 'Thanks! Ref {{respondent.id}} for {{survey.title}}.' },
          target_reached: { enabled: true },
          completes_milestone: { enabled: true, every: 1 },
        },
      })
      .expect(200);
    const s = (
      await http
        .post(`/api/public/s/${surveyId}/start`)
        .send({ query: { uid: `R-${run}` } })
        .expect(200)
    ).body;
    await http
      .post(`/api/public/r/${s.token}/answers`)
      .send({ pageId: s.page.id, answers: { NAME: 'Asha', MAIL: 'asha@respondent.example' } })
      .expect(200);
    const thanks = await waitFor(() => prisma.emailMessage.findFirst({ where: { tenantId, event: 'respondent_complete' } }));
    expect(thanks).toMatchObject({ toEmail: 'asha@respondent.example', subject: 'Thank you for completing Customer care' });
    expect(thanks.text).toBe(`Thanks! Ref R-${run} for Customer care.`);
    await waitFor(() => prisma.emailMessage.findFirst({ where: { tenantId, event: 'target_reached' } }));
    await waitFor(() => prisma.emailMessage.findFirst({ where: { tenantId, event: 'completes_milestone' } }));

    // The same response finishing again (a replayed event) sends nothing more.
    const responseId = (await prisma.response.findFirst({ where: { surveyId, uid: `R-${run}` } }))!.id;
    const alerts = await prisma.emailMessage.count({ where: { tenantId, event: 'target_reached' } });
    expect(alerts).toBe(2); // admin and viewer
    await email.enqueue(tenantId, 'response.finished', { surveyId, responseId, status: 'complete' });
    expect(await prisma.emailMessage.count({ where: { tenantId, event: 'respondent_complete' } })).toBe(1);
    expect(await prisma.emailMessage.count({ where: { tenantId, event: 'target_reached' } })).toBe(alerts);

    await email.deliverDue();
    expect(mails.some((m) => m.to.includes('asha@respondent.example') && m.raw.includes('Reply-To: support@acme-research.example'))).toBe(
      true,
    );
  });

  it('a failing server retries, then shows the email as failed; it can be sent again', async () => {
    acceptPassword = 'down-for-maintenance';
    await http
      .put('/api/email-settings')
      .set(auth)
      .send(ownServer({ password: 'new-password-5678' }))
      .expect(200);
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'PAUSED' }).expect(201);
    const msg = await prisma.emailMessage.findFirst({ where: { tenantId, event: 'survey_hold', state: 'PENDING' } });
    expect(msg).toBeTruthy();
    for (let i = 0; i < 4; i++) {
      await prisma.emailMessage.update({ where: { id: msg!.id }, data: { nextAttemptAt: new Date() } });
      await email.deliverDue();
    }
    const failed = await prisma.emailMessage.findUnique({ where: { id: msg!.id } });
    expect(failed).toMatchObject({ state: 'FAILED', attempts: 4 });
    expect(failed!.lastError).toMatch(/rejected the sender email or password/);

    acceptPassword = PASSWORD;
    await http.put('/api/email-settings').set(auth).send(ownServer()).expect(200);
    await http.post(`/api/email-settings/messages/${msg!.id}/resend`).set(auth).expect(200);
    await email.deliverDue();
    expect((await prisma.emailMessage.findUnique({ where: { id: msg!.id } }))!.state).toBe('SENT');
  });

  it('Forget our server deletes the credentials and goes back to the shared server', async () => {
    const res = (await http.delete('/api/email-settings/server').set(auth).expect(200)).body;
    expect(res.mode).toBe('platform');
    expect(res.smtp.passwordSet).toBe(false);
    const row = await prisma.emailSettings.findUnique({ where: { tenantId } });
    expect(row!.smtpPasswordEnc).toBeNull();
    // Shared server off: sending fails with a reason instead of silently dropping.
    const t = (await http.post('/api/email-settings/send-test').set(auth).send({}).expect(200)).body;
    expect(t.ok).toBe(false);
    expect(t.message).toMatch(/shared mail server is not set up/);
  });

  it('lists every mail account (own server, shared SMTP and SendGrid from Integrations) without secrets', async () => {
    const SHARED_PASS = 'shared-zoho-app-password-9876';
    const SG_KEY = 'SG.test-sendgrid-api-key-abcdefgh-5555';
    try {
      await saveIntegration(prisma, 'smtp', {
        host: 'smtppro.zoho.in',
        port: '465',
        security: 'ssl',
        user: 'noreply@sampledge.example',
        password: SHARED_PASS,
      });
      await saveIntegration(prisma, 'sendgrid', { apiKey: SG_KEY, fromEmail: 'surveys@sampledge.example' });
      await http.put('/api/email-settings').set(auth).send(ownServer()).expect(200);
      const s = (await http.get('/api/email-settings').set(auth).expect(200)).body;
      const text = JSON.stringify(s);
      for (const secret of [SHARED_PASS, SG_KEY, PASSWORD]) expect(text).not.toContain(secret);
      const byId = Object.fromEntries(s.accounts.map((a: { id: string }) => [a.id, a]));
      expect(byId.own).toMatchObject({ setUpIn: 'Email (SMTP)', inUse: true, state: 'untested', editHref: '/settings/email' });
      expect(byId.own.details).toContainEqual({ label: 'Password', value: 'saved, ends in 0123' });
      // SMTP wins over SendGrid, so SendGrid waits on standby.
      expect(byId.shared_smtp).toMatchObject({ setUpIn: 'Integrations', state: 'connected', inUse: false });
      expect(byId.sendgrid).toMatchObject({ state: 'standby', inUse: false });
      // This organization does not run the installation: it sees the shared From addresses, not the server or key details.
      expect(byId.shared_smtp.editHref).toBeNull();
      const labels = (a: { details: Array<{ label: string }> }) => a.details.map((d) => d.label);
      expect(labels(byId.shared_smtp)).toEqual(['From', 'From name']);
      expect(byId.shared_smtp.details[0]).toEqual({ label: 'From', value: 'noreply@sampledge.example' });
      expect(labels(byId.sendgrid)).toEqual(['From', 'From name']);

      // Back on the shared server: the shared SMTP account sends this organization's notifications.
      const back = (await http.delete('/api/email-settings/server').set(auth).expect(200)).body;
      expect(back.accounts.find((a: { id: string }) => a.id === 'shared_smtp').inUse).toBe(true);
      expect(back.accounts.find((a: { id: string }) => a.id === 'own').state).toBe('off');
    } finally {
      await clearIntegrations(prisma, 'smtp', 'sendgrid');
    }
  });
});
