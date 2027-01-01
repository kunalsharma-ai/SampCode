/**
 * Kunal (2027-01-01): every SampCode survey should show up in Supply360's Projects section the moment it goes live,
 * the way SampTrek projects do (ADR 0096). Supply360 reads SampCode with an API key and takes the surveys that have
 * its vendor (S360); SampCode puts that vendor on each survey at its first publish and tells Supply360 at once
 * through a webhook.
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

const run = `s36${Date.now().toString(36)}`;
const S360 = 'https://samp360.example/api/v1/r/sampledge/sampcode';
const HOOK = 'https://samp360.example/api/v1/webhooks/sampcode/sampledge/6f1c2b9e';
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let prisma: PrismaService;
let companyId: string;

const definition = {
  schemaVersion: 1,
  title: 'Supply360 study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  companyId = (
    await http
      .post('/api/companies')
      .set(auth)
      .send({
        kind: 'VENDOR',
        name: 'Supply360',
        code: 'S360',
        contactName: 'Supply team',
        email: 'team@supply.test',
        country: 'India',
        phone: '9876543210',
        website: 'https://samp360.example',
        staticUrls: {
          complete: `${S360}/complete?uid=[UID]`,
          terminate: `${S360}/terminate?uid=[UID]`,
          quota_full: `${S360}/quota-full?uid=[UID]`,
          security_reject: `${S360}/security?uid=[UID]`,
        },
      })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
});

/** A survey with vendor Alpha (offered LOI 12, IR 40 in India) and India as its country, not yet published. */
async function draftSurvey(name: string, target: number | null = 300) {
  const project = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `${name} ${run}` })
      .expect(201)
  ).body;
  const alpha = (
    await http
      .post(`/api/projects/${project.id}/vendors`)
      .set(auth)
      .send({
        name: 'Alpha',
        code: 'ALPHA',
        staticUrls: { complete: 'https://alpha.example/c?id=[UID]' },
        offers: [{ country: 'IN', language: 'en', targetGroup: 'Gen pop 18+', loi: 12, ir: 40, cpi: 2, completes: 100 }],
      })
      .expect(201)
  ).body;
  const s = (await http.post(`/api/projects/${project.id}/surveys`).set(auth).send({ name }).expect(201)).body;
  await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);
  await http
    .put(`/api/surveys/${s.id}/countries`)
    .set(auth)
    .send({ linkMode: 'COMMON', list: [{ code: 'IN', target, vendorIds: [alpha.id] }] })
    .expect(200);
  return { surveyId: s.id as string, projectId: project.id as string };
}

const projectVendors = async (projectId: string) =>
  (await http.get(`/api/projects/${projectId}/vendors`).set(auth).expect(200)).body as Array<{
    id: string;
    code: string;
    offers: Array<Record<string, unknown>>;
  }>;

