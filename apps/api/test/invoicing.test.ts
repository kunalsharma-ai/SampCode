/**
 * Survey invoicing (Kunal, 2026-12-30, ADR 0070): the Invoicing status comes after Closed, and each survey has
 * an invoice made once fieldwork is over (completes x rate or fixed fee, extra lines, discount, tax, terms,
 * vendor payouts), with PDF and Excel copies.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import { createHash, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { cents, dueDateFor, invoiceTotals, nextInvoiceNumber } from '@zapx/survey-schema';
import { projectStatus } from '../src/projects/projects.controller';
import { ensureLaunchCountry } from './support/launch-country';

const run = `inv${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let auth: Record<string, string>;
let other: Record<string, string>;
let tenantId: string;
let projectId: string;
let surveyId: string;
let vendorId: string;

const definition = {
  schemaVersion: 1,
  title: 'Invoice study',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};

async function register(tag: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${tag} ${run}`, name: 'Admin', email: `${tag}-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  return { Authorization: `Bearer ${reg.body.token as string}` };
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  auth = await register('a');
  other = await register('b');
  tenantId = (await http.get('/api/auth/me').set(auth).expect(200)).body.tenant.id;
  const client = (
    await http
      .post('/api/companies')
      .set(auth)
      .send({ kind: 'CLIENT', name: `Acme ${run}`, address: '1 Market Street, Springfield' })
      .expect(201)
  ).body;
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}`, clientId: client.id })
      .expect(201)
  ).body.id;
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Brand tracker' }).expect(201)).body.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  vendorId = (await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Panel One', code: 'P1' }).expect(201)).body.id;
  const versionId = (await prisma.survey.findUniqueOrThrow({ where: { id: surveyId } })).liveVersionId!;
  const add = (fields: Record<string, unknown>) =>
    prisma.response.create({
      data: {
        tenantId,
        surveyId,
        versionId,
        uid: randomUUID(),
        sessionTokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
        ...fields,
      } as never,
    });
  for (let i = 0; i < 3; i++) await add({ status: 'COMPLETE', vendorId });
  await add({ status: 'COMPLETE' });
  await add({ status: 'COMPLETE', isTest: true });
  await add({ status: 'TERMINATE', vendorId });
});

afterAll(async () => {
  await app?.close();
});

describe('invoice math', () => {
  it('works out lines, discount, tax, total and margin in cents', () => {
    const t = invoiceTotals({
      billing: 'PER_COMPLETE',
      completes: 250,
      ratePerComplete: 4.5,
      fixedFee: 0,
      extraLines: [{ description: 'Translation', quantity: 2, unitPrice: 120.125 }],
      discountPercent: 10,
      taxPercent: 18,
      vendorPayouts: [
        { vendorId: null, name: 'A', completes: 200, cpi: 2, paid: true },
        { vendorId: null, name: 'B', completes: 50, cpi: 2.5, paid: false },
      ],
    });
    expect(t.lines.map((l) => l.amount)).toEqual([1125, 240.25]);
    expect(t.subtotal).toBe(1365.25);
    expect(t.discount).toBe(136.53);
    expect(t.taxable).toBe(1228.72);
    expect(t.tax).toBe(221.17);
    expect(t.total).toBe(1449.89);
    expect(t.vendorCost).toBe(525);
    expect(t.vendorUnpaid).toBe(125);
    expect(t.margin).toBe(703.72);
    expect(cents(1.005)).toBe(1.01);
  });

  it('bills a fixed fee as one line and counts due dates from the terms', () => {
    const t = invoiceTotals({
      billing: 'FIXED',
      completes: 999,
      ratePerComplete: 9,
      fixedFee: 5000,
      extraLines: [],
      discountPercent: 0,
      taxPercent: 0,
      vendorPayouts: [],
    });
    expect(t.lines).toHaveLength(1);
    expect(t.total).toBe(5000);
    const issue = new Date('2026-12-30T00:00:00Z');
    expect(dueDateFor('NET_30', issue, null)?.toISOString().slice(0, 10)).toBe('2027-01-29');
    expect(dueDateFor('DUE_ON_RECEIPT', issue, null)?.toISOString().slice(0, 10)).toBe('2026-12-30');
    expect(dueDateFor('CUSTOM', issue, new Date('2027-02-01T00:00:00Z'))?.toISOString().slice(0, 10)).toBe('2027-02-01');
    expect(nextInvoiceNumber(['INV-2026-0009', 'INV-2025-0100', 'X'], 2026)).toBe('INV-2026-0010');
  });

  it('shows a project as Invoicing once every survey is closed and one is invoicing', () => {
    expect(projectStatus(null, [{ status: 'CLOSED' }, { status: 'INVOICING' }])).toBe('INVOICING');
    expect(projectStatus(null, [{ status: 'CLOSED' }, { status: 'CLOSED' }])).toBe('COMPLETED');
    expect(projectStatus(null, [{ status: 'LIVE' }, { status: 'INVOICING' }])).toBe('RUNNING');
  });
});

describe('survey invoicing', () => {
  it('refuses Invoicing and invoices before the survey is closed', async () => {
    const st = await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'INVOICING' }).expect(409);
    expect(st.body.code).toBe('SURVEY_NOT_CLOSED');
    const inv = await http.put(`/api/surveys/${surveyId}/invoice`).set(auth).send({ ratePerComplete: 5 }).expect(409);
    expect(inv.body.code).toBe('SURVEY_NOT_CLOSED');
  });

  it('proposes an invoice from the survey: counted completes, the client and vendor completes', async () => {
    const r = (await http.get(`/api/surveys/${surveyId}/invoice`).set(auth).expect(200)).body;
    expect(r.saved).toBe(false);
    expect(r.invoiceable).toBe(false);
    expect(r.invoice.completes).toBe(4);
    expect(r.invoice.number).toMatch(/^INV-\d{4}-0001$/);
    expect(r.invoice.billTo).toContain(`Acme ${run}`);
    expect(r.invoice.vendorPayouts).toEqual([{ vendorId, name: 'Panel One', completes: 3, cpi: 0, paid: false }]);
    expect(r.facts.directCompletes).toBe(1);
  });

  it('saves the first invoice of a closed survey and moves it to Invoicing', async () => {
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    const r = (
      await http
        .put(`/api/surveys/${surveyId}/invoice`)
        .set(auth)
        .send({
          currency: 'eur',
          completes: 4,
          ratePerComplete: 10,
          extraLines: [{ description: 'Set-up', quantity: 1, unitPrice: 50 }],
          taxLabel: 'VAT',
          taxPercent: 20,
          issueDate: '2026-12-30',
          paymentTerms: 'NET_15',
          poNumber: 'PO-77',
          vendorPayouts: [{ vendorId, name: 'Panel One', completes: 3, cpi: 3 }],
        })
        .expect(200)
    ).body;
    expect(r.saved).toBe(true);
    expect(r.surveyStatus).toBe('INVOICING');
    expect(r.invoice.currency).toBe('EUR');
    expect(r.invoice.dueDate).toBe('2027-01-14');
    expect(r.invoice.totals).toMatchObject({ subtotal: 90, tax: 18, total: 108, vendorCost: 9, margin: 81 });
    const survey = (await http.get(`/api/surveys/${surveyId}`).set(auth).expect(200)).body;
    expect(survey.status).toBe('INVOICING');
    const listed = (await http.get(`/api/surveys?status=INVOICING`).set(auth).expect(200)).body;
    expect(JSON.stringify(listed)).toContain(surveyId);
  });

  it('tracks Sent and Paid, and a paid invoice only changes status', async () => {
    const base = (await http.get(`/api/surveys/${surveyId}/invoice`).set(auth).expect(200)).body.invoice;
    const body = { ...base, status: 'SENT' };
    const sent = (await http.put(`/api/surveys/${surveyId}/invoice`).set(auth).send(body).expect(200)).body.invoice;
    expect(sent.sentAt).toBeTruthy();
    const paid = (
      await http
        .put(`/api/surveys/${surveyId}/invoice`)
        .set(auth)
        .send({ ...body, status: 'PAID' })
        .expect(200)
    ).body.invoice;
    expect(paid.paidAt).toBeTruthy();
    const locked = await http
      .put(`/api/surveys/${surveyId}/invoice`)
      .set(auth)
      .send({ ...body, status: 'PAID', ratePerComplete: 1 })
      .expect(409);
    expect(locked.body.code).toBe('INVOICE_LOCKED');
    const back = (
      await http
        .put(`/api/surveys/${surveyId}/invoice`)
        .set(auth)
        .send({ ...body, status: 'SENT', ratePerComplete: 1 })
        .expect(200)
    ).body.invoice;
    expect(back.paidAt).toBeNull();
    expect(back.ratePerComplete).toBe(10);
  });

  it('keeps invoice numbers unique in the organization', async () => {
    const s2 = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Wave 2' }).expect(201)).body.id;
    await http.put(`/api/surveys/${s2}/draft`).set(auth).send({ definition }).expect(200);
    await ensureLaunchCountry(http, s2, auth, ['DE']);
    await http.post(`/api/surveys/${s2}/publish`).set(auth).expect(201);
    await http.post(`/api/surveys/${s2}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    const first = (await http.get(`/api/surveys/${surveyId}/invoice`).set(auth).expect(200)).body.invoice.number;
    const clash = await http.put(`/api/surveys/${s2}/invoice`).set(auth).send({ number: first }).expect(409);
    expect(clash.body.code).toBe('INVOICE_NUMBER_TAKEN');
    const proposal = (await http.get(`/api/surveys/${s2}/invoice`).set(auth).expect(200)).body.invoice;
    expect(proposal.number).not.toBe(first);
  });

  it('downloads the invoice as PDF and Excel', async () => {
    const pdf = await http
      .get(`/api/surveys/${surveyId}/invoice.pdf`)
      .set(auth)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const text = (pdf.body as Buffer).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('INVOICE');
    expect(text).toContain('EUR 108.00');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    const xlsx = await http.get(`/api/surveys/${surveyId}/invoice.xlsx`).set(auth).expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
  });

  it('is private to the organization', async () => {
    await http.get(`/api/surveys/${surveyId}/invoice`).set(other).expect(404);
    await http.put(`/api/surveys/${surveyId}/invoice`).set(other).send({}).expect(404);
    await http.get(`/api/surveys/${surveyId}/invoice.pdf`).set(other).expect(404);
  });

  it('lets an invoicing survey go back to Closed or reopen', async () => {
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'INVOICING' }).expect(201);
  });
});
