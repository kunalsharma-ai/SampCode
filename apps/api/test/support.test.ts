/**
 * Support Assistance (Kunal 2026-12-30, ADR 0079): chat with the SampCode support team and support tickets
 * emailed to support@sampledge.com. A local SMTP server (smtp-server) plays SampCode's shared mail server.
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
import { cleanText, SUPPORT_EMAIL } from '../src/support/support.service';
import { safeFileName, sniffAttachment } from '../src/support/support-files';
import { clearIntegrations, saveIntegration } from './support/integrations';

const run = `sp${Date.now().toString(36)}`;
const SENDER = 'noreply@sampcode-mail.example';
const PASSWORD = 'shared-smtp-password-0123'; // secret-scan:allow (fake test value)

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let smtp: SMTPServer;
let operatorsBefore: string[] = [];
let agent: Record<string, string>; // admin of the operator organization = support team
let member: Record<string, string>; // admin of a customer organization
let interviewer: Record<string, string>;
let other: Record<string, string>; // another customer member
let viewer: Record<string, string>; // outside viewer (ADR 0080)
let agentTenant: string;
const mails: Array<{ to: string[]; raw: string; user: string }> = [];
// The support mailbox (ADR 0087): support@sampledge.com signs in with its own password.
const SUPPORT_PASSWORD = 'support-mailbox-password-0123'; // secret-scan:allow (fake test value)
const toSupport = () => mails.filter((m) => m.to.includes(SUPPORT_EMAIL));
const toAddress = (a: string) => mails.filter((m) => m.to.includes(a));

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

async function register(label: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({
      organization: `${label} ${run}`,
      name: `${label} Admin`,
      email: `${label.toLowerCase()}-${run}@test.zapx`,
      password: 'correct-horse-battery',
    })
    .expect(201);
  const auth = { Authorization: `Bearer ${reg.body.token}` };
  const tenantId = (await http.get('/api/auth/me').set(auth).expect(200)).body.tenant.id as string;
  return { auth, tenantId };
}

async function addMember(auth: Record<string, string>, email: string, role: string) {
  await http
    .post('/api/users')
    .set(auth)
    .send({ name: `${role} person`, email, password: 'member-password-1', role, projectScope: 'ALL' })
    .expect(201);
  const login = await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200);
  return { Authorization: `Bearer ${login.body.token}` };
}

const ticket = (auth: Record<string, string>) =>
  http
    .post('/api/support/tickets')
    .set(auth)
    .field('subject', 'Vendor links\r\nBcc: evil@example.com stop working')
    .field('details', 'After publishing, the vendor test link shows "survey not available" for every respondent.')
    .field('email', ' Asha@Acme-Research.example ')
    .field('phone', '+91 98765 43210')
    .field('priority', 'HIGH');

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false,
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ['STARTTLS'],
    logger: false,
    size: 30 * 1024 * 1024,
    onAuth(a, _s, cb) {
      const ok = (a.username === SENDER && a.password === PASSWORD) || (a.username === SUPPORT_EMAIL && a.password === SUPPORT_PASSWORD);
      return ok ? cb(null, { user: a.username }) : cb(new Error('Authentication Failed'));
    },
    onData(stream, session, cb) {
      let raw = '';
      stream.on('data', (c: Buffer) => (raw += c.toString()));
      stream.on('end', () => {
        mails.push({ to: session.envelope.rcptTo.map((r) => r.address), raw, user: String(session.user) });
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
  await clearIntegrations(prisma, 'smtp', 'sendgrid', 'support_mailbox');

  const support = await register('Sampledge');
  agent = support.auth;
  agentTenant = support.tenantId;
  operatorsBefore = (await prisma.tenant.findMany({ where: { platformOperator: true }, select: { id: true } })).map((t) => t.id);
  await prisma.tenant.updateMany({ data: { platformOperator: false } });
  await prisma.tenant.update({ where: { id: agentTenant }, data: { platformOperator: true } });
  await prisma.emailSettings.deleteMany({ where: { tenantId: agentTenant } });

  const customer = await register('Acme');
  member = customer.auth;
  interviewer = await addMember(member, `iv-${run}@test.zapx`, 'INTERVIEWER');
  other = await addMember(member, `prog-${run}@test.zapx`, 'PROGRAMMER');
  viewer = await addMember(member, `viewer-${run}@test.zapx`, 'VIEWER');
});

afterAll(async () => {
  if (prisma) {
    await prisma.tenant.updateMany({ data: { platformOperator: false } });
    await prisma.tenant.updateMany({ where: { id: { in: operatorsBefore } }, data: { platformOperator: true } });
    await clearIntegrations(prisma, 'smtp', 'sendgrid', 'support_mailbox');
  }
  await app?.close();
  await new Promise<void>((r) => (smtp ? smtp.close(() => r()) : r()));
});

describe('input checks (pure)', () => {
  it('cleans text: control characters and direction marks out, subjects on one line', () => {
    expect(cleanText('Hello\u0000 there\u202E\r\nnext')).toBe('Hello there\nnext');
    expect(cleanText('Line one\nBcc: x@y.com', true)).toBe('Line one Bcc: x@y.com');
    expect(cleanText('a\n\n\n\n\n\nb')).toBe('a\n\n\nb');
  });

  it('accepts images, PDF, Office and text files by their bytes, and refuses everything else', () => {
    expect(sniffAttachment('shot.png', PNG)).toBe('image/png');
    expect(sniffAttachment('shot.txt', PNG)).toBe('image/png');
    expect(sniffAttachment('spec.pdf', Buffer.from('%PDF-1.7\n...'))).toBe('application/pdf');
    expect(sniffAttachment('log.txt', Buffer.from('2026-12-30 error: link refused\n'))).toBe('text/plain');
    expect(sniffAttachment('data.csv', Buffer.from('a,b\n1,2\n'))).toBe('text/csv');
    const docx = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('....[Content_Types].xml....')]);
    expect(sniffAttachment('brief.docx', docx)).toContain('wordprocessingml');
    expect(sniffAttachment('brief.zip', docx)).toBeNull();
    expect(sniffAttachment('page.html', Buffer.from('<script>alert(1)</script>'))).toBeNull();
    expect(sniffAttachment('icon.svg', Buffer.from('<svg onload="x()"/>'))).toBeNull();
    expect(sniffAttachment('run.exe', Buffer.from('MZ\u0090\u0000'))).toBeNull();
    expect(sniffAttachment('bin.txt', Buffer.from([0x41, 0x00, 0x42]))).toBeNull();
    expect(safeFileName('../../etc/pass<wd>.txt')).toBe('_etc_pass_wd_.txt');
  });
});

describe('Support chat', () => {
  it('team members can chat (interviewers too); outside viewers and API keys cannot', async () => {
    await http.get('/api/support/chat').set(viewer).expect(403);
    await ticket(viewer).expect(403);
    expect((await http.get('/api/support/chat').set(interviewer).expect(200)).body).toEqual({ conversation: null, messages: [] });
    await http.post('/api/support/chat/messages').set(interviewer).send({ body: 'My call list is empty.' }).expect(201);
    const key = (await http.post('/api/api-keys').set(member).send({ name: 'Script', role: 'PROGRAMMER' }).expect(201)).body.key;
    await http
      .get('/api/support/chat')
      .set({ Authorization: `Bearer ${key}` })
      .expect(403);
  });

  it('a member writes, the support team sees it unread, replies, and the member sees the reply unread', async () => {
    const empty = await http.post('/api/support/chat/messages').set(member).send({ body: ' \u0000 ' }).expect(400);
    expect(JSON.stringify(empty.body)).toContain('Required');
    await http
      .post('/api/support/chat/messages')
      .set(member)
      .send({ body: 'x'.repeat(2001) })
      .expect(400);
    const sent = (await http.post('/api/support/chat/messages').set(member).send({ body: 'How do I add a vendor?' }).expect(201)).body;
    expect(sent).toMatchObject({ body: 'How do I add a vendor?', fromSupport: false });
    await http.post('/api/support/chat/messages').set(member).send({ body: 'It is for survey 12.' }).expect(201);

    // Customers never reach the inbox.
    await http.get('/api/support/inbox/chats').set(member).expect(403);
    expect((await http.get('/api/support/summary').set(member).expect(200)).body).toMatchObject({ agent: false, unread: 0 });

    const summary = (await http.get('/api/support/summary').set(agent).expect(200)).body;
    expect(summary.agent).toBe(true);
    expect(summary.inbox).toBeGreaterThanOrEqual(2);
    const chats = (await http.get('/api/support/inbox/chats').set(agent).expect(200)).body;
    const chat = chats.find((c: { member: { email: string } }) => c.member.email === `acme-${run}@test.zapx`);
    expect(chat).toMatchObject({ unread: 2, organization: `Acme ${run}`, status: 'OPEN' });
    expect(chat.lastMessage.body).toBe('It is for survey 12.');

    // The support team was told once (bell), not for every message.
    const bell = await prisma.notification.count({ where: { tenantId: agentTenant, link: `/support?tab=inbox&chat=${chat.id}` } });
    expect(bell).toBe(1);

    const open = (await http.get(`/api/support/inbox/chats/${chat.id}`).set(agent).expect(200)).body;
    expect(open.messages.map((m: { body: string }) => m.body)).toEqual(['How do I add a vendor?', 'It is for survey 12.']);
    await http
      .post(`/api/support/inbox/chats/${chat.id}/messages`)
      .set(agent)
      .send({ body: 'Open Companies, then + Add company.' })
      .expect(201);
    expect(
      (await http.get('/api/support/inbox/chats').set(agent).expect(200)).body.find((c: { id: string }) => c.id === chat.id).unread,
    ).toBe(0);

    expect((await http.get('/api/support/summary').set(member).expect(200)).body.unread).toBe(1);
    const mine = (await http.get('/api/support/chat').set(member).expect(200)).body;
    expect(mine.messages.at(-1)).toMatchObject({ fromSupport: true, body: 'Open Companies, then + Add company.' });
    expect(mine.messages.at(-1).authorName).toContain('SampCode support');
    expect((await http.get('/api/support/summary').set(member).expect(200)).body.unread).toBe(0);

    // Resolved, then a new message from the member opens it again.
    await http.patch(`/api/support/inbox/chats/${chat.id}`).set(agent).send({ status: 'RESOLVED' }).expect(200);
    await http.patch(`/api/support/inbox/chats/${chat.id}`).set(agent).send({ status: 'DELETED' }).expect(400);
    await http.post('/api/support/chat/messages').set(member).send({ body: 'Thanks, one more thing.' }).expect(201);
    expect((await http.get(`/api/support/inbox/chats/${chat.id}`).set(agent).expect(200)).body.conversation.status).toBe('OPEN');

    // Members only ever see their own conversation.
    expect((await http.get('/api/support/chat').set(other).expect(200)).body.messages).toEqual([]);
    await http.post(`/api/support/inbox/chats/${chat.id}/messages`).set(member).send({ body: 'sneaky' }).expect(403);
  });
});

describe('Support tickets', () => {
  it('without a mail server the ticket is still saved, numbered, and the email is marked not set up', async () => {
    const t = (await ticket(member).attach('attachments', PNG, 'screen shot.png').expect(201)).body;
    expect(t.number).toMatch(/^SC-\d{4}-\d{6}$/);
    expect(t).toMatchObject({
      subject: 'Vendor links Bcc: evil@example.com stop working',
      email: 'asha@acme-research.example',
      phone: '+91 98765 43210',
      priority: 'HIGH',
      status: 'OPEN',
      emailState: 'NOT_CONFIGURED',
    });
    expect(t.message).toContain('24 to 48 hours');
    expect(t.attachments).toEqual([expect.objectContaining({ name: 'screen shot.png', contentType: 'image/png', size: PNG.length })]);
    expect(mails).toHaveLength(0);
    const status = (await http.get('/api/support/email-status').set(member).expect(200)).body;
    expect(status).toMatchObject({ ready: false, to: SUPPORT_EMAIL });

    // The member and the support team can download the file; nobody else.
    const file = await http.get(`/api/support/tickets/${t.id}/files/${t.attachments[0].id}`).set(member).expect(200);
    expect(file.headers['content-disposition']).toContain('attachment');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    await http.get(`/api/support/tickets/${t.id}/files/${t.attachments[0].id}`).set(agent).expect(200);
    await http.get(`/api/support/tickets/${t.id}/files/${t.attachments[0].id}`).set(other).expect(404);
  });

  it('checks every field and every file', async () => {
    const bad = await http
      .post('/api/support/tickets')
      .set(member)
      .send({ subject: 'Hi', details: 'short', email: 'not-an-email', phone: 'call me', priority: 'CRITICAL' })
      .expect(400);
    const paths = bad.body.issues.map((i: { path: string }) => i.path).sort();
    expect(paths).toEqual(['details', 'email', 'phone', 'priority', 'subject']);
    const html = await ticket(member).attach('attachments', Buffer.from('<html><script>x()</script></html>'), 'page.html').expect(400);
    expect(html.body.message).toContain('cannot be attached');
    await ticket(member)
      .attach('attachments', Buffer.alloc(5 * 1024 * 1024 + 10, 0x41), 'big.txt')
      .expect(413);
    let six = ticket(member);
    for (let i = 0; i < 6; i++) six = six.attach('attachments', PNG, `s${i}.png`);
    await six.expect(400);
  });

  it('with the shared mail server set up, the ticket is emailed to support@sampledge.com with details and attachments', async () => {
    await saveIntegration(prisma, 'smtp', { user: SENDER, password: PASSWORD });
    expect((await http.get('/api/support/email-status').set(member).expect(200)).body.ready).toBe(true);
    const t = (
      await ticket(interviewer)
        .attach('attachments', PNG, 'screen.png')
        .attach('attachments', Buffer.from('%PDF-1.7\nfake pdf'), 'brief.pdf')
        .expect(201)
    ).body;
    expect(t.emailState).toBe('SENT');
    // One email to support@sampledge.com and the confirmation to the member.
    expect(mails).toHaveLength(2);
    expect(t.memberEmail).toMatchObject({ kind: 'RECEIVED', state: 'SENT' });
    const mail = toSupport()[0]!;
    expect(mail.to).toEqual([SUPPORT_EMAIL]);
    expect(mail.raw).toMatch(new RegExp(`^Subject: \\[${t.number}\\] \\[High\\] Vendor links`, 'm'));
    expect(mail.raw).not.toMatch(/^Bcc:/m);
    expect(mail.raw).toMatch(/^Reply-To: asha@acme-research.example/m);
    expect(mail.raw).toContain('Contact phone: +91 98765 43210');
    expect(mail.raw).toContain(`Organization: Acme ${run}`);
    expect(mail.raw).toContain('filename=screen.png');
    expect(mail.raw).toContain('filename=brief.pdf');
    expect(mail.raw).not.toContain(PASSWORD);

    // The member sees their tickets only; the support team sees them all, sets status, resends.
    const mine = (await http.get('/api/support/tickets').set(interviewer).expect(200)).body;
    expect(mine.map((x: { number: string }) => x.number)).toEqual([t.number]);
    const all = (await http.get('/api/support/inbox/tickets').set(agent).expect(200)).body;
    expect(all.length).toBeGreaterThanOrEqual(2);
    await http.get('/api/support/inbox/tickets').set(member).expect(403);
    const notSent = all.find(
      (x: { emailState: string; organization: string }) => x.emailState === 'NOT_CONFIGURED' && x.organization === `Acme ${run}`,
    );
    const resent = (await http.post(`/api/support/inbox/tickets/${notSent.id}/resend`).set(agent).expect(200)).body;
    expect(resent.emailState).toBe('SENT');
    // The ticket email and the confirmation the member never got.
    expect(resent.memberEmail).toMatchObject({ kind: 'RECEIVED', state: 'SENT' });
    expect(mails).toHaveLength(4);
    expect(toSupport()[1]!.raw).toContain('filename="screen shot.png"');
    // Without the support mailbox, members' emails come from the shared server and replies go to support@.
    const ack = toAddress('asha@acme-research.example')[0]!;
    expect(ack.user).toBe(SENDER);
    expect(ack.raw).toMatch(/^Reply-To: support@sampledge.com/m);
    const done = (await http.patch(`/api/support/inbox/tickets/${t.id}`).set(agent).send({ status: 'RESOLVED' }).expect(200)).body;
    expect(done.status).toBe('RESOLVED');
    expect(done.memberEmail).toMatchObject({ kind: 'STATUS', state: 'SENT' });
    expect(mails).toHaveLength(5);
    await http.patch(`/api/support/inbox/tickets/${t.id}`).set(member).send({ status: 'CLOSED' }).expect(403);
  });

  it('a wrong mail server password keeps the ticket and says why the email failed', async () => {
    await saveIntegration(prisma, 'smtp', { user: SENDER, password: 'wrong-password-123' });
    const t = (await ticket(other).expect(201)).body;
    expect(t.emailState).toBe('FAILED');
    expect(t.emailError).toMatch(/rejected the sender email or password/);
    expect(t.emailError).not.toContain('wrong-password-123');
    expect(await prisma.supportTicket.count({ where: { id: t.id } })).toBe(1);
  });
});

describe('Support mailbox support@sampledge.com (ADR 0087)', () => {
  it('is a platform integration: only the operator admins see it, the password is sealed and never shown', async () => {
    const list = (await http.get('/api/platform/integrations').set(agent).expect(200)).body.integrations;
    const box = list.find((i: { key: string }) => i.key === 'support_mailbox');
    expect(box).toBeTruthy();
    expect(JSON.stringify(box)).toContain(SUPPORT_EMAIL);
    await http.get('/api/platform/integrations').set(member).expect(403);

    await http
      .put('/api/platform/integrations/support_mailbox')
      .set(agent)
      .send({ enabled: true, values: { password: SUPPORT_PASSWORD } })
      .expect(200);
    const row = await prisma.platformIntegration.findUnique({ where: { key: 'support_mailbox' } });
    expect(JSON.stringify(row)).not.toContain(SUPPORT_PASSWORD);
    const after = (await http.get('/api/platform/integrations').set(agent).expect(200)).body.integrations;
    expect(JSON.stringify(after)).not.toContain(SUPPORT_PASSWORD);
    const tested = (await http.post('/api/platform/integrations/support_mailbox/test').set(agent).send({}).expect(200)).body;
    expect(tested).toMatchObject({ ok: true });
    expect(tested.message).toContain(`Support emails will come from ${SUPPORT_EMAIL}`);
  });

  it('tickets go to support@ and the member gets a confirmation with the ticket number from support@', async () => {
    await saveIntegration(prisma, 'smtp', { user: SENDER, password: PASSWORD });
    await saveIntegration(prisma, 'support_mailbox', { password: SUPPORT_PASSWORD });
    const status = (await http.get('/api/support/email-status').set(member).expect(200)).body;
    expect(status).toMatchObject({ ready: true, mailbox: true, to: SUPPORT_EMAIL });
    mails.length = 0;

    const t = (await ticket(member).expect(201)).body;
    expect(t).toMatchObject({ emailState: 'SENT', memberEmail: { kind: 'RECEIVED', state: 'SENT' } });
    expect(mails).toHaveLength(2);
    const inbound = toSupport()[0]!;
    expect(inbound.user).toBe(SUPPORT_EMAIL);
    expect(inbound.raw).toMatch(/^Reply-To: asha@acme-research.example/m);

    const ack = toAddress('asha@acme-research.example')[0]!;
    expect(ack.user).toBe(SUPPORT_EMAIL);
    expect(ack.raw).toMatch(/^From: SampCode Support <support@sampledge.com>/m);
    expect(ack.raw).toMatch(new RegExp(`^Subject: \\[${t.number}\\] We received your support ticket`, 'm'));
    expect(ack.raw).toContain(`Ticket number: ${t.number}`);
    expect(ack.raw).toContain('within 24 to 48 hours');
    expect(ack.raw).not.toMatch(/^Reply-To:/m); // replies go straight to the From address, support@
    expect(ack.raw).not.toContain(SUPPORT_PASSWORD);

    // A status change with a message emails the member; notify: false changes it quietly.
    const moving = (
      await http
        .patch(`/api/support/inbox/tickets/${t.id}`)
        .set(agent)
        .send({ status: 'IN_PROGRESS', note: 'Fixing the vendor link now.' })
        .expect(200)
    ).body;
    expect(moving.memberEmail).toMatchObject({ kind: 'STATUS', state: 'SENT' });
    const update = toAddress('asha@acme-research.example')[1]!;
    expect(update.user).toBe(SUPPORT_EMAIL);
    expect(update.raw).toMatch(new RegExp(`^Subject: \\[${t.number}\\] Your support ticket is in progress`, 'm'));
    expect(update.raw).toContain('Fixing the vendor link now.');
    await http.patch(`/api/support/inbox/tickets/${t.id}`).set(agent).send({ status: 'RESOLVED', notify: false }).expect(200);
    expect(toAddress('asha@acme-research.example')).toHaveLength(2);
    const bell = await prisma.notification.findFirst({ where: { title: { contains: `${t.number}: resolved` } } });
    expect(bell).toBeTruthy();
  });

  it('a support chat reply is emailed to the member from support@', async () => {
    mails.length = 0;
    await http.post('/api/support/chat/messages').set(other).send({ body: 'Is there a way to export to SPSS?' }).expect(201);
    const conv = (await http.get('/api/support/inbox/chats').set(agent).expect(200)).body.find(
      (c: { member: { email: string } }) => c.member.email === `prog-${run}@test.zapx`,
    );
    await http
      .post(`/api/support/inbox/chats/${conv.id}/messages`)
      .set(agent)
      .send({ body: 'Yes: Data > Export > SPSS (.sav).' })
      .expect(201);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.to).toEqual([`prog-${run}@test.zapx`]);
    expect(mails[0]!.user).toBe(SUPPORT_EMAIL);
    expect(mails[0]!.raw).toContain('Subject: SampCode Support replied to your message');
    expect(mails[0]!.raw).toContain('Data > Export > SPSS (.sav).');
    // A second reply before the member reads the first: no second email.
    await http.post(`/api/support/inbox/chats/${conv.id}/messages`).set(agent).send({ body: 'And Excel too.' }).expect(201);
    expect(mails).toHaveLength(1);
  });

  it('a wrong support mailbox password keeps the ticket and says why', async () => {
    await saveIntegration(prisma, 'support_mailbox', { password: 'wrong-support-password' });
    const t = (await ticket(member).expect(201)).body;
    expect(t.emailState).toBe('FAILED');
    expect(t.memberEmail).toMatchObject({ kind: 'RECEIVED', state: 'FAILED' });
    expect(t.emailError).not.toContain('wrong-support-password');
    await clearIntegrations(prisma, 'support_mailbox');
  });
});