describe('Settings > Supply360', () => {
  it('refuses to turn on without a complete Supply360 vendor', async () => {
    const res = await http.put('/api/supply360').set(auth).send({ enabled: true, companyId: null }).expect(400);
    expect(res.body.message).toMatch(/Companies list/);
  });

  it('a survey published while Supply360 is off is not touched', async () => {
    const { surveyId, projectId } = await draftSurvey('Before');
    const pub = await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(pub.body.supply360).toBeUndefined();
    expect((await projectVendors(projectId)).map((v) => v.code)).toEqual(['ALPHA']);
  });

  it('turns on with the vendor and makes the webhook, showing its secret once', async () => {
    const res = await http
      .put('/api/supply360')
      .set(auth)
      .send({ enabled: true, companyId, webhookUrl: HOOK, defaultCpi: 1.25 })
      .expect(200);
    expect(res.body.ready).toBe(true);
    expect(res.body.webhookSecret).toMatch(/^whsec_/);
    expect(res.body.webhook).toMatchObject({ url: HOOK, active: true });
    expect(res.body.webhook.events.sort()).toEqual([
      'response.finished',
      'response.review_decided',
      'survey.published',
      'survey.status_changed',
    ]);
    // Saving again keeps the webhook and never shows the secret again.
    const again = await http.put('/api/supply360').set(auth).send({ enabled: true, companyId, defaultCpi: 1.25 }).expect(200);
    expect(again.body.webhookSecret).toBeNull();
    expect(again.body.webhook.id).toBe(res.body.webhook.id);
    const hooks = (await http.get('/api/webhooks').set(auth).expect(200)).body as Array<{ url: string }>;
    expect(hooks.filter((h) => h.url === HOOK)).toHaveLength(1);
  });

  it('puts Supply360 on the survey at its first publish, with an offer, and tells Supply360 at once', async () => {
    const { surveyId, projectId } = await draftSurvey('Launch');
    const pub = await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(pub.body.supply360.outcome).toBe('SENT');

    const s360 = (await projectVendors(projectId)).find((v) => v.code === 'S360');
    expect(s360).toBeTruthy();
    expect(s360!.offers).toEqual([
      { country: 'IN', language: 'en', targetGroup: 'Gen pop 18+', loi: 12, ir: 40, cpi: 1.25, completes: 300 },
    ]);
    const countries = (await http.get(`/api/surveys/${surveyId}/countries`).set(auth).expect(200)).body;
    expect(countries.list[0].vendorIds).toContain(s360!.id);

    // What Supply360 reads: its live link in India, with LOI, IR and CPI of its offer.
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const mine = links.countries.list[0].live.find((l: { code: string }) => l.code === 'S360');
    expect(mine.template).toContain(`vid=S360`);
    expect(mine.template).toMatch(/&uid=$/);
    expect(mine.offer).toMatchObject({ loi: 12, ir: 40, cpi: 1.25, completes: 300 });

    // The survey.published event queued for the Supply360 webhook is the one in the log.
    const view = (await http.get('/api/supply360').set(auth).expect(200)).body;
    const row = view.handoffs.find((h: { surveyId: string }) => h.surveyId === surveyId);
    expect(row).toMatchObject({ outcome: 'SENT', trigger: 'publish', countries: ['IN'], attempts: 1 });
    expect(row.delivery.state).toBe('PENDING');
    const d = await prisma.webhookDelivery.findUnique({ where: { id: row.delivery.id } });
    expect(d!.webhookId).toBe(view.webhook.id);
    expect(d!.event).toBe('survey.published');
    expect((d!.payload as { data: Record<string, unknown> }).data).toMatchObject({ surveyId, firstPublish: true });

    // Publishing again hands nothing over again.
    await http
      .put(`/api/surveys/${surveyId}/draft`)
      .set(auth)
      .send({ definition: { ...definition, title: 'v2' } })
      .expect(200);
    const re = await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(re.body.supply360).toBeUndefined();
    expect(await prisma.supply360Handoff.count({ where: { surveyId } })).toBe(1);
  });

  it('Send again puts a removed Supply360 back and tells only Supply360', async () => {
    const { surveyId, projectId } = await draftSurvey('Resend');
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    const s360 = (await projectVendors(projectId)).find((v) => v.code === 'S360')!;
    await http.delete(`/api/vendors/${s360.id}`).set(auth).expect(204);
    const other = await http
      .post('/api/webhooks')
      .set(auth)
      .send({ url: 'https://other.example/hook', events: ['survey.status_changed'] })
      .expect(201);

    const res = await http.post(`/api/supply360/surveys/${surveyId}/send`).set(auth).expect(201);
    expect(res.body.outcome).toBe('SENT');
    const back = (await projectVendors(projectId)).find((v) => v.code === 'S360');
    expect(back?.id).toBe(s360.id);
    const otherDeliveries = await prisma.webhookDelivery.count({ where: { webhookId: other.body.id } });
    expect(otherDeliveries).toBe(0);
    const view = (await http.get('/api/supply360').set(auth).expect(200)).body;
    const row = view.handoffs.find((h: { surveyId: string }) => h.surveyId === surveyId);
    expect(row).toMatchObject({ trigger: 'resend', attempts: 2 });
    const d = await prisma.webhookDelivery.findUnique({ where: { id: row.delivery.id } });
    expect(d!.event).toBe('survey.status_changed');
    expect((d!.payload as { data: Record<string, unknown> }).data).toMatchObject({ surveyId, from: 'LIVE', to: 'LIVE' });
    await http.delete(`/api/webhooks/${other.body.id}`).set(auth).expect(204);
  });

  it('Send all live surveys brings the ones published before Supply360 was on', async () => {
    const res = await http.post('/api/supply360/send-all-live').set(auth).expect(201);
    expect(res.body.total).toBeGreaterThanOrEqual(3);
    expect(res.body.failed).toBe(0);
    const before = await prisma.survey.findFirst({ where: { name: 'Before', project: { name: `Before ${run}` } } });
    expect((await projectVendors(before!.projectId)).map((v) => v.code).sort()).toEqual(['ALPHA', 'S360']);
  });

  it('makes the read-only key Supply360 reads with; a new one replaces it', async () => {
    const first = (await http.post('/api/supply360/api-key').set(auth).expect(201)).body;
    expect(first.key).toMatch(/^zapx_/);
    const key = { Authorization: `Bearer ${first.key}` };
    const list = (await http.get('/api/surveys?sort=created&pageSize=100&page=1').set(key).expect(200)).body;
    expect(list.items.length).toBeGreaterThan(0);
    // The key can't open Settings > Supply360 or change anything.
    await http.get('/api/supply360').set(key).expect(403);
    const second = (await http.post('/api/supply360/api-key').set(auth).expect(201)).body;
    await http.get('/api/surveys').set(key).expect(401);
    await http
      .get('/api/surveys')
      .set({ Authorization: `Bearer ${second.key}` })
      .expect(200);
    const view = (await http.get('/api/supply360').set(auth).expect(200)).body;
    expect(view.apiKey.prefix).toBe(second.prefix);
  });

  it('a publish whose handoff fails still goes live, and the log says why', async () => {
    await prisma.company.update({ where: { id: companyId }, data: { phone: null } });
    const { surveyId } = await draftSurvey('Broken');
    const pub = await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(pub.body.supply360.outcome).toBe('FAILED');
    expect(pub.body.supply360.message).toMatch(/not complete on the Companies page/);
    const s = (await http.get(`/api/surveys/${surveyId}`).set(auth).expect(200)).body;
    expect(s.status).toBe('LIVE');
    await prisma.company.update({ where: { id: companyId }, data: { phone: '9876543210' } });
  });

  it('without a webhook Supply360 picks the survey up at its next sync', async () => {
    const off = await http.put('/api/supply360').set(auth).send({ enabled: true, companyId, webhookUrl: null }).expect(200);
    expect(off.body.webhook).toBeNull();
    const { surveyId } = await draftSurvey('No hook', null);
    const pub = await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    expect(pub.body.supply360.outcome).toBe('SYNC');
    expect(pub.body.supply360.message).toMatch(/next sync/);
  });
});
