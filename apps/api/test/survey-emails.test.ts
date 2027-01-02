/**
 * Branded survey emails (ADR 0104): templates per panel brand (Settings > Email > Survey emails), branded
 * invitation waves and reminders, the branded completion email, and notices to a wave (reward only for
 * accepted completes).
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
import { PrismaService } from '../src/common/prisma.service';
import { DistributionService } from '../src/distribution/distribution.service';
import type { EmailProvider, OutgoingEmail } from '../src/distribution/mailer';
import { ensureLaunchCountry } from './support/launch-country';

const run = `sem${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let surveyId: string;

class FakeMail implements EmailProvider {
  readonly name = 'fake';
  sent: OutgoingEmail[] = [];
  async send(mail: OutgoingEmail) {
    this.sent.push(mail);
  }
}
const mail = new FakeMail();

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  surveyId = (
    await http
      .post('/api/surveys')
      .set(admin)
      .send({ name: 'EV study', experience: { panel: 't2o', audience: 'consumer', topic: 'automotive' } })
      .expect(201)
  ).body.id;
  await http
    .put(`/api/surveys/${surveyId}/draft`)
    .set(admin)
    .send({
      definition: {
        schemaVersion: 1,
        title: 'Electric vehicles and you',
        pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Anything to add?' }] }],
      },
    })
    .expect(200);
  const draft = (await http.get(`/api/surveys/${surveyId}/draft`).set(admin).expect(200)).body;
  const presentation = { ...draft.version.presentation, experience: { ...draft.version.presentation.experience, minutes: 8 } };
  await http.put(`/api/surveys/${surveyId}/draft/presentation`).set(admin).send({ presentation }).expect(200);
  await ensureLaunchCountry(http, surveyId, admin);
  await http.post(`/api/surveys/${surveyId}/publish`).set(admin).expect(201);
});

afterAll(async () => {
  await app?.close();
});

describe('survey email templates', () => {
  it('saves, validates and resets a template per panel brand and kind', async () => {
    expect((await http.get('/api/survey-emails').set(admin).expect(200)).body).toMatchObject({ saved: {} });
    const template = {
      subject: 'Hi {{first_name}}, new survey',
      preheader: '',
      heading: 'New survey',
      body: 'Hi {{first_name}},\n\nTake {{survey_title}}.',
      button: 'Start',
    };
    await http
      .put('/api/survey-emails/t2o/invitation')
      .set(admin)
      .send({ template: { ...template, subject: 'Hi {{name}}' } })
      .expect(400);
    await http
      .put('/api/survey-emails/t2o/invitation')
      .set(admin)
      .send({ template: { ...template, button: '' } })
      .expect(400);
    await http.put('/api/survey-emails/xyz/invitation').set(admin).send({ template }).expect(400);
    const saved = (await http.put('/api/survey-emails/t2o/invitation').set(admin).send({ template }).expect(200)).body;
    expect(saved.saved.t2o.invitation.subject).toBe('Hi {{first_name}}, new survey');
    const reset = (await http.delete('/api/survey-emails/mfr/completion').set(admin).expect(200)).body;
    expect(reset.saved.t2o.invitation).toBeTruthy();
  });

  it('logs a test email with HTML (and says when no mail server is set up)', async () => {
    const r = (
      await http.post('/api/survey-emails/test').set(admin).send({ brand: 'mho', kind: 'reminder_1', audience: 'hcp' }).expect(200)
    ).body;
    expect(typeof r.ok).toBe('boolean');
    const m = await prisma.emailMessage.findFirstOrThrow({
      where: { toEmail: `admin-${run}@test.zapx`, event: 'test' },
      orderBy: { createdAt: 'desc' },
    });
    expect(m.subject).toMatch(/^\[Test\] Reminder: /);
    expect(m.html).toContain('/survey-brands/mho-logo.png');
    expect(m.html).toContain('support@myhealthopinions.com');
  });
});

describe('branded waves', () => {
  let waveId: string;
  const mine = async (at: Date) => {
    const from = mail.sent.length;
    await app.get(DistributionService).pass(mail, at);
    return mail.sent.slice(from).filter((m) => m.text.includes(`/s/${surveyId}`));
  };

  it('sends branded invitations and reminder 1, 2 and final', async () => {
    await http
      .post(`/api/surveys/${surveyId}/contacts/import`)
      .set(admin)
      .send({ csv: 'email,name\nasha@example.com,Asha Rao\nchen@example.com,Chen Li\n' })
      .expect(201);
    const t0 = new Date(Date.now() + 3_600_000);
    await app.get(DistributionService).pass(mail, new Date(t0.getTime() - 1000));
    waveId = (
      await http
        .post(`/api/surveys/${surveyId}/distributions`)
        .set(admin)
        .send({
          name: 'Branded wave',
          design: 'branded',
          emailValues: { deadline: '15 January 2027', reward: '50 points' },
          sendAt: t0.toISOString(),
          reminderDays: 2,
          maxReminders: 3,
        })
        .expect(201)
    ).body.id;
    const waves = (await http.get(`/api/surveys/${surveyId}/distributions`).set(admin).expect(200)).body;
    expect(waves.items[0]).toMatchObject({ design: 'branded', subject: 'Hi {{first_name}}, new survey' });

    const first = await mine(new Date(t0.getTime() + 1000));
    expect(first.map((m) => m.subject).sort()).toEqual(['Hi Asha, new survey', 'Hi Chen, new survey']);
    expect(first[0]!.html).toContain('/survey-brands/t2o-logo.png');
    expect(first[0]!.html).toContain('>Start</a>');
    expect(first[0]!.html).toContain('uid=inv-');
    expect(first[0]!.text).toContain('Unsubscribe: ');
    expect(first[0]!.unsubscribeUrl).toContain('/api/public/unsubscribe/inv-');

    // Asha completes through her link; Chen gets every reminder.
    const asha = first.find((m) => m.to.email === 'asha@example.com')!;
    const link = new URL(asha.text.match(/https?:\/\/\S+\/s\/\S+/)![0]);
    const s = (
      await http
        .post(`/api/public/s/${surveyId}/start`)
        .send({ query: Object.fromEntries(link.searchParams) })
        .expect(200)
    ).body;
    await http
      .post(`/api/public/r/${s.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: 'Fine' } })
      .expect(200);

    const day = 24 * 3_600_000;
    const r1 = await mine(new Date(t0.getTime() + 2 * day + 5000));
    expect(r1.map((m) => [m.to.email, m.subject])).toEqual([['chen@example.com', 'Reminder: Electric vehicles and you is still open']]);
    expect(r1[0]!.html).toContain('15 January 2027');
    expect(r1[0]!.html).toContain('about 8 minutes');
    const r2 = await mine(new Date(t0.getTime() + 4 * day + 10_000));
    expect(r2.map((m) => m.subject)).toEqual(['Still time to share your opinion']);
    const r3 = await mine(new Date(t0.getTime() + 6 * day + 15_000));
    expect(r3.map((m) => m.subject)).toEqual(['Last reminder: Electric vehicles and you']);
    expect(await mine(new Date(t0.getTime() + 20 * day))).toHaveLength(0);
  });

  it('sends notices: reward only to accepted completes (once), closed only to people who did not finish', async () => {
    await http.post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`).set(admin).send({ kind: 'reward' }).expect(400);
    await http.post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`).set(admin).send({ kind: 'invitation' }).expect(400);
    expect(
      (
        await http
          .post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`)
          .set(admin)
          .send({ kind: 'reward', values: { reward: '50 points' } })
          .expect(200)
      ).body,
    ).toEqual({ queued: 0, skipped: 0 });
    await prisma.response.updateMany({ where: { surveyId, status: 'COMPLETE' }, data: { reviewState: 'ACCEPTED' } });
    const reward = (
      await http
        .post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`)
        .set(admin)
        .send({ kind: 'reward', values: { reward: '50 points' } })
        .expect(200)
    ).body;
    expect(reward).toEqual({ queued: 1, skipped: 0 });
    const again = (
      await http
        .post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`)
        .set(admin)
        .send({ kind: 'reward', values: { reward: '50 points' } })
        .expect(200)
    ).body;
    expect(again).toEqual({ queued: 0, skipped: 1 });
    const rewardMail = await prisma.emailMessage.findFirstOrThrow({ where: { surveyId, event: 'survey_reward' } });
    expect(rewardMail).toMatchObject({ toEmail: 'asha@example.com', subject: 'Your response to Electric vehicles and you was approved' });
    expect(rewardMail.html).toContain('Reward: 50 points.');

    const closed = (
      await http.post(`/api/surveys/${surveyId}/distributions/${waveId}/notice`).set(admin).send({ kind: 'expiry' }).expect(200)
    ).body;
    expect(closed).toEqual({ queued: 1, skipped: 0 });
    expect((await prisma.emailMessage.findFirstOrThrow({ where: { surveyId, event: 'survey_expiry' } })).toEmail).toBe('chen@example.com');
  });
});
