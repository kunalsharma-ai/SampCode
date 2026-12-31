import { ConflictException, NotFoundException } from '../http/errors';
import type { Response as ExpressResponse, Router } from 'express';
import type { RouteKit } from '../http/routes';
import { z } from 'zod';
import ExcelJS from 'exceljs';
import type { Prisma, Survey, SurveyInvoice } from '@zapx/db';
import { type PrismaService } from '../common/prisma.service';
import { type AuditService } from '../common/audit.service';
import { type AccessService } from '../common/access.service';
import { parseBody } from '../common/validation';
import type { AuthUser } from '../auth/auth.types';
import { CAN_EDIT } from '../auth/decorators';
import {
  PAYMENT_TERMS,
  PAYMENT_TERMS_LABEL,
  type InvoiceLine,
  type PaymentTerms,
  type VendorPayout,
  dueDateFor,
  invoiceTotals,
  money,
  nextInvoiceNumber,
  offerCost,
  readOffers,
} from '@zapx/survey-schema';
import { SimplePdf } from './simple-pdf';
import { assertNotArchived } from '../surveys/archived';

const READERS = ['ADMIN', 'PROGRAMMER', 'VIEWER'] as const;
export const INVOICE_STATUSES = ['DRAFT', 'SENT', 'PAID', 'CANCELLED'] as const;
type InvoiceStatusName = (typeof INVOICE_STATUSES)[number];
/** Statuses in which fieldwork is over, so the survey can be invoiced (ADR 0070). */
export const INVOICEABLE: Survey['status'][] = ['CLOSED', 'INVOICING'];

const amount = z.number().min(0).max(1_000_000_000);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date (YYYY-MM-DD)')
  .nullish()
  .transform((v) => (v ? new Date(`${v.slice(0, 10)}T00:00:00.000Z`) : null));

export const invoiceSchema = z.object({
  /** Empty = the next free INV-<year>-<n>. */
  number: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9_./-]*$/, 'Letters, digits and _ . / - only')
    .optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  clientCompanyId: z.string().min(1).max(64).nullish(),
  billTo: text(600),
  poNumber: text(80),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a three-letter currency code such as USD, EUR or INR')
    .default('USD'),
  billing: z.enum(['PER_COMPLETE', 'FIXED']).default('PER_COMPLETE'),
  completes: z.number().int().min(0).max(10_000_000).default(0),
  ratePerComplete: amount.default(0),
  fixedFee: amount.default(0),
  extraLines: z
    .array(
      z.object({
        description: z.string().trim().min(1, 'Describe each extra line').max(200),
        quantity: z.number().min(0).max(10_000_000),
        unitPrice: z.number().min(-1_000_000_000).max(1_000_000_000),
      }),
    )
    .max(30)
    .default([]),
  discountPercent: z.number().min(0).max(100).default(0),
  taxLabel: text(40),
  taxPercent: z.number().min(0).max(100).default(0),
  issueDate: day,
  paymentTerms: z.enum(PAYMENT_TERMS).default('NET_30'),
  dueDate: day,
  notes: text(2000),
  vendorPayouts: z
    .array(
      z.object({
        vendorId: z
          .string()
          .max(64)
          .nullish()
          .transform((v) => v ?? null),
        name: z.string().trim().min(1).max(120),
        completes: z.number().int().min(0).max(10_000_000),
        cpi: amount,
        paid: z.boolean().default(false),
      }),
    )
    .max(100)
    .default([]),
});
export type InvoiceInput = z.infer<typeof invoiceSchema>;

/** The amounts of a stored invoice, typed (the JSON columns hold arrays checked by `invoiceSchema` on the way in). */
const amountsOf = (i: SurveyInvoice) => ({
  billing: i.billing,
  completes: i.completes,
  ratePerComplete: i.ratePerComplete,
  fixedFee: i.fixedFee,
  extraLines: (Array.isArray(i.extraLines) ? i.extraLines : []) as unknown as InvoiceLine[],
  discountPercent: i.discountPercent,
  taxPercent: i.taxPercent,
  vendorPayouts: (Array.isArray(i.vendorPayouts) ? i.vendorPayouts : []) as unknown as VendorPayout[],
});

const isoDay = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

