/**
 * ADR 0072 (Kunal 2026-12-30): per-option permissions on Users & permissions (Access, Edit, Delete per option of
 * the studio, full access in one click), and an access period for viewers and interviewers that ends on its own.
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
import { accessForRoute, accessPeriodProblem, effectiveAccess, legacyToGrid, OPTIONS, storedGrid } from '../src/auth/permissions';

const run = `opt${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let admin: Record<string, string>;
const DAY = 86_400_000;

async function login(email: string, password = 'member-password-1') {
  const r = await http.post('/api/auth/login').send({ email, password }).expect(200);
  return { Authorization: `Bearer ${r.body.token}` };
}

async function member(role: string, extra: Record<string, unknown> = {}) {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}-${run}@test.zapx`;
  const made = (
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: `${role} member`, email, password: 'member-password-1', role, ...extra })
      .expect(201)
  ).body;
  return { ...made, email };
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Options ${run}`, name: 'Admin', email: `admin-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('route to option and action', () => {
  it('maps reads to access, writes to edit and removals to delete', () => {
    expect(accessForRoute('GET', 'surveys/:id')).toEqual({ option: 'surveys', action: 'view' });
    expect(accessForRoute('PUT', '/api/surveys/:id/draft')).toEqual({ option: 'surveys', action: 'edit' });
    expect(accessForRoute('POST', 'surveys')).toEqual({ option: 'surveys', action: 'edit' });
    expect(accessForRoute('DELETE', 'surveys/:id')).toEqual({ option: 'surveys', action: 'delete' });
    expect(accessForRoute('POST', 'surveys/:id/archive')).toEqual({ option: 'surveys', action: 'delete' });
    expect(accessForRoute('POST', 'surveys/:id/publish')).toEqual({ option: 'launch', action: 'edit' });
    expect(accessForRoute('GET', 'surveys/:id/access')).toEqual({ option: 'surveys', action: 'view' });
    expect(accessForRoute('POST', 'surveys/:id/analysis/crosstab')).toEqual({ option: 'analysis', action: 'view' });
    expect(accessForRoute('POST', 'surveys/:id/jobs/export')).toEqual({ option: 'exports', action: 'view' });
    expect(accessForRoute('GET', 'surveys/:id/links')).toEqual({ option: 'surveys', action: 'view' });
    expect(accessForRoute('POST', 'surveys/:id/links')).toEqual({ option: 'vendors', action: 'edit' });
    expect(accessForRoute('DELETE', 'companies/:id')).toEqual({ option: 'companies', action: 'delete' });
    expect(accessForRoute('DELETE', 'surveys/:id/reportal')).toEqual({ option: 'reportal', action: 'edit' });
    expect(accessForRoute('GET', 'dashboard')).toEqual({ option: 'dashboard', action: 'view' });
    expect(accessForRoute('GET', 'business-reports/:kind')).toEqual({ option: 'reports', action: 'view' });
    expect(accessForRoute('GET', 'business-reports/:kind/export.xlsx')).toEqual({ option: 'exports', action: 'view' });
    expect(accessForRoute('PUT', 'surveys/:id/invoice')).toEqual({ option: 'invoices', action: 'edit' });
    expect(accessForRoute('GET', 'surveys/:id/invoice.pdf')).toEqual({ option: 'invoices', action: 'view' });
    // Organization settings and the member's own things are not governed by the grid.
    expect(accessForRoute('GET', 'users')).toBeNull();
    expect(accessForRoute('GET', 'notifications')).toBeNull();
    expect(accessForRoute('POST', 'capi/sync')).toBeNull();
  });

  it('stores null for full access, keeps edit and delete only with access, and reads the old checkboxes', () => {
    const full = Object.fromEntries(OPTIONS.map((o) => [o.key, [...o.actions]]));
    expect(storedGrid('PROGRAMMER', full)).toBeNull();
    expect(storedGrid('ADMIN', { surveys: [] })).toBeNull();
    expect(storedGrid('INTERVIEWER', { surveys: [] })).toBeNull();
    expect(storedGrid('PROGRAMMER', { surveys: ['edit', 'delete'] })?.surveys).toEqual([]);
    // ADR 0080: viewers have no grid; they only see the survey status dashboard.
    expect(storedGrid('VIEWER', { companies: [] })).toBeNull();
    expect(legacyToGrid(['survey.delete', 'data.export'])).toMatchObject({ surveys: ['view', 'delete'], launch: [], exports: ['view'] });
    expect(effectiveAccess('VIEWER', null).surveys).toEqual({ view: false, edit: false, delete: false });
    expect(effectiveAccess('ADMIN', { surveys: [] }).surveys).toEqual({ view: true, edit: true, delete: true });
    expect(effectiveAccess('INTERVIEWER', null).surveys.view).toBe(false);
  });

  it('works out the access period of viewers and interviewers only', () => {
    const now = new Date('2027-01-10T12:00:00Z');
    const past = new Date('2027-01-09T00:00:00Z');
    const future = new Date('2027-01-11T00:00:00Z');
    expect(accessPeriodProblem({ role: 'VIEWER', accessExpiresAt: past }, now)?.code).toBe('ACCESS_EXPIRED');
    expect(accessPeriodProblem({ role: 'INTERVIEWER', accessStartsAt: future }, now)?.code).toBe('ACCESS_NOT_STARTED');
    expect(accessPeriodProblem({ role: 'VIEWER', accessStartsAt: past, accessExpiresAt: future }, now)).toBeNull();
    expect(accessPeriodProblem({ role: 'PROGRAMMER', accessExpiresAt: past }, now)).toBeNull();
  });
});

describe('per-option permissions (ADR 0072)', () => {
  it('limits a programmer per option and action, and full access in one call', async () => {
    const pat = await member('PROGRAMMER', {
      access: { surveys: ['view', 'edit'], companies: [], dashboard: [], launch: [] },
    });
    expect(pat.access).toMatchObject({
      surveys: ['view', 'edit'],
      companies: [],
      dashboard: [],
      launch: [],
      analysis: ['view', 'edit', 'delete'],
    });
    const h = await login(pat.email);
    const me = (await http.get('/api/auth/me').set(h).expect(200)).body;
    expect(me.access.surveys).toEqual({ view: true, edit: true, delete: false });
    expect(me.access.companies).toEqual({ view: false, edit: false, delete: false });

    const s = (await http.post('/api/surveys').set(h).send({ name: 'Grid survey' }).expect(201)).body;
    await http.get(`/api/surveys/${s.id}`).set(h).expect(200);
    const del = await http.delete(`/api/surveys/${s.id}`).set(h).expect(403);
    expect(del.body).toMatchObject({ code: 'PERMISSION_DENIED', option: 'surveys', action: 'delete' });
    expect(del.body.message).toBe('You do not have delete permission for Surveys. Ask your administrator.');
    await http.post(`/api/surveys/${s.id}/archive`).set(h).expect(403);
    await http.post(`/api/surveys/${s.id}/publish`).set(h).expect(403);
    expect((await http.get('/api/companies').set(h).expect(403)).body.option).toBe('companies');
    await http.get('/api/dashboard').set(h).expect(403);
    await http.get('/api/library').set(h).expect(200);

    // Full access with one call (the "Full access" button sends null).
    const full = (await http.patch(`/api/users/${pat.id}`).set(admin).send({ access: null }).expect(200)).body;
    expect(full.access).toBeNull();
    await http.get('/api/companies').set(h).expect(200);
    await http.delete(`/api/surveys/${s.id}`).set(h).expect(204);

    // The audit log says who changed whose permissions, before and after.
    const audit = (await http.get('/api/audit').query({ action: 'user.permissions_update' }).set(admin).expect(200)).body;
    const rows = Array.isArray(audit) ? audit : (audit.items ?? audit.events ?? []);
    const row = rows.find((r: { entityId?: string; targetId?: string }) => (r.entityId ?? r.targetId) === pat.id);
    expect(row).toBeTruthy();
  });

  it('gives viewers no grid (ADR 0080), and keeps the grid of a programmer on their read-only API key', async () => {
    const v = await member('VIEWER', { access: { analysis: [], surveys: ['view', 'edit', 'delete'] } });
    expect(v.access).toBeNull();
    const h = await login(v.email);
    const me = (await http.get('/api/auth/me').set(h).expect(200)).body;
    expect(me.access.surveys).toEqual({ view: false, edit: false, delete: false });
    const s = (await http.post('/api/surveys').set(admin).send({ name: 'Viewer survey' }).expect(201)).body;
    expect((await http.get(`/api/surveys/${s.id}`).set(h).expect(403)).body.code).toBe('VIEWER_STATUS_ONLY');

    // A programmer without Analysis makes a read-only key: it reads surveys but not analysis.
    const p = await member('PROGRAMMER', { access: { analysis: [] } });
    const ph = await login(p.email);
    const key = (await http.post('/api/api-keys').set(ph).send({ name: 'Read only', role: 'VIEWER' }).expect(201)).body.key;
    const kh = { Authorization: `Bearer ${key}` };
    await http.get(`/api/surveys/${s.id}`).set(kh).expect(200);
    expect((await http.post(`/api/surveys/${s.id}/analysis/frequencies`).set(kh).send({}).expect(403)).body.code).toBe('PERMISSION_DENIED');
    await http.patch(`/api/surveys/${s.id}`).set(kh).send({ name: 'Renamed' }).expect(403);
  });

  it('refuses changes to your own permissions and keeps administrators at full access', async () => {
    const self = (await http.get('/api/auth/me').set(admin).expect(200)).body;
    await http
      .patch(`/api/users/${self.id}`)
      .set(admin)
      .send({ access: { surveys: [] } })
      .expect(400);
    const a = await member('ADMIN', { access: { surveys: [] } });
    expect(a.access).toBeNull();
  });
});

describe('access period for viewers and interviewers (ADR 0072)', () => {
  it('refuses sign-in and every request outside the period, and drops the period for other roles', async () => {
    const v = await member('VIEWER', { accessExpiresAt: new Date(Date.now() + DAY).toISOString() });
    expect(new Date(v.accessExpiresAt).getTime()).toBeGreaterThan(Date.now());
    const h = await login(v.email);
    await http.get('/api/auth/me').set(h).expect(200);

    // The administrator moves the end into the past: the open session stops at once, sign-in is refused.
    await http
      .patch(`/api/users/${v.id}`)
      .set(admin)
      .send({ accessExpiresAt: new Date(Date.now() - 1000).toISOString() })
      .expect(200);
    expect((await http.get('/api/auth/me').set(h).expect(401)).body.code).toBe('ACCESS_EXPIRED');
    const refused = await http.post('/api/auth/login').send({ email: v.email, password: 'member-password-1' }).expect(401);
    expect(refused.body).toMatchObject({ code: 'ACCESS_EXPIRED' });

    // Not started yet.
    const i = await member('INTERVIEWER', { accessStartsAt: new Date(Date.now() + DAY).toISOString() });
    expect((await http.post('/api/auth/login').send({ email: i.email, password: 'member-password-1' }).expect(401)).body.code).toBe(
      'ACCESS_NOT_STARTED',
    );
    // The end must come after the start.
    await http
      .patch(`/api/users/${i.id}`)
      .set(admin)
      .send({ accessExpiresAt: new Date(Date.now() + 1000).toISOString() })
      .expect(400);
    // Extending the period or removing it lets them in again; a programmer has no period.
    await http.patch(`/api/users/${v.id}`).set(admin).send({ accessExpiresAt: null }).expect(200);
    await login(v.email);
    const p = await member('PROGRAMMER', { accessExpiresAt: new Date(Date.now() - DAY).toISOString() });
    expect(p.accessExpiresAt).toBeNull();
    await login(p.email);

    const audit = (await http.get('/api/audit').query({ action: 'user.access_period_update' }).set(admin).expect(200)).body;
    const rows = Array.isArray(audit) ? audit : (audit.items ?? audit.events ?? []);
    expect(rows.length).toBeGreaterThan(0);
  });
});
