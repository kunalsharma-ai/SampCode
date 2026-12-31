/**
 * Viewers watch the live status of the surveys picked for them (Kunal 2026-12-30, ADR 0080): Users & permissions
 * takes their email (the sign-in), the surveys they may see and an access period; they reach only the survey status
 * dashboard (counts per survey), never surveys, vendors, responses, reports, exports or settings.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { ensureLaunchCountry } from './support/launch-country';

const demo = JSON.parse(readFileSync(join(__dirname, '../../../docs/examples/demo-screener.json'), 'utf8'));
const run = `vs${Date.now().toString(36)}`;
const DAY = 86_400_000;

let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let tenantId: string;
let shared: string;
let other: string;
let draft: string;
let projectId: string;
let vendorId: string;

async function login(email: string, password = 'viewer-password-1') {
  const r = await http.post('/api/auth/login').send({ email, password }).expect(200);
  return { Authorization: `Bearer ${r.body.token}` };
}

async function viewer(extra: Record<string, unknown> = {}) {
  const email = `viewer-${Math.random().toString(36).slice(2, 8)}-${run}@test.zapx`;
  const made = (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: 'Client viewer', email, password: 'viewer-password-1', role: 'VIEWER', ...extra })
      .expect(201)
  ).body;
  return { ...made, email, headers: await login(email) };
}

async function published(name: string) {
  const id = (await http.post('/api/surveys').set(admin).send({ name }).expect(201)).body.id as string;
  await http.put(`/api/surveys/${id}/draft`).set(admin).send({ definition: demo }).expect(200);
  await ensureLaunchCountry(http, id, admin);
  await http.post(`/api/surveys/${id}/publish`).set(admin).expect(201);
  return id;
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Status ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
  shared = await published('Brand tracker');
  other = await published('Secret concept test');
  draft = (await http.post('/api/surveys').set(admin).send({ name: 'Not launched yet' }).expect(201)).body.id;
  const s = await prisma.survey.findUniqueOrThrow({ where: { id: shared } });
  projectId = s.projectId;
  await prisma.survey.update({ where: { id: shared }, data: { targetCompletes: 10 } });
  vendorId = (await http.post(`/api/projects/${projectId}/vendors`).set(admin).send({ name: 'Acme Panel Ltd', code: 'ACME' }).expect(201))
    .body.id;

  // 3 completes, 2 terminates, 1 over quota, 1 quality fail, 1 in progress, 1 drop-out, and a test complete (left out).
  const statuses = ['COMPLETE', 'COMPLETE', 'COMPLETE', 'TERMINATE', 'TERMINATE', 'QUOTA_FULL', 'QUALITY_FAIL', 'IN_PROGRESS', 'PARTIAL'];
  await prisma.response.createMany({
    data: [
      ...statuses.map((status, i) => ({
        tenantId,
        surveyId: shared,
        versionId: s.liveVersionId!,
        vendorId,
        uid: `r${i}`,
        status: status as 'COMPLETE',
        sessionTokenHash: `${run}-${i}`,
      })),
      {
        tenantId,
        surveyId: shared,
        versionId: s.liveVersionId!,
        uid: 'test',
        isTest: true,
        status: 'COMPLETE',
        sessionTokenHash: `${run}-t`,
      },
    ],
  });
  // One entry turned away by a security check before an interview began: a click and a quality terminate.
  await prisma.redirectEvent.create({
    data: { tenantId, surveyId: shared, vendorId, uid: 'gate', status: 'security_reject', statusWord: 'security', source: 'static' },
  });
});

afterAll(async () => {
  await app?.close();
});

describe('creating a viewer (ADR 0080)', () => {
  it('lists every survey with its status to pick from, for administrators only', async () => {
    const list = (await http.get('/api/users/survey-options').set(admin).expect(200)).body as Array<{ id: string; status: string }>;
    expect(list.map((s) => s.id)).toEqual(expect.arrayContaining([shared, other, draft]));
    expect(list.find((s) => s.id === shared)?.status).toBe('LIVE');
    const v = await viewer({ surveyIds: [shared] });
    await http.get('/api/users/survey-options').set(v.headers).expect(403);
  });

  it('keeps the email as the sign-in, the picked surveys, the period, and no permissions grid', async () => {
    const until = new Date(Date.now() + 30 * DAY).toISOString();
    const v = await viewer({ surveyIds: [shared, draft], accessExpiresAt: until, access: { surveys: ['view'] } });
    expect(v).toMatchObject({ role: 'VIEWER', projectScope: 'ASSIGNED', access: null, surveyIds: [shared, draft] });
    expect(new Date(v.accessExpiresAt).toISOString()).toBe(until);
    const row = (await http.get('/api/users').set(admin).expect(200)).body.find((u: { id: string }) => u.id === v.id);
    expect(row.surveyIds.sort()).toEqual([shared, draft].sort());

    // Changing the list replaces it, and is audited.
    await http
      .patch(`/api/users/${v.id}`)
      .set(admin)
      .send({ surveyIds: [other] })
      .expect(200);
    const after = (await http.get('/api/users').set(admin).expect(200)).body.find((u: { id: string }) => u.id === v.id);
    expect(after.surveyIds).toEqual([other]);
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { tenantId, action: 'user.surveys_update', entityId: v.id } });
    expect(audit.data).toMatchObject({ after: { surveyIds: [other] } });
  });

  it('refuses surveys of another organization and lists only for viewers', async () => {
    const outsider = await http
      .post('/api/auth/register')
      .send({ organization: `Else ${run}`, name: 'Else', email: `else-${run}@test.zapx`, password: 'correct-horse-battery' })
      .expect(201);
    const theirs = (
      await http
        .post('/api/surveys')
        .set({ Authorization: `Bearer ${outsider.body.token}` })
        .send({ name: 'Theirs' })
        .expect(201)
    ).body.id;
    const v = await viewer({ surveyIds: [shared] });
    await http
      .patch(`/api/users/${v.id}`)
      .set(admin)
      .send({ surveyIds: [theirs] })
      .expect(400);
    const p = (
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: 'P', email: `p-${run}@test.zapx`, password: 'viewer-password-1', role: 'PROGRAMMER' })
        .expect(201)
    ).body;
    await http
      .patch(`/api/users/${p.id}`)
      .set(admin)
      .send({ surveyIds: [shared] })
      .expect(400);
  });
});

describe('survey status dashboard', () => {
  it('shows only the picked surveys, with counts and rates and nothing else', async () => {
    const v = await viewer({ surveyIds: [shared, draft] });
    const body = (await http.get('/api/viewer/surveys').set(v.headers).expect(200)).body;
    // The draft is ticked but hidden (ADR 0082): viewers only see Live, On hold and Closed surveys.
    expect(body.surveys.map((s: { id: string }) => s.id)).toEqual([shared]);
    const row = body.surveys.find((s: { id: string }) => s.id === shared);
    expect(row).toMatchObject({
      name: 'Brand tracker',
      status: 'LIVE',
      published: true,
      target: 10,
      progress: 30,
      counts: { clicks: 10, completes: 3, terminates: 2, overQuota: 1, qualityTerminates: 2, inProgress: 1, dropOuts: 1 },
      incidence: 60,
      conversion: 30,
    });
    expect(body.totals).toMatchObject({ clicks: 10, completes: 3 });
    // Counts only: no vendor or client names, links, project or respondents.
    const text = JSON.stringify(body);
    expect(text).not.toContain('Acme Panel');
    expect(text).not.toContain('ACME');
    expect(text).not.toContain(vendorId);
    expect(text).not.toContain(projectId);
    expect(text).not.toContain('Secret concept test');
    expect(text).not.toContain('Not launched yet');
    expect(text).not.toMatch(/https?:\/\//);
  });

  it('keeps viewers out of everything else, server-side', async () => {
    const v = await viewer({ surveyIds: [shared] });
    const refused = [
      `/api/surveys/${shared}`,
      '/api/surveys',
      '/api/projects',
      `/api/projects/${projectId}/vendors`,
      `/api/surveys/${shared}/fieldwork`,
      `/api/surveys/${shared}/responses`,
      `/api/surveys/${shared}/export`,
      `/api/surveys/${shared}/links`,
      `/api/surveys/${shared}/invoice`,
      '/api/business-reports/vendor',
      '/api/companies',
      '/api/dashboard',
      '/api/users',
    ];
    for (const url of refused) {
      const r = await http.get(url).set(v.headers);
      expect([url, r.status]).toEqual([url, 403]);
    }
    expect((await http.get(`/api/surveys/${shared}`).set(v.headers)).body.code).toBe('VIEWER_STATUS_ONLY');
    await http.post(`/api/surveys/${shared}/status`).set(v.headers).send({ status: 'PAUSED' }).expect(403);
    await http.post('/api/api-keys').set(v.headers).send({ name: 'x', role: 'VIEWER' }).expect(403);
    // Their own account still works.
    await http.get('/api/auth/me').set(v.headers).expect(200);
    await http.get('/api/me/account').set(v.headers).expect(200);
  });

  it('stops at the end of the access period', async () => {
    const v = await viewer({ surveyIds: [shared], accessExpiresAt: new Date(Date.now() + DAY).toISOString() });
    await http.get('/api/viewer/surveys').set(v.headers).expect(200);
    await http
      .patch(`/api/users/${v.id}`)
      .set(admin)
      .send({ accessExpiresAt: new Date(Date.now() - 1000).toISOString() })
      .expect(200);
    expect((await http.get('/api/viewer/surveys').set(v.headers).expect(401)).body.code).toBe('ACCESS_EXPIRED');
  });

  it('leaves read-only API keys of programmers and administrators working as before', async () => {
    const key = (await http.post('/api/api-keys').set(admin).send({ name: 'Read only', role: 'VIEWER' }).expect(201)).body.key;
    const kh = { Authorization: `Bearer ${key}` };
    await http.get(`/api/surveys/${shared}`).set(kh).expect(200);
    await http.get(`/api/projects/${projectId}/vendors`).set(kh).expect(200);
    await http.post(`/api/surveys/${shared}/publish`).set(kh).expect(403);
  });
});

describe('only ticked surveys, only Live, On hold or Closed (ADR 0082)', () => {
  const ids = async (h: Record<string, string>) =>
    ((await http.get('/api/viewer/surveys').set(h).expect(200)).body.surveys as Array<{ id: string }>).map((s) => s.id).sort();

  it('never shows another survey of the same project', async () => {
    // A second survey added to the shared survey's project: before ADR 0082 the viewer saw it too.
    const sibling = (await http.post(`/api/projects/${projectId}/surveys`).set(admin).send({ name: 'Sibling in same project' }).expect(201))
      .body.id as string;
    await http.put(`/api/surveys/${sibling}/draft`).set(admin).send({ definition: demo }).expect(200);
    await ensureLaunchCountry(http, sibling, admin);
    await http.post(`/api/surveys/${sibling}/publish`).set(admin).expect(201);
    const v = await viewer({ surveyIds: [shared] });
    expect(await ids(v.headers)).toEqual([shared]);
    const body = (await http.get('/api/viewer/surveys').set(v.headers).expect(200)).body;
    expect(JSON.stringify(body)).not.toContain('Sibling in same project');
    // Project membership no longer carries the pick.
    expect(await prisma.projectMember.count({ where: { userId: v.id } })).toBe(0);
  });

  it('hides a ticked survey while it is a draft or being invoiced, and shows it while Live, On hold or Closed', async () => {
    const s = await published('Status walk');
    const v = await viewer({ surveyIds: [s] });
    expect(await ids(v.headers)).toEqual([s]);
    for (const [status, seen] of [
      ['PAUSED', true],
      ['CLOSED', true],
      ['INVOICING', false],
      ['DRAFT', false],
      ['LIVE', true],
    ] as const) {
      await prisma.survey.update({ where: { id: s }, data: { status } });
      expect([status, await ids(v.headers)]).toEqual([status, seen ? [s] : []]);
    }
  });

  it('turns old project memberships into picks only where the project holds one survey', async () => {
    const single = await published('Single survey project');
    const v = await viewer({ surveyIds: [] });
    const singleProject = (await prisma.survey.findUniqueOrThrow({ where: { id: single } })).projectId;
    // The old way of storing picks: membership of the survey's project.
    for (const p of [singleProject, projectId]) await prisma.projectMember.create({ data: { projectId: p, userId: v.id, tenantId } });
    expect(await ids(v.headers)).toEqual([single]);
    expect(await prisma.projectMember.count({ where: { userId: v.id } })).toBe(0);
    const row = (await http.get('/api/users').set(admin).expect(200)).body.find((u: { id: string }) => u.id === v.id);
    expect(row.surveyIds).toEqual([single]);
  });

  it('drops the picks when the member stops being a viewer, and refuses API keys of viewers', async () => {
    const email = `p2v-${run}@test.zapx`;
    const p = (
      await http
        .post('/api/users')
        .set(admin)
        .send({ name: 'Was programmer', email, password: 'viewer-password-1', role: 'PROGRAMMER' })
        .expect(201)
    ).body;
    const ph = await login(email);
    const key = (await http.post('/api/api-keys').set(ph).send({ name: 'old', role: 'VIEWER' }).expect(201)).body.key as string;
    await http
      .get('/api/viewer/surveys')
      .set({ Authorization: `Bearer ${key}` })
      .expect(200);
    await prisma.user.update({ where: { id: p.id }, data: { role: 'VIEWER', projectScope: 'ASSIGNED' } });
    await prisma.surveyViewer.create({ data: { surveyId: shared, userId: p.id, tenantId } });
    await http
      .get('/api/viewer/surveys')
      .set({ Authorization: `Bearer ${key}` })
      .expect(401);
    expect(await prisma.surveyViewer.count({ where: { userId: p.id } })).toBe(1);
    await http.patch(`/api/users/${p.id}`).set(admin).send({ role: 'PROGRAMMER', currentPassword: 'correct-horse-battery' }).expect(200);
    expect(await prisma.surveyViewer.count({ where: { userId: p.id } })).toBe(0);
  });
});
