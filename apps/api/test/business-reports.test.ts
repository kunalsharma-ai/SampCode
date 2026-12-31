/**
 * Reports section (ADR 0073): combined reports across surveys. Counts per survey and vendor, ratios, money from
 * invoices only, filters, date range, other organizations never counted, CSV/Excel downloads and the data.export
 * permission on downloads.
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
import ExcelJS from 'exceljs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { startOfDay } from '../src/business-reports/business-reports.service';

const run = `br${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let other: Record<string, string>;
let tenantId: string;
const ids: Record<string, string> = {};

async function register(tag: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${tag} ${run}`, name: 'Admin', email: `${tag}-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  return { Authorization: `Bearer ${reg.body.token as string}` };
}

async function survey(name: string, projectId: string, targetCompletes?: number) {
  const s = await prisma.survey.create({ data: { tenantId, projectId, name, status: 'LIVE', targetCompletes } });
  const v = await prisma.surveyVersion.create({ data: { surveyId: s.id, version: 1, definition: {}, status: 'PUBLISHED' } });
  return { surveyId: s.id, versionId: v.id };
}

async function responses(
  s: { surveyId: string; versionId: string },
  vendorId: string | null,
  n: number,
  fields: Record<string, unknown> = {},
) {
  for (let i = 0; i < n; i++)
    await prisma.response.create({
      data: {
        tenantId,
        surveyId: s.surveyId,
        versionId: s.versionId,
        vendorId,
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

  // ADR 0089: a member marked as sales person looks after Acme; Acme and Globex have project managers.
  const seller = await prisma.user.create({
    data: { tenantId, email: `seller-${run}@test.zapx`, name: 'Sam Seller', passwordHash: 'x', salesPerson: true },
  });
  ids.seller = seller.id;
  const acme = await prisma.company.create({
    data: { tenantId, kind: 'CLIENT', name: 'Acme Corp', contactName: 'Riya Sen', projectManager: 'Priya Nair', salesPersonId: seller.id },
  });
  const globex = await prisma.company.create({
    data: { tenantId, kind: 'CLIENT', name: 'Globex', contactName: 'Hank Scorpio', projectManager: 'Omar Ali' },
  });
  const panelCo = await prisma.company.create({ data: { tenantId, kind: 'VENDOR', name: 'PanelCo', code: 'PC1' } });
  const p1 = await prisma.project.create({
    data: { tenantId, name: 'Brand tracker', client: 'Acme Corp', clientId: acme.id, category: 'B2C' },
  });
  const p2 = await prisma.project.create({
    data: { tenantId, name: 'Doctor study', client: 'Globex', clientId: globex.id, category: 'HEALTHCARE' },
  });
  const v1 = await prisma.vendor.create({
    data: { tenantId, projectId: p1.id, name: 'PanelCo', code: 'PC1', secret: 'x', companyId: panelCo.id },
  });
  const v2 = await prisma.vendor.create({
    data: { tenantId, projectId: p2.id, name: 'PanelCo', code: 'PC1', secret: 'x', companyId: panelCo.id },
  });
  const v3 = await prisma.vendor.create({ data: { tenantId, projectId: p1.id, name: 'Quick Panel', code: 'QP', secret: 'x' } });
  Object.assign(ids, { acme: acme.id, globex: globex.id, panelCo: panelCo.id, p1: p1.id, p2: p2.id, v1: v1.id, v2: v2.id, v3: v3.id });

  const now = new Date();
  const s1 = await survey('Brand health', p1.id, 100);
  const s2 = await survey('HCP survey', p2.id);
  ids.s1 = s1.surveyId;
  ids.s2 = s2.surveyId;
  // Brand health via PanelCo: 10 clicks = 4 completes (one 10 min long), 1 rejected in review, 3 terminates, 1 quota full, 1 dropping off.
  await responses(s1, v1.id, 3, { status: 'COMPLETE', completedAt: now });
  await responses(s1, v1.id, 1, { status: 'COMPLETE', startedAt: new Date(now.getTime() - 600_000), completedAt: now });
  await responses(s1, v1.id, 1, { status: 'COMPLETE', completedAt: now, reviewState: 'REJECTED' });
  await responses(s1, v1.id, 3, { status: 'TERMINATE', completedAt: now });
  await responses(s1, v1.id, 1, { status: 'QUOTA_FULL', completedAt: now });
  await responses(s1, v1.id, 1, { status: 'IN_PROGRESS' });
  // Brand health via Quick Panel: 2 clicks, 1 complete, 1 security reject. Plus 2 entries turned away at the door.
  await responses(s1, v3.id, 1, { status: 'COMPLETE', completedAt: now, mode: 'CATI' });
  await responses(s1, v3.id, 1, { status: 'SECURITY_REJECT', completedAt: now, mode: 'CATI' });
  for (let i = 0; i < 2; i++)
    await prisma.redirectEvent.create({
      data: {
        tenantId,
        surveyId: s1.surveyId,
        vendorId: v3.id,
        uid: `x${i}`,
        status: 'security_reject',
        statusWord: 'sec',
        source: 'none',
      },
    });
  // Brand health via its own link: 1 complete, and a test complete that never counts.
  await responses(s1, null, 1, { status: 'COMPLETE', completedAt: now });
  await responses(s1, null, 1, { status: 'COMPLETE', completedAt: now, isTest: true });
  // HCP survey via PanelCo: 2 completes, started 40 days ago.
  const old = new Date(now.getTime() - 40 * 86_400_000);
  await responses(s2, v2.id, 2, { status: 'COMPLETE', startedAt: old, completedAt: old });

  // Brand health is invoiced: 6 completes x 5.00, 10% discount -> 4.50 per complete; PanelCo costs 2.00 per complete.
  await prisma.$runCommandRaw({
    insert: 'SurveyInvoice',
    documents: [
      {
        tenantId,
        surveyId: s1.surveyId,
        number: `INV-${run}`,
        status: 'DRAFT',
        currency: 'USD',
        billing: 'PER_COMPLETE',
        completes: 6,
        ratePerComplete: 5,
        fixedFee: 0,
        extraLines: [],
        discountPercent: 10,
        vendorPayouts: [{ vendorId: v1.id, name: 'PanelCo', completes: 4, cpi: 2, paid: false }],
      },
    ],
  });
});

afterAll(async () => {
  await prisma?.$runCommandRaw({ delete: 'SurveyInvoice', deletes: [{ q: { tenantId }, limit: 0 }] }).catch(() => undefined);
  await app?.close();
});

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

describe('business reports', () => {
  it('lists filter choices the member can see, project managers and sales people included', async () => {
    const o = (await http.get('/api/business-reports/options').set(admin).expect(200)).body;
    expect(o.kinds.map((k: { value: string }) => k.value)).toEqual(['overall', 'conversion', 'client', 'vendor', 'clicks']);
    expect(o.filters.clients.map((c: { label: string }) => c.label)).toEqual(['Acme Corp', 'Globex']);
    expect(o.filters.contacts.map((c: { label: string }) => c.label)).toEqual(['Hank Scorpio', 'Riya Sen']);
    expect(o.filters.vendors.map((c: { label: string }) => c.label)).toEqual(['Survey link (no vendor)', 'PanelCo', 'Quick Panel']);
    expect(o.filters.projectManagers.map((c: { label: string }) => c.label)).toEqual(['Omar Ali', 'Priya Nair']);
    expect(o.filters.salesPeople).toEqual([{ value: ids.seller, label: 'Sam Seller' }]);
    expect(o.unavailable).toEqual([]);
    const theirs = (await http.get('/api/business-reports/options').set(other).expect(200)).body;
    expect(theirs.filters.clients).toEqual([]);
    expect(theirs.filters.projects).toEqual([]);
    expect(theirs.filters.salesPeople).toEqual([]);
  });

  it('filters and shows project manager and sales person from the client company (ADR 0089)', async () => {
    const cols = 'clientName,projectManager,salesPerson,complete';
    const byPm = (
      await http
        .get(`/api/business-reports/overall?${q({ projectManagers: 'omar ali', columns: cols })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(byPm.totals.complete).toBe(2);
    expect(byPm.rows[0]).toMatchObject({ clientName: 'Globex', projectManager: 'Omar Ali', salesPerson: null });
    const bySales = (
      await http
        .get(`/api/business-reports/client?${q({ salesPeople: ids.seller!, columns: cols })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(bySales.rows).toHaveLength(1);
    expect(bySales.rows[0]).toMatchObject({
      clientName: 'Acme Corp',
      projectManager: 'Priya Nair',
      salesPerson: 'Sam Seller',
      complete: 6,
    });
    const conv = (
      await http
        .get(`/api/business-reports/conversion?${q({ columns: 'projectName,projectManager,salesPerson' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(conv.rows.find((r: Record<string, unknown>) => r.projectName === 'Brand tracker')).toMatchObject({
      projectManager: 'Priya Nair',
      salesPerson: 'Sam Seller',
    });
  });

  it('overall report: one row per survey and source with funnel, ratios and invoice money', async () => {
    const all =
      'clientName,vendorName,projectName,surveyName,clicks,grossClicks,complete,terminate,quotaFull,rejected,dropOff,revenue,payout,profit,costPerClick,revenuePerClick,profitPerClick,conversionRatio,rejectionRatio,incidence,avgLoi,currency';
    const r = (
      await http
        .get(`/api/business-reports/overall?${q({ columns: all })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(r.columns.map((c: { key: string }) => c.key)).toEqual(all.split(','));
    const row = (vendor: string, surveyName = 'Brand health') =>
      r.rows.find((x: Record<string, unknown>) => x.vendorName === vendor && x.surveyName === surveyName);
    expect(row('PanelCo')).toMatchObject({
      clientName: 'Acme Corp',
      projectName: 'Brand tracker',
      clicks: 10,
      grossClicks: 10,
      complete: 4,
      terminate: 3,
      quotaFull: 1,
      rejected: 1,
      dropOff: 1,
      revenue: 18,
      payout: 8,
      profit: 10,
      costPerClick: 0.8,
      revenuePerClick: 1.8,
      profitPerClick: 1,
      conversionRatio: 40,
      rejectionRatio: 10,
      incidence: 57.1,
      avgLoi: 10,
      currency: 'USD',
    });
    // No cost per complete for Quick Panel on the invoice: revenue known, payout empty (never 0).
    expect(row('Quick Panel')).toMatchObject({
      clicks: 2,
      grossClicks: 4,
      complete: 1,
      rejected: 1,
      revenue: 4.5,
      payout: null,
      profit: null,
    });
    expect(row('Survey link')).toMatchObject({ clicks: 1, complete: 1 });
    // The uninvoiced survey has no money at all.
    expect(row('PanelCo', 'HCP survey')).toMatchObject({ clientName: 'Globex', complete: 2, revenue: null, payout: null });
    expect(r.totals).toMatchObject({ clicks: 15, grossClicks: 17, complete: 8, revenue: 27, payout: 8 });
    expect(r.notes.join(' ')).toMatch(/no invoice yet/);
  });

  it('filters by date range, client, contact person, vendor, sample option, mode and project', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const recent = (
      await http
        .get(`/api/business-reports/overall?${q({ from: today, to: today, tz: 'UTC' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(recent.totals.complete).toBe(6);
    expect(recent.rows.some((x: Record<string, unknown>) => x.projectName === 'Doctor study')).toBe(false);
    const byClient = (
      await http
        .get(`/api/business-reports/overall?${q({ clients: ids.globex! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(byClient.totals.complete).toBe(2);
    const byContact = (
      await http
        .get(`/api/business-reports/overall?${q({ contacts: 'Riya Sen' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(byContact.totals.complete).toBe(6);
    const byVendor = (
      await http
        .get(`/api/business-reports/vendor?${q({ vendors: ids.panelCo!, columns: 'vendorName,surveys,complete,payout' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(byVendor.rows).toHaveLength(1);
    expect(byVendor.rows[0]).toMatchObject({ vendorName: 'PanelCo', surveys: 2, complete: 6, payout: 8 });
    const direct = (
      await http
        .get(`/api/business-reports/overall?${q({ vendors: '__direct__' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(direct.totals.complete).toBe(1);
    const health = (
      await http
        .get(`/api/business-reports/overall?${q({ categories: 'HEALTHCARE' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(health.totals.complete).toBe(2);
    const phone = (
      await http
        .get(`/api/business-reports/overall?${q({ modes: 'CATI', columns: 'clicks,grossClicks,complete' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(phone.totals).toEqual({ clicks: 2, grossClicks: 2, complete: 1 });
    await http
      .get(`/api/business-reports/overall?${q({ from: '2026-02-10', to: '2026-02-01' })}`)
      .set(admin)
      .expect(400);
    await http.get('/api/business-reports/nope').set(admin).expect(400);
  });

  it('client and vendor reports default to the reference columns', async () => {
    const c = (await http.get('/api/business-reports/client').set(admin).expect(200)).body;
    expect(c.columns.map((x: { label: string }) => x.label)).toEqual([
      'Client',
      'Revenue',
      'Payout',
      'Profit',
      'Revenue per Click',
      'Cost per Click',
      'Profit per Click',
      'Clicks',
      'Conversion Ratio',
    ]);
    expect(c.rows.map((x: Record<string, unknown>) => [x.clientName, x.clicks, x.revenue])).toEqual([
      ['Acme Corp', 13, 27],
      ['Globex', 2, null],
    ]);
    const withContact = (
      await http
        .get(`/api/business-reports/client?${q({ columns: 'clientName,contactPerson,surveys,complete' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(withContact.rows[0]).toEqual({ clientName: 'Acme Corp', contactPerson: 'Riya Sen', surveys: 1, complete: 6 });
    const v = (await http.get('/api/business-reports/vendor').set(admin).expect(200)).body;
    expect(v.columns.map((x: { key: string }) => x.key).slice(0, 2)).toEqual(['vendorCode', 'vendorName']);
    expect(v.rows.find((x: Record<string, unknown>) => x.vendorName === 'PanelCo')).toMatchObject({
      vendorCode: 'PC1',
      clicks: 12,
      payout: 8,
    });
  });

  it('conversion report: one row per finished interview with conversion and approval status', async () => {
    const r = (
      await http
        .get(`/api/business-reports/conversion?${q({ projects: ids.p1! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(r.columns.map((c: { label: string }) => c.label)).toEqual([
      'Project',
      'UID',
      'VID',
      'Response Status',
      'Vendor Name',
      'Vendor ID',
      'Revenue',
      'Payout',
      'LOI (min)',
      'Approval Status',
      'IP Address',
    ]);
    // 13 real interviews on Brand health, one still in progress.
    expect(r.rowCount).toBe(12);
    const pcComplete = r.rows.find((x: Record<string, unknown>) => x.vid === 'PC1' && x.responseStatus === 'Complete' && x.loi === 10);
    expect(pcComplete).toMatchObject({
      projectName: 'Brand tracker',
      vendorName: 'PanelCo',
      revenue: 4.5,
      payout: 2,
      approvalStatus: 'Not reviewed',
      ipAddress: null,
    });
    expect(r.rows.filter((x: Record<string, unknown>) => x.approvalStatus === 'Rejected')).toHaveLength(1);
    expect(r.rows.find((x: Record<string, unknown>) => x.responseStatus === 'Terminate')).toMatchObject({
      revenue: 0,
      payout: 0,
      approvalStatus: null,
    });
    expect(r.notes.join(' ')).toMatch(/never stores respondents’ IP addresses/);
    const converted = (
      await http
        .get(`/api/business-reports/conversion?${q({ conversionStatuses: 'CONVERTED' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(converted.rowCount).toBe(8);
    expect(converted.summary.find((x: { label: string }) => x.label === 'Converted').value).toBe(8);
    const notConverted = (
      await http
        .get(`/api/business-reports/conversion?${q({ conversionStatuses: 'NOT_CONVERTED', projects: ids.p1! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(notConverted.rowCount).toBe(6);
    const terminates = (
      await http
        .get(`/api/business-reports/conversion?${q({ responseStatuses: 'TERMINATE' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(terminates.rowCount).toBe(3);
  });

  it('clicks report: every click, entries turned away at the door included', async () => {
    const r = (
      await http
        .get(`/api/business-reports/clicks?${q({ tz: 'Asia/Kolkata' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(r.rowCount).toBe(17);
    expect(r.rows.filter((x: Record<string, unknown>) => String(x.responseStatus).startsWith('Turned away at entry'))).toHaveLength(2);
    const entries = (
      await http
        .get(`/api/business-reports/clicks?${q({ responseStatuses: 'ENTRY_REJECTED' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(entries.rowCount).toBe(2);
    expect(entries.rows[0]).toMatchObject({ vendorName: 'Quick Panel', vid: 'QP', revenue: 0 });
    const inProgress = (
      await http
        .get(`/api/business-reports/clicks?${q({ responseStatuses: 'IN_PROGRESS', vendors: ids.panelCo! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(inProgress.rowCount).toBe(1);
    const csv = await http
      .get(`/api/business-reports/clicks/export.csv?${q({ columns: 'uid,vid,responseStatus' })}`)
      .set(admin)
      .expect(200);
    expect(
      csv.text
        .replace(/^\uFEFF/, '')
        .trim()
        .split(/\r\n/),
    ).toHaveLength(1 + 17 + 1);
  });

  it('lists each report’s own filters', async () => {
    const o = (await http.get('/api/business-reports/options').set(admin).expect(200)).body;
    const f = Object.fromEntries(o.kinds.map((k: { value: string; filters: string[] }) => [k.value, k.filters]));
    expect(f).toEqual({
      overall: ['clients', 'contacts', 'vendors', 'categories', 'projectManagers', 'salesPeople', 'projects'],
      conversion: ['projects', 'vendors', 'responseStatuses', 'conversionStatuses', 'countries'],
      client: ['clients', 'contacts', 'projectManagers', 'salesPeople', 'projects', 'categories'],
      vendor: ['vendors', 'projects'],
      clicks: ['vendors', 'responseStatuses', 'projects', 'countries'],
    });
  });
  it('sends the column rules for each filter so the Columns row can follow the filters', async () => {
    const o = (await http.get('/api/business-reports/options').set(admin).expect(200)).body;
    const overall = o.kinds.find((k: { value: string }) => k.value === 'overall');
    expect(overall.filterColumns.vendors.add).toContain('vendorCode');
    expect(overall.filterColumns['vendors:direct'].drop).toContain('payout');
    expect(overall.filterColumns.categories.add).toContain('category');
  });

  it('never shows another organization’s data', async () => {
    const r = (await http.get('/api/business-reports/overall').set(other).expect(200)).body;
    expect(r.rows).toEqual([]);
    const forged = (
      await http
        .get(`/api/business-reports/overall?${q({ surveys: ids.s1!, projects: ids.p1! })}`)
        .set(other)
        .expect(200)
    ).body;
    expect(forged.rows).toEqual([]);
  });

  it('downloads CSV and Excel with the chosen columns and a total row', async () => {
    const csv = await http
      .get(`/api/business-reports/overall?${q({ columns: 'clientName,vendorName,complete' })}`.replace('/overall?', '/overall/export.csv?'))
      .set(admin)
      .expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const lines = csv.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r\n/);
    expect(lines[0]).toBe('Client Name,Vendor Name,Complete');
    expect(lines.at(-1)).toBe('Total,,8');
    const xlsx = await http
      .get('/api/business-reports/vendor/export.xlsx')
      .set(admin)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsx.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect(ws.getCell('A1').value).toBe('Vendor report');
    expect(ws.getRow(5).getCell(1).value).toBe('Vendor ID');
    expect(wb.getWorksheet('Columns')).toBeTruthy();
  });

  it('downloads need the data.export permission; viewing does not', async () => {
    const email = `pat-${run}@test.zapx`;
    await http
      .post('/api/users')
      .set(admin)
      .send({ name: 'Pat', email, password: 'member-password-1', role: 'PROGRAMMER', permissions: ['survey.edit'] })
      .expect(201);
    const login = await http.post('/api/auth/login').send({ email, password: 'member-password-1' }).expect(200);
    const pat = { Authorization: `Bearer ${login.body.token as string}` };
    await http.get('/api/business-reports/overall').set(pat).expect(200);
    const refused = await http.get('/api/business-reports/overall/export.csv').set(pat).expect(403);
    expect(refused.body.code).toBe('PERMISSION_DENIED');
  });

  it('uses an invoice saved on the Invoice tab (runs last: earlier tests expect HCP survey without one)', async () => {
    await prisma.survey.update({ where: { id: ids.s2! }, data: { status: 'CLOSED' } });
    await http
      .put(`/api/surveys/${ids.s2}/invoice`)
      .set(admin)
      .send({
        currency: 'USD',
        completes: 2,
        ratePerComplete: 10,
        vendorPayouts: [{ vendorId: ids.v2, name: 'PanelCo', completes: 2, cpi: 4 }],
      })
      .expect(200);
    const o = (
      await http
        .get(`/api/business-reports/overall?${q({ projects: ids.p2!, columns: 'surveyName,complete,revenue,payout,profit' })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(o.rows).toEqual([{ surveyName: 'HCP survey', complete: 2, revenue: 20, payout: 8, profit: 12 }]);
    const v = (
      await http
        .get(`/api/business-reports/vendor?${q({ vendors: ids.panelCo! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(v.rows[0]).toMatchObject({ vendorName: 'PanelCo', revenue: 38, payout: 16, profit: 22 });
    const c = (
      await http
        .get(`/api/business-reports/conversion?${q({ projects: ids.p2! })}`)
        .set(admin)
        .expect(200)
    ).body;
    expect(c.rows.map((r: Record<string, unknown>) => [r.revenue, r.payout])).toEqual([
      [10, 4],
      [10, 4],
    ]);
  });

  it('works out day starts in the member’s time zone', () => {
    expect(startOfDay('2026-12-30', 'Asia/Kolkata').toISOString()).toBe('2026-12-29T18:30:00.000Z');
    expect(startOfDay('2026-07-01', 'America/New_York').toISOString()).toBe('2026-07-01T04:00:00.000Z');
    expect(startOfDay('2026-12-30', 'UTC').toISOString()).toBe('2026-12-30T00:00:00.000Z');
  });
});