/**
 * The invoice section of a survey (Kunal, 2026-12-30, ADR 0070): once fieldwork is over (Closed), the team
 * bills the client for the survey: completes x rate or a fixed fee, extra lines, discount, tax, terms, and
 * notes what each vendor is owed. Saving the first invoice moves the survey from Closed to Invoicing.
 * PDF and Excel copies are made on request from the stored invoice.
 */
export class InvoicesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly access: AccessService,
  ) {}

  private async survey(user: AuthUser, id: string) {
    const s = await this.prisma.survey.findFirst({ where: { id, deletedAt: null, ...this.access.surveys(user) } });
    if (!s) throw new NotFoundException('Survey not found');
    assertNotArchived(s);
    return s;
  }

  /** Counted completes (no tests), in total and per vendor, with the vendors' names. */
  private async facts(survey: Survey) {
    const byCountry = await this.prisma.response.groupBy({
      by: ['vendorId', 'country'],
      where: { surveyId: survey.id, isTest: false, status: 'COMPLETE' },
      _count: { _all: true },
    });
    const vendors = await this.prisma.vendor.findMany({
      where: { projectId: survey.projectId },
      select: { id: true, name: true, deletedAt: true, offers: true },
      orderBy: { createdAt: 'asc' },
    });
    const byVendor = new Map<string | null, number>();
    const countriesOf = new Map<string, Record<string, number>>();
    for (const r of byCountry) {
      byVendor.set(r.vendorId ?? null, (byVendor.get(r.vendorId ?? null) ?? 0) + r._count._all);
      if (!r.vendorId) continue;
      const m = countriesOf.get(r.vendorId) ?? {};
      const cc = (r.country ?? '').toUpperCase();
      m[cc] = (m[cc] ?? 0) + r._count._all;
      countriesOf.set(r.vendorId, m);
    }
    const rows = [...byVendor.values()].map((n) => ({ _count: { _all: n } }));
    const project = await this.prisma.project.findUnique({
      where: { id: survey.projectId },
      select: { name: true, client: true, clientId: true },
    });
    return {
      completes: rows.reduce((s, r) => s + r._count._all, 0),
      directCompletes: byVendor.get(null) ?? 0,
      vendors: vendors
        .filter((v) => !v.deletedAt || byVendor.has(v.id))
        .map((v) => {
          // ADR 0086: what the vendor was offered per country when it was added, priced at its completes per country.
          const offer = offerCost(readOffers(v.offers), countriesOf.get(v.id) ?? {});
          return { vendorId: v.id, name: v.name, completes: byVendor.get(v.id) ?? 0, offerCpi: offer.cpi, offerCost: offer.cost };
        }),
      project: { name: project?.name ?? '', client: project?.client ?? null, clientId: project?.clientId ?? null },
    };
  }

  private async nextNumber(tenantId: string) {
    const year = new Date().getUTCFullYear();
    const rows = await this.prisma.surveyInvoice.findMany({
      where: { tenantId, number: { startsWith: `INV-${year}-` } },
      select: { number: true },
    });
    return nextInvoiceNumber(
      rows.map((r) => r.number),
      year,
    );
  }

  private static present(i: SurveyInvoice) {
    const { tenantId: _t, ...rest } = i;
    return {
      ...rest,
      issueDate: isoDay(i.issueDate),
      dueDate: isoDay(i.dueDate),
      totals: invoiceTotals(amountsOf(i)),
    };
  }

  /**
   * The survey's invoice, or (before the first save) a proposal filled in from the survey: its completes,
   * the project's client and its vendors' completes. `saved` tells which.
   */
  async get(user: AuthUser, id: string) {
    const survey = await this.survey(user, id);
    const facts = await this.facts(survey);
    const invoiceable = INVOICEABLE.includes(survey.status);
    const existing = await this.prisma.surveyInvoice.findUnique({ where: { surveyId: id } });
    if (existing && existing.tenantId === user.tenantId) {
      return { saved: true, invoiceable, surveyStatus: survey.status, facts, invoice: InvoicesController.present(existing) };
    }
    let billTo: string | null = facts.project.client;
    if (facts.project.clientId) {
      const c = await this.prisma.company.findFirst({ where: { id: facts.project.clientId, tenantId: user.tenantId, deletedAt: null } });
      if (c) billTo = [c.name, c.contactName, c.address, c.country, c.email].filter(Boolean).join('\n');
    }
    const today = new Date(new Date().toISOString().slice(0, 10));
    const proposal = {
      id: null,
      surveyId: id,
      number: await this.nextNumber(user.tenantId),
      status: 'DRAFT' as InvoiceStatusName,
      clientCompanyId: facts.project.clientId,
      billTo,
      poNumber: null,
      currency: 'USD',
      billing: 'PER_COMPLETE' as const,
      completes: facts.completes,
      ratePerComplete: 0,
      fixedFee: 0,
      extraLines: [] as InvoiceLine[],
      discountPercent: 0,
      taxLabel: null,
      taxPercent: 0,
      issueDate: isoDay(today),
      paymentTerms: 'NET_30' as PaymentTerms,
      dueDate: isoDay(dueDateFor('NET_30', today, null)),
      notes: null,
      vendorPayouts: facts.vendors
        .filter((v) => v.completes > 0)
        .map((v) => ({ vendorId: v.vendorId, name: v.name, completes: v.completes, cpi: v.offerCpi ?? 0, paid: false })),
      sentAt: null,
      paidAt: null,
    };
    return { saved: false, invoiceable, surveyStatus: survey.status, facts, invoice: { ...proposal, totals: invoiceTotals(proposal) } };
  }

  /** Create or update the survey's invoice. Only once fieldwork is over; a paid or cancelled invoice only changes status. */
  async save(user: AuthUser, id: string, body: unknown) {
    const survey = await this.survey(user, id);
    const input = parseBody(invoiceSchema, body);
    const existing = await this.prisma.surveyInvoice.findUnique({ where: { surveyId: id } });
    if (existing && existing.tenantId !== user.tenantId) throw new NotFoundException('Survey not found');
    if (!existing && !INVOICEABLE.includes(survey.status))
      throw new ConflictException({
        statusCode: 409,
        code: 'SURVEY_NOT_CLOSED',
        message: 'Close the survey before invoicing it: the invoice is made once fieldwork is over.',
      });
    const status: InvoiceStatusName = input.status ?? (existing?.status as InvoiceStatusName | undefined) ?? 'DRAFT';
    const locked = existing && (existing.status === 'PAID' || existing.status === 'CANCELLED');
    if (locked && status === existing.status)
      throw new ConflictException({
        statusCode: 409,
        code: 'INVOICE_LOCKED',
        message: `This invoice is ${existing.status.toLowerCase()}. Set it back to Draft or Sent to change it.`,
      });

    if (input.clientCompanyId) {
      const c = await this.prisma.company.findFirst({ where: { id: input.clientCompanyId, tenantId: user.tenantId, deletedAt: null } });
      if (!c) throw new NotFoundException('Client company not found');
    }
    const number = input.number || existing?.number || (await this.nextNumber(user.tenantId));
    const clash = await this.prisma.surveyInvoice.findFirst({ where: { tenantId: user.tenantId, number, NOT: { surveyId: id } } });
    if (clash)
      throw new ConflictException({
        statusCode: 409,
        code: 'INVOICE_NUMBER_TAKEN',
        message: `Invoice number ${number} is already used by another survey.`,
      });

    const now = new Date();
    const data = {
      number,
      status,
      clientCompanyId: input.clientCompanyId ?? null,
      billTo: input.billTo,
      poNumber: input.poNumber,
      currency: input.currency,
      billing: input.billing,
      completes: input.completes,
      ratePerComplete: input.ratePerComplete,
      fixedFee: input.fixedFee,
      extraLines: input.extraLines as unknown as Prisma.InputJsonValue,
      discountPercent: input.discountPercent,
      taxLabel: input.taxLabel,
      taxPercent: input.taxPercent,
      issueDate: input.issueDate,
      paymentTerms: input.paymentTerms,
      dueDate: dueDateFor(input.paymentTerms, input.issueDate, input.dueDate),
      notes: input.notes,
      vendorPayouts: input.vendorPayouts as unknown as Prisma.InputJsonValue,
      // Sent and paid dates are kept when the status moves on, and cleared when it goes back.
      sentAt: status === 'DRAFT' ? null : (existing?.sentAt ?? (status === 'SENT' || status === 'PAID' ? now : null)),
      paidAt: status === 'PAID' ? (existing?.paidAt ?? now) : null,
    };
    // A locked invoice only changes status (its amounts stay as they were billed).
    const saved = locked
      ? await this.prisma.surveyInvoice.update({ where: { surveyId: id }, data: { status, sentAt: data.sentAt, paidAt: data.paidAt } })
      : existing
        ? await this.prisma.surveyInvoice.update({ where: { surveyId: id }, data })
        : await this.prisma.surveyInvoice.create({ data: { ...data, tenantId: user.tenantId, surveyId: id, createdById: user.id } });
    // The first invoice moves a closed survey on to Invoicing.
    if (survey.status === 'CLOSED') {
      await this.prisma.survey.update({ where: { id }, data: { status: 'INVOICING' } });
      await this.audit.record(user, 'survey.status', 'survey', id, { from: 'CLOSED', to: 'INVOICING', by: 'invoice' });
    }
    await this.audit.record(user, existing ? 'invoice.update' : 'invoice.create', 'survey', id, {
      number,
      status,
      ...(existing && existing.status !== status ? { from: existing.status } : {}),
      total: invoiceTotals(amountsOf(saved)).total,
      currency: saved.currency,
    });
    return this.get(user, id);
  }

  private async stored(user: AuthUser, id: string) {
    const survey = await this.survey(user, id);
    const inv = await this.prisma.surveyInvoice.findUnique({ where: { surveyId: id } });
    if (!inv || inv.tenantId !== user.tenantId) throw new NotFoundException('Save the invoice first');
    const tenant = await this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { name: true } });
    const project = await this.prisma.project.findUnique({ where: { id: survey.projectId }, select: { name: true } });
    return { survey, inv, from: tenant?.name ?? '', projectName: project?.name ?? '' };
  }

  private static fileName(number: string, ext: string) {
    return `invoice-${number.replace(/[^A-Za-z0-9_.-]/g, '-')}.${ext}`;
  }

  /** A4 PDF of the invoice (client copy: vendor payouts are internal and left out). */
  async pdf(user: AuthUser, id: string, res: ExpressResponse) {
    const { survey, inv, from, projectName } = await this.stored(user, id);
    const t = invoiceTotals(amountsOf(inv), `Survey "${survey.name}"`);
    const pdf = new SimplePdf();
    const M = 50;
    const R = pdf.width - M;
    const m = (n: number) => money(n, inv.currency);
    pdf.box(0, 0, pdf.width, 8, [0.42, 0.23, 0.93]);
    pdf.text(M, 60, 'INVOICE', { size: 24, bold: true });
    pdf.text(M, 80, from, { size: 11, bold: true, color: [0.35, 0.35, 0.4] });
    const meta: Array<[string, string]> = [
      ['Invoice number', inv.number],
      ['Status', inv.status.charAt(0) + inv.status.slice(1).toLowerCase()],
      ['Issue date', isoDay(inv.issueDate) ?? '-'],
      ['Payment terms', PAYMENT_TERMS_LABEL[inv.paymentTerms as PaymentTerms] ?? inv.paymentTerms],
      ['Due date', isoDay(inv.dueDate) ?? '-'],
      ...(inv.poNumber ? ([['PO number', inv.poNumber]] as Array<[string, string]>) : []),
    ];
    meta.forEach(([k, v], i) => {
      pdf.text(R - 120, 56 + i * 15, `${k}:`, { size: 9, align: 'right', color: [0.4, 0.4, 0.45] });
      pdf.text(R, 56 + i * 15, v, { size: 9, bold: true, align: 'right' });
    });
    let y = 70 + meta.length * 15 + 10;
    pdf.text(M, y, 'BILL TO', { size: 8, bold: true, color: [0.4, 0.4, 0.45] });
    pdf.text(M + 300, y, 'PROJECT', { size: 8, bold: true, color: [0.4, 0.4, 0.45] });
    pdf.text(M + 300, y + 14, projectName, { size: 10 });
    y += 14;
    for (const l of pdf.wrap(inv.billTo || '-', 10, 260)) {
      pdf.text(M, y, l, { size: 10 });
      y += 13;
    }
    y += 16;
    const cols = { desc: M + 6, qty: R - 190, unit: R - 95, amt: R - 6 };
    pdf.box(M, y, R - M, 20, [0.95, 0.94, 0.99]);
    pdf.text(cols.desc, y + 13.5, 'Description', { size: 9, bold: true });
    pdf.text(cols.qty, y + 13.5, 'Qty', { size: 9, bold: true, align: 'right' });
    pdf.text(cols.unit, y + 13.5, 'Unit price', { size: 9, bold: true, align: 'right' });
    pdf.text(cols.amt, y + 13.5, 'Amount', { size: 9, bold: true, align: 'right' });
    y += 20;
    for (const l of t.lines) {
      if (y > pdf.height - 200) {
        pdf.addPage();
        y = 60;
      }
      const wrapped = pdf.wrap(l.description, 9.5, cols.qty - cols.desc - 60);
      wrapped.forEach((w, i) => pdf.text(cols.desc, y + 14 + i * 12, w, { size: 9.5 }));
      pdf.text(cols.qty, y + 14, l.quantity.toLocaleString('en-US'), { size: 9.5, align: 'right' });
      pdf.text(cols.unit, y + 14, m(l.unitPrice), { size: 9.5, align: 'right' });
      pdf.text(cols.amt, y + 14, m(l.amount), { size: 9.5, align: 'right' });
      y += 8 + wrapped.length * 12;
      pdf.line(M, y, R, y);
    }
    y += 18;
    const sum: Array<[string, string, boolean]> = [
      ['Subtotal', m(t.subtotal), false],
      ...(t.discount ? ([[`Discount (${inv.discountPercent}%)`, `- ${m(t.discount)}`, false]] as Array<[string, string, boolean]>) : []),
      ...(inv.taxPercent ? ([[`${inv.taxLabel || 'Tax'} (${inv.taxPercent}%)`, m(t.tax), false]] as Array<[string, string, boolean]>) : []),
      ['Total due', m(t.total), true],
    ];
    for (const [k, v, strong] of sum) {
      if (strong) {
        pdf.box(R - 230, y - 13, 230, 22, [0.42, 0.23, 0.93]);
        pdf.text(R - 220, y + 2, k, { size: 11, bold: true, color: [1, 1, 1] });
        pdf.text(R - 8, y + 2, v, { size: 11, bold: true, align: 'right', color: [1, 1, 1] });
      } else {
        pdf.text(R - 220, y, k, { size: 10, color: [0.35, 0.35, 0.4] });
        pdf.text(R - 8, y, v, { size: 10, align: 'right' });
      }
      y += strong ? 26 : 16;
    }
    if (inv.notes) {
      y += 12;
      pdf.text(M, y, 'NOTES', { size: 8, bold: true, color: [0.4, 0.4, 0.45] });
      y += 14;
      for (const l of pdf.wrap(inv.notes, 9.5, R - M)) {
        if (y > pdf.height - 50) {
          pdf.addPage();
          y = 60;
        }
        pdf.text(M, y, l, { size: 9.5 });
        y += 12.5;
      }
    }
    pdf.text(M, pdf.height - 30, `Survey: ${survey.name}`, { size: 8, color: [0.5, 0.5, 0.55] });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${InvoicesController.fileName(inv.number, 'pdf')}"`);
    res.send(pdf.toBuffer());
  }

  /** Excel workbook: the invoice sheet and, for the team, the vendor payouts and margin. */
  async xlsx(user: AuthUser, id: string, res: ExpressResponse) {
    const { survey, inv, from, projectName } = await this.stored(user, id);
    const a = amountsOf(inv);
    const t = invoiceTotals(a, `Survey "${survey.name}"`);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'SampCode';
    const fmt = `#,##0.00 "${inv.currency}"`;
    const ws = wb.addWorksheet('Invoice');
    ws.columns = [{ width: 48 }, { width: 14 }, { width: 18 }, { width: 18 }];
    ws.addRow(['Invoice', inv.number]).font = { bold: true, size: 14 };
    const info: Array<[string, string]> = [
      ['From', from],
      ['Bill to', inv.billTo ?? ''],
      ['Project', projectName],
      ['Survey', survey.name],
      ['Status', inv.status],
      ['PO number', inv.poNumber ?? ''],
      ['Issue date', isoDay(inv.issueDate) ?? ''],
      ['Payment terms', PAYMENT_TERMS_LABEL[inv.paymentTerms as PaymentTerms] ?? inv.paymentTerms],
      ['Due date', isoDay(inv.dueDate) ?? ''],
      ['Currency', inv.currency],
    ];
    for (const [k, v] of info) ws.addRow([k, v]).getCell(1).font = { bold: true };
    ws.addRow([]);
    const head = ws.addRow(['Description', 'Quantity', 'Unit price', 'Amount']);
    head.font = { bold: true };
    for (const l of t.lines) {
      const r = ws.addRow([l.description, l.quantity, l.unitPrice, l.amount]);
      r.getCell(3).numFmt = fmt;
      r.getCell(4).numFmt = fmt;
    }
    ws.addRow([]);
    const totals: Array<[string, number]> = [
      ['Subtotal', t.subtotal],
      [`Discount (${inv.discountPercent}%)`, -t.discount],
      [`${inv.taxLabel || 'Tax'} (${inv.taxPercent}%)`, t.tax],
      ['Total due', t.total],
    ];
    for (const [k, v] of totals) {
      const r = ws.addRow(['', '', k, v]);
      r.getCell(4).numFmt = fmt;
      if (k === 'Total due') r.font = { bold: true };
    }
    if (inv.notes) {
      ws.addRow([]);
      ws.addRow(['Notes']).font = { bold: true };
      ws.addRow([inv.notes]);
    }
    const vs = wb.addWorksheet('Vendor payouts');
    vs.columns = [{ width: 32 }, { width: 14 }, { width: 18 }, { width: 18 }, { width: 10 }];
    vs.addRow(['Vendor', 'Completes', 'Cost per complete', 'Owed', 'Paid']).font = { bold: true };
    for (const v of a.vendorPayouts) {
      const r = vs.addRow([v.name, v.completes, v.cpi, Math.round(v.completes * v.cpi * 100) / 100, v.paid ? 'Yes' : 'No']);
      r.getCell(3).numFmt = fmt;
      r.getCell(4).numFmt = fmt;
    }
    vs.addRow([]);
    for (const [k, v] of [
      ['Billed before tax', t.taxable],
      ['Vendor cost', t.vendorCost],
      ['Still to pay vendors', t.vendorUnpaid],
      ['Margin', t.margin],
    ] as Array<[string, number]>) {
      const r = vs.addRow([k, '', '', v]);
      r.getCell(1).font = { bold: true };
      r.getCell(4).numFmt = fmt;
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${InvoicesController.fileName(inv.number, 'xlsx')}"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }
}

export function invoicesControllerRoutes(r: Router, c: InvoicesController, kit: RouteKit) {
  r.get(
    '/api/surveys/:id/invoice',
    ...kit.route({ controller: 'InvoicesController', handler: 'get', method: 'get', roles: [...READERS] }, (req) =>
      c.get(req.user as AuthUser, req.params.id),
    ),
  );
  r.put(
    '/api/surveys/:id/invoice',
    ...kit.route(
      { controller: 'InvoicesController', handler: 'save', method: 'put', roles: [...CAN_EDIT], throttle: { limit: 60, ttl: 60_000 } },
      (req) => c.save(req.user as AuthUser, req.params.id, req.body),
    ),
  );
  r.get(
    '/api/surveys/:id/invoice.pdf',
    ...kit.route(
      {
        controller: 'InvoicesController',
        handler: 'pdf',
        method: 'get',
        roles: [...READERS],
        throttle: { limit: 30, ttl: 60_000 },
        raw: true,
      },
      (req, res) => c.pdf(req.user as AuthUser, req.params.id, res),
    ),
  );
  r.get(
    '/api/surveys/:id/invoice.xlsx',
    ...kit.route(
      {
        controller: 'InvoicesController',
        handler: 'xlsx',
        method: 'get',
        roles: [...READERS],
        throttle: { limit: 30, ttl: 60_000 },
        raw: true,
      },
      (req, res) => c.xlsx(req.user as AuthUser, req.params.id, res),
    ),
  );
}
