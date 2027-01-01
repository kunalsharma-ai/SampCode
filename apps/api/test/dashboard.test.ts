/**
 * Dashboard summary and top-bar search: real counts, test responses left out, other organizations
 * and unassigned projects never counted.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.LOGIN_RATE_PER_MINUTE = '100';
});

import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { ensureLaunchCountry } from './support/launch-country';

const demo = JSON.parse(readFileSync(join(__dirname, '../../../docs/examples/demo-screener.json'), 'utf8'));
const run = `d${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let other: Record<string, string>;
let tenantId: string;
let surveyId: string;
let versionId: string;

async function register(tag: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${tag} ${run}`, name: 'Admin', email: `${tag}-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  return { Authorization: `Bearer ${reg.body.token as string}` };
}

async function addResponse(fields: Record<string, unknown>) {
  await prisma.response.create({
    data: {
      tenantId,
      surveyId,
      versionId,
      uid: randomUUID(),
      sessionTokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
      ...fields,
    },
  });
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  admin = await register('a');
  other = await register('b');
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
});

afterAll(async () => {
  await app?.close();
});

describe('dashboard', () => {
  it('is empty for a new organization', async () => {
    const d = (await http.get('/api/dashboard').set(admin).expect(200)).body;
    expect(d.projects).toBe(0);
    expect(d.surveys.total).toBe(0);
    expect(d.responses.total).toBe(0);
    expect(d.trend).toHaveLength(30);
    expect(d.recentSurveys).toEqual([]);
    expect(d.responses.avgCompletionSeconds).toBeNull();
  });

  it('counts surveys and real responses by outcome, device, mode and country, without test responses', async () => {
    const project = (await http.post('/api/projects').set(admin).send({ name: 'Brand tracker', client: 'Acme' }).expect(201)).body;
    surveyId = (await http.post(`/api/projects/${project.id}/surveys`).set(admin).send({ name: 'Brand health' }).expect(201)).body.id;
    await http.post(`/api/projects/${project.id}/surveys`).set(admin).send({ name: 'Ad recall' }).expect(201);
    await http.put(`/api/surveys/${surveyId}/draft`).set(admin).send({ definition: demo }).expect(200);
    await ensureLaunchCountry(http, surveyId, admin);
    versionId = (await http.post(`/api/surveys/${surveyId}/publish`).set(admin).expect(201)).body.version.id;

    const now = new Date();
    await addResponse({
      status: 'COMPLETE',
      startedAt: new Date(now.getTime() - 600_000),
      completedAt: now,
      device: 'mobile',
      country: 'us',
      mode: 'CAWI',
    });
    await addResponse({ status: 'COMPLETE', completedAt: now, device: 'desktop', country: 'GB', mode: 'CAPI', reviewState: 'PENDING' });
    await addResponse({ status: 'COMPLETE', completedAt: now, device: 'desktop', country: 'GB', mode: 'CATI', reviewState: 'REJECTED' });
    await addResponse({ status: 'TERMINATE', completedAt: now, device: 'tablet', country: 'GB' });
    await addResponse({ status: 'IN_PROGRESS' });
    await addResponse({ status: 'COMPLETE', completedAt: now, isTest: true, country: 'FR' });

    const d = (await http.get('/api/dashboard').set(admin).expect(200)).body;
    expect(d.projects).toBe(1);
    expect(d.surveys).toEqual({ total: 2, byStatus: { DRAFT: 1, LIVE: 1, PAUSED: 0, CLOSED: 0, INVOICING: 0 }, published: 1, archived: 0 });
    // Interview length: only the complete with a real start time counts (others finish "before" they start here).
    expect(d.responses.avgCompletionSeconds).toBe(600);
    expect(d.responses.total).toBe(5);
    expect(d.responses.byStatus).toMatchObject({ COMPLETE: 3, TERMINATE: 1, IN_PROGRESS: 1 });
    expect(d.responses.byDevice).toEqual({ desktop: 2, mobile: 1, tablet: 1, unknown: 1 });
    expect(d.responses.byMode).toEqual({ CAWI: 3, CAPI: 1, CATI: 1 });
    expect(d.responses.pendingReview).toBe(1);
    expect(d.responses.rejectedInReview).toBe(1);
    expect(d.responses.countries).toBe(2);
    expect(d.responses.topCountries[0]).toEqual({ code: 'GB', count: 3 });
    const today = d.trend[d.trend.length - 1];
    expect(today).toEqual({ date: now.toISOString().slice(0, 10), starts: 5, completes: 3 });
    const recent = d.recentSurveys.find((s: { id: string }) => s.id === surveyId);
    expect(recent).toMatchObject({ name: 'Brand health', status: 'LIVE', projectName: 'Brand tracker', responses: 5, completes: 3 });
  });

  it('never shows another organization’s data', async () => {
    const d = (await http.get('/api/dashboard').set(other).expect(200)).body;
    expect(d.projects).toBe(0);
    expect(d.responses.total).toBe(0);
    expect((await http.get('/api/dashboard/search?q=brand').set(other).expect(200)).body).toEqual({ projects: [], surveys: [] });
  });

  it('searches projects (by name or client) and surveys (by name or client)', async () => {
    const r = (await http.get('/api/dashboard/search?q=BRAND').set(admin).expect(200)).body;
    expect(r.projects.map((p: { name: string }) => p.name)).toEqual(['Brand tracker']);
    expect(r.surveys.map((s: { name: string }) => s.name)).toEqual(['Brand health']);
    const byClient = (await http.get('/api/dashboard/search?q=acme').set(admin).expect(200)).body;
    expect(byClient.projects).toHaveLength(1);
    // A survey is found by its client's name too (issue #141: surveys are filed by client).
    expect(byClient.surveys.map((s: { name: string }) => s.name).sort()).toEqual(['Ad recall', 'Brand health']);
    expect((await http.get('/api/dashboard/search?q=').set(admin).expect(200)).body).toEqual({ projects: [], surveys: [] });
  });

  it('gives the at-a-glance overview: live progress, what needs attention, companies, activity', async () => {
    const d = (await http.get('/api/dashboard').set(admin).expect(200)).body;
    const g = d.glance;
    expect(g.live).toEqual([{ id: surveyId, name: 'Brand health', responses: 5, completes: 3, target: null }]);
    expect(g.field).toEqual({ completes: 0, target: 0, surveys: 0 });
    // One complete waits for review; the other survey was never launched.
    expect(g.attention.find((a: { kind: string }) => a.kind === 'review')).toMatchObject({
      count: 1,
      surveys: [{ id: surveyId, name: 'Brand health' }],
    });
    expect(g.attention.find((a: { kind: string }) => a.kind === 'unlaunched')).toMatchObject({ count: 1 });
    expect(g.companies).toEqual({ clients: 0, vendors: 0, both: 0 });
    expect(g.automation).toEqual({ rules: 0, enabled: 0, lastFiredAt: null });
    expect(g.calls).toEqual({ waiting: 0, callbacks: 0, last7Days: 0 });
    expect(g.completesThisMonth).toBe(3);
    expect(g.week.starts).toBe(5);
    expect(
      g.activity.some(
        (e: { action: string; entityId: string; who: string }) =>
          e.action === 'survey.publish' && e.entityId === surveyId && e.who === 'Admin',
      ),
    ).toBe(true);
    // Another organization sees none of it.
    const o = (await http.get('/api/dashboard').set(other).expect(200)).body.glance;
    expect(o.live).toEqual([]);
    expect(o.activity).toEqual([]);
  });

  it('gives a survey its own dashboard numbers, for its organization only', async () => {
    const o = (await http.get(`/api/dashboard/surveys/${surveyId}`).set(admin).expect(200)).body;
    expect(o.trend).toHaveLength(30);
    expect(o.trend[o.trend.length - 1]).toMatchObject({ starts: 5, completes: 3 });
    expect(o.client).toEqual({ id: null, name: 'Acme' });
    expect(o.vendors).toEqual([{ id: null, name: null, code: null, companyId: null, status: null, starts: 5, completes: 3 }]);
    expect(o.countries[0]).toEqual({ code: 'GB', count: 3 });
    expect(o.invitations).toBeNull();
    expect(o.activity.map((e: { action: string }) => e.action)).toContain('survey.publish');
    await http.get(`/api/dashboard/surveys/${surveyId}`).set(other).expect(404);
  });

  it('gives a company its own dashboard: profile, its surveys as client, activity', async () => {
    const company = (
      await http
        .post('/api/companies')
        .set(admin)
        .send({ kind: 'CLIENT', name: `Globex ${run}`, contactName: 'Hank Scorpio', email: 'hank@globex.test', country: 'US' })
        .expect(201)
    ).body;
    const project = (await http.post('/api/projects').set(admin).send({ name: 'Globex tracker', clientId: company.id }).expect(201)).body;
    const s = (await http.post(`/api/projects/${project.id}/surveys`).set(admin).send({ name: 'Globex pulse' }).expect(201)).body;
    const c = (await http.get(`/api/dashboard/companies/${company.id}`).set(admin).expect(200)).body;
    expect(c.company).toMatchObject({
      id: company.id,
      kind: 'CLIENT',
      name: `Globex ${run}`,
      contactName: 'Hank Scorpio',
      email: 'hank@globex.test',
      endLinksSet: 0,
    });
    expect(c.company).not.toHaveProperty('staticUrls');
    expect(c.company).not.toHaveProperty('security');
    expect(c.asClient.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect(c.asVendor).toEqual([]);
    expect(c.activity.map((e: { action: string }) => e.action)).toContain('company.create');
    await http.get(`/api/dashboard/companies/${company.id}`).set(other).expect(404);
    const d = (await http.get('/api/dashboard').set(admin).expect(200)).body;
    expect(d.glance.companies).toEqual({ clients: 1, vendors: 0, both: 0 });
  });
});
