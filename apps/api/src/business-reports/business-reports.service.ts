/**
 * Reports section (ADR 0071): one combined view of every survey the member can see, across projects, clients and
 * vendors. Five reports share one engine: the same response counts, grouped differently.
 *
 *   overall     one row per survey and sample source (vendor, or the survey's own link)
 *   conversion  one row per survey: the respondent funnel and its ratios
 *   client      one row per client company
 *   vendor      one row per vendor company
 *   clicks      one row per day
 *
 * Counts come from Response (real interviews only, test links left out) started inside the date range, plus entry
 * rejections that never became an interview (RedirectEvent without a response), which count as gross clicks only.
 * Money comes only from survey invoices (ADR 0070, SurveyInvoice): a survey without a saved invoice has no revenue
 * or payout, shown as empty, never as 0. SampCode keeps no project manager or sales person, so those filters are
 * listed as unavailable instead of being made up.
 */
import ExcelJS from 'exceljs';
import { z } from 'zod';
import type { InterviewMode } from '@zapx/db';
import type { PrismaService } from '../common/prisma.service';
import type { AccessService } from '../common/access.service';
import type { AuthUser } from '../auth/auth.types';
import { BadRequestException } from '../http/errors';

export const REPORT_KINDS = ['overall', 'conversion', 'client', 'vendor', 'clicks'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export type ColumnType = 'text' | 'int' | 'money' | 'percent' | 'minutes';
export interface ColumnDef {
  key: string;
  label: string;
  type: ColumnType;
  /** One line shown in the column picker and the export notes. */
  hint: string;
}

/** Every column a report can show. Which ones a report offers is in KIND_COLUMNS. */
export const COLUMNS: ColumnDef[] = [
  { key: 'date', label: 'Date', type: 'text', hint: 'Day the respondents started (your time zone).' },
  { key: 'clientName', label: 'Client Name', type: 'text', hint: "The project's client (Companies page)." },
  { key: 'contactPerson', label: "Client's Contact Person", type: 'text', hint: 'Contact name saved on the client company.' },
  { key: 'vendorName', label: 'Vendor Name', type: 'text', hint: 'Sample vendor, or "Survey link" for respondents who came without one.' },
  { key: 'vendorCode', label: 'Vendor ID', type: 'text', hint: 'The vendor ID used on links (vid=).' },
  { key: 'projectId', label: 'Project ID', type: 'text', hint: "SampCode's ID of the project." },
  { key: 'projectName', label: 'Project Name', type: 'text', hint: 'Project the survey belongs to.' },
  { key: 'surveyName', label: 'Survey Name', type: 'text', hint: 'Survey name.' },
  { key: 'surveyStatus', label: 'Survey Status', type: 'text', hint: 'Draft, Live, Hold or Closed now.' },
  { key: 'category', label: 'Sample Option', type: 'text', hint: 'Project category: B2B, B2C or Healthcare.' },
  { key: 'surveys', label: 'Surveys', type: 'int', hint: 'Surveys with activity in the date range.' },
  { key: 'clicks', label: 'Clicks', type: 'int', hint: 'Unique respondents who entered the survey (one per respondent ID).' },
  {
    key: 'grossClicks',
    label: 'Gross Clicks',
    type: 'int',
    hint: 'Clicks plus entries turned away before the survey started (duplicates, closed vendor, security).',
  },
  { key: 'complete', label: 'Complete', type: 'int', hint: 'Counted completes (completes rejected in quality review left out).' },
  { key: 'target', label: 'Target', type: 'int', hint: 'Completes the survey needs (set after publishing).' },
  { key: 'terminate', label: 'Terminate', type: 'int', hint: 'Screened out by termination rules.' },
  { key: 'quotaFull', label: 'Quota Full', type: 'int', hint: 'Turned away because their quota was full.' },
  {
    key: 'rejected',
    label: 'Rejected',
    type: 'int',
    hint: 'Quality fails, security rejects, duplicates and completes rejected in review.',
  },
  { key: 'dropOff', label: 'Drop-off', type: 'int', hint: 'Started but did not finish (still in progress or partial).' },
  { key: 'revenue', label: 'Revenue', type: 'money', hint: "Completes x the client price per complete from the survey's invoice." },
  { key: 'payout', label: 'Payout', type: 'money', hint: "Completes x the vendor's cost per complete from the survey's invoice." },
  { key: 'profit', label: 'Profit', type: 'money', hint: 'Revenue minus payout.' },
  { key: 'costPerClick', label: 'Cost per Click', type: 'money', hint: 'Payout / clicks.' },
  { key: 'revenuePerClick', label: 'Revenue per Click', type: 'money', hint: 'Revenue / clicks.' },
  { key: 'profitPerClick', label: 'Profit per Click', type: 'money', hint: 'Profit / clicks.' },
  { key: 'conversionRatio', label: 'Conversion Ratio', type: 'percent', hint: 'Completes / clicks.' },
  { key: 'incidence', label: 'Incidence', type: 'percent', hint: 'Completes / (completes + terminates).' },
  { key: 'rejectionRatio', label: 'Rejection Ratio', type: 'percent', hint: 'Rejected / clicks.' },
  { key: 'dropOffRatio', label: 'Drop-off Ratio', type: 'percent', hint: 'Drop-offs / clicks.' },
  { key: 'avgLoi', label: 'Avg LOI (min)', type: 'minutes', hint: 'Mean interview length of completes, in minutes.' },
  { key: 'currency', label: 'Currency', type: 'text', hint: 'Currency of the invoice the money columns come from.' },
];
const COLUMN = new Map(COLUMNS.map((c) => [c.key, c]));

const FUNNEL = ['clicks', 'grossClicks', 'complete', 'terminate', 'quotaFull', 'rejected', 'dropOff'];
const MONEY = ['revenue', 'payout', 'profit', 'costPerClick', 'revenuePerClick', 'profitPerClick', 'currency'];
const RATIOS = ['conversionRatio', 'incidence', 'rejectionRatio', 'dropOffRatio', 'avgLoi'];

/** Columns each report offers, in order, and the ones ticked when the report opens. */
export const KIND_COLUMNS: Record<ReportKind, { all: string[]; defaults: string[] }> = {
  overall: {
    all: [
      'clientName',
      'contactPerson',
      'vendorName',
      'vendorCode',
      'projectId',
      'projectName',
      'surveyName',
      'surveyStatus',
      'category',
      ...FUNNEL,
      ...MONEY,
      ...RATIOS,
    ],
    defaults: [
      'clientName',
      'vendorName',
      'projectId',
      'projectName',
      'clicks',
      'grossClicks',
      'complete',
      'revenue',
      'payout',
      'costPerClick',
      'revenuePerClick',
      'profitPerClick',
      'conversionRatio',
      'rejectionRatio',
    ],
  },
  conversion: {
    all: ['projectId', 'projectName', 'surveyName', 'surveyStatus', 'clientName', 'target', ...FUNNEL, ...RATIOS],
    defaults: [
      'projectName',
      'surveyName',
      'surveyStatus',
      'target',
      ...FUNNEL,
      'conversionRatio',
      'incidence',
      'rejectionRatio',
      'dropOffRatio',
      'avgLoi',
    ],
  },
  client: {
    all: ['clientName', 'contactPerson', 'surveys', ...FUNNEL, ...MONEY, ...RATIOS],
    defaults: [
      'clientName',
      'contactPerson',
      'surveys',
      'clicks',
      'complete',
      'revenue',
      'payout',
      'profit',
      'conversionRatio',
      'rejectionRatio',
    ],
  },
  vendor: {
    all: ['vendorName', 'vendorCode', 'surveys', ...FUNNEL, ...MONEY, ...RATIOS],
    defaults: [
      'vendorName',
      'surveys',
      'clicks',
      'grossClicks',
      'complete',
      'rejected',
      'payout',
      'costPerClick',
      'conversionRatio',
      'rejectionRatio',
    ],
  },
  clicks: {
    all: ['date', 'surveys', ...FUNNEL, 'conversionRatio', 'rejectionRatio'],
    defaults: ['date', 'surveys', 'clicks', 'grossClicks', 'complete', 'conversionRatio', 'rejectionRatio'],
  },
};

export const KIND_TITLE: Record<ReportKind, string> = {
  overall: 'Overall report',
  conversion: 'Conversion report',
  client: 'Client report',
  vendor: 'Vendor report',
  clicks: 'Clicks report',
};

const MODES: InterviewMode[] = ['CAWI', 'CATI', 'CAPI'];
const list = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) =>
    (Array.isArray(v) ? v : (v ?? '').split(','))
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 200),
  );
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional();

export const reportQuerySchema = z.object({
  /** First and last day, inclusive, in the member's time zone (`tz`). Empty = since the first survey. */
  from: day,
  to: day,
  /** IANA time zone the days are in, e.g. Asia/Kolkata. */
  tz: z.string().max(64).optional(),
  clients: list,
  contacts: list,
  vendors: list,
  categories: list,
  modes: list,
  countries: list,
  projects: list,
  surveys: list,
  statuses: list,
  columns: list,
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

type Cell = string | number | null;
export type ReportRow = Record<string, Cell>;
export interface ReportResult {
  kind: ReportKind;
  title: string;
  from: string | null;
  to: string | null;
  tz: string;
  generatedAt: string;
  columns: ColumnDef[];
  rows: ReportRow[];
  totals: ReportRow;
  notes: string[];
}

interface Counts {
  clicks: number;
  rejectedAtEntry: number;
  complete: number;
  terminate: number;
  quotaFull: number;
  rejected: number;
  dropOff: number;
  loiMs: number;
  loiN: number;
}
const zero = (): Counts => ({
  clicks: 0,
  rejectedAtEntry: 0,
  complete: 0,
  terminate: 0,
  quotaFull: 0,
  rejected: 0,
  dropOff: 0,
  loiMs: 0,
  loiN: 0,
});
function addCounts(a: Counts, b: Counts) {
  for (const k of Object.keys(a) as Array<keyof Counts>) a[k] += b[k];
}

interface Money {
  revenue: number | null;
  payout: number | null;
  currency: string | null;
}

const isTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Minutes the zone is ahead of UTC at a moment. */
function tzOffsetMinutes(tz: string, at: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** Midnight at the start of a YYYY-MM-DD day in a time zone, as a UTC instant. */
export function startOfDay(dayText: string, tz: string): Date {
  const utcMidnight = new Date(`${dayText}T00:00:00.000Z`);
  const guess = new Date(utcMidnight.getTime() - tzOffsetMinutes(tz, utcMidnight) * 60_000);
  // Second pass for days where the offset changes (daylight saving).
  return new Date(utcMidnight.getTime() - tzOffsetMinutes(tz, guess) * 60_000);
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
const money = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
const perClick = (n: number | null, clicks: number) => (n === null || clicks <= 0 ? null : Math.round((n / clicks) * 10000) / 10000);
const CATEGORY_LABEL: Record<string, string> = { B2B: 'B2B', B2C: 'B2C', HEALTHCARE: 'Healthcare' };
const STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'Hold', CLOSED: 'Closed', INVOICING: 'Invoicing' };
const DIRECT = '__direct__';

interface SurveyInfo {
  id: string;
  name: string;
  status: string;
  targetCompletes: number | null;
  projectId: string;
  projectName: string;
  clientKey: string;
  clientName: string;
  contactPerson: string;
  category: string;
}
interface VendorInfo {
  key: string;
  name: string;
  code: string;
}

/** Client filter value: the client company's id, or `name:<client>` for projects with a typed client only. */
const clientKeyOf = (p: { clientId: string | null; client: string | null }) =>
  p.clientId ? p.clientId : p.client?.trim() ? `name:${p.client.trim().toLowerCase()}` : 'none';
/** Vendor filter value: the vendor company's id, or `name:<vendor>` for vendors not added from the Companies page. */
const vendorKeyOf = (v: { companyId: string | null; name: string }) => (v.companyId ? v.companyId : `name:${v.name.trim().toLowerCase()}`);

export class BusinessReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  /** Choices for the filters: only what the member can see. */
  async options(user: AuthUser) {
    const [surveys, vendors, companies, countryRows] = await Promise.all([
      this.prisma.survey.findMany({
        where: this.access.surveys(user),
        select: {
          id: true,
          name: true,
          status: true,
          projectId: true,
          project: { select: { name: true, client: true, clientId: true, category: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.vendor.findMany({ where: this.access.vendors(user), select: { name: true, code: true, companyId: true } }),
      this.prisma.company.findMany({
        where: { tenantId: user.tenantId, deletedAt: null },
        select: { id: true, name: true, kind: true, contactName: true },
      }),
      this.prisma.response.groupBy({
        by: ['country'],
        where: { tenantId: user.tenantId, isTest: false, country: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const company = new Map(companies.map((c) => [c.id, c]));
    const clients = new Map<string, { value: string; label: string; contact: string | null }>();
    const projects = new Map<string, { value: string; label: string }>();
    const categories = new Set<string>();
    for (const s of surveys) {
      const key = clientKeyOf(s.project);
      if (key !== 'none' && !clients.has(key)) {
        const c = s.project.clientId ? company.get(s.project.clientId) : undefined;
        clients.set(key, { value: key, label: c?.name ?? s.project.client ?? 'Client', contact: c?.contactName?.trim() || null });
      }
      projects.set(s.projectId, { value: s.projectId, label: s.project.name });
      if (s.project.category) categories.add(s.project.category);
    }
    // Client companies with no project yet are offered too, so the list matches the Companies page.
    for (const c of companies)
      if ((c.kind === 'CLIENT' || c.kind === 'BOTH') && !clients.has(c.id) && !isScopedUser(user))
        clients.set(c.id, { value: c.id, label: c.name, contact: c.contactName?.trim() || null });
    const vendorOpts = new Map<string, { value: string; label: string }>();
    for (const v of vendors) {
      const key = vendorKeyOf(v);
      if (!vendorOpts.has(key))
        vendorOpts.set(key, { value: key, label: v.companyId ? (company.get(v.companyId)?.name ?? v.name) : v.name });
    }
    const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
    const contacts = [...new Set([...clients.values()].map((c) => c.contact).filter((c): c is string => !!c))].sort();
    return {
      kinds: REPORT_KINDS.map((k) => ({
        value: k,
        label: KIND_TITLE[k],
        columns: KIND_COLUMNS[k].all,
        defaults: KIND_COLUMNS[k].defaults,
      })),
      columns: COLUMNS,
      filters: {
        clients: [...clients.values()].sort(byLabel),
        contacts: contacts.map((c) => ({ value: c, label: c })),
        vendors: [{ value: DIRECT, label: 'Survey link (no vendor)' }, ...[...vendorOpts.values()].sort(byLabel)],
        categories: ['B2B', 'B2C', 'HEALTHCARE'].map((c) => ({ value: c, label: CATEGORY_LABEL[c]!, used: categories.has(c) })),
        modes: [
          { value: 'CAWI', label: 'Online' },
          { value: 'CATI', label: 'Phone' },
          { value: 'CAPI', label: 'Face to face' },
        ],
        countries: countryRows
          .map((r) => (r.country ?? '').toUpperCase())
          .filter((c, i, all) => c && all.indexOf(c) === i)
          .sort()
          .map((c) => ({ value: c, label: c })),
        projects: [...projects.values()].sort(byLabel),
        surveys: surveys.map((s) => ({ value: s.id, label: s.name, project: s.project.name, projectId: s.projectId })),
        statuses: ['DRAFT', 'LIVE', 'PAUSED', 'CLOSED', 'INVOICING'].map((s) => ({ value: s, label: STATUS_LABEL[s]! })),
      },
      /** Filters of other tools that SampCode has no data for. */
      unavailable: [
        { key: 'projectManager', label: 'Project Manager', reason: 'Projects have no project manager field yet.' },
        { key: 'salesPerson', label: 'Sales Person', reason: 'Projects have no sales person field yet.' },
      ],
    };
  }

  async run(user: AuthUser, kind: string, rawQuery: unknown): Promise<ReportResult> {
    if (!(REPORT_KINDS as readonly string[]).includes(kind)) throw new BadRequestException(`Unknown report "${kind}"`);
    const k = kind as ReportKind;
    const parsed = reportQuerySchema.safeParse(rawQuery ?? {});
    if (!parsed.success) throw new BadRequestException(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    const q = parsed.data;
    const tz = q.tz && isTz(q.tz) ? q.tz : 'UTC';
    if (q.from && q.to && q.from > q.to) throw new BadRequestException('The start date is after the end date');
    const from = q.from ? startOfDay(q.from, tz) : null;
    const toExclusive = q.to ? startOfDay(nextDay(q.to), tz) : null;

    // ---- Surveys in scope, after the project-level filters --------------------------------------------------
    const companies = await this.prisma.company.findMany({
      where: { tenantId: user.tenantId },
      select: { id: true, name: true, contactName: true, code: true },
    });
    const company = new Map(companies.map((c) => [c.id, c]));
    const surveysRaw = await this.prisma.survey.findMany({
      where: {
        ...this.access.surveys(user),
        ...(q.surveys.length ? { id: { in: q.surveys } } : {}),
        ...(q.projects.length ? { projectId: { in: q.projects } } : {}),
        ...(q.statuses.length ? { status: { in: q.statuses as never } } : {}),
      },
      select: {
        id: true,
        name: true,
        status: true,
        targetCompletes: true,
        projectId: true,
        project: { select: { name: true, client: true, clientId: true, category: true } },
      },
    });
    const contacts = new Set(q.contacts.map((c) => c.toLowerCase()));
    const surveys = new Map<string, SurveyInfo>();
    for (const s of surveysRaw) {
      const clientKey = clientKeyOf(s.project);
      const c = s.project.clientId ? company.get(s.project.clientId) : undefined;
      const info: SurveyInfo = {
        id: s.id,
        name: s.name,
        status: s.status,
        targetCompletes: s.targetCompletes,
        projectId: s.projectId,
        projectName: s.project.name,
        clientKey,
        clientName: c?.name ?? s.project.client?.trim() ?? '',
        contactPerson: c?.contactName?.trim() ?? '',
        category: s.project.category ?? '',
      };
      if (q.clients.length && !q.clients.includes(clientKey)) continue;
      if (contacts.size && !contacts.has(info.contactPerson.toLowerCase())) continue;
      if (q.categories.length && !q.categories.includes(info.category)) continue;
      surveys.set(s.id, info);
    }
    const surveyIds = [...surveys.keys()];

    // ---- Vendors of those surveys' projects (deleted ones too: old interviews still name them) ---------------
    const projectIds = [...new Set([...surveys.values()].map((s) => s.projectId))];
    const vendorRows = projectIds.length
      ? await this.prisma.vendor.findMany({
          where: { tenantId: user.tenantId, projectId: { in: projectIds } },
          select: { id: true, name: true, code: true, companyId: true },
        })
      : [];
    const vendors = new Map<string, VendorInfo>();
    for (const v of vendorRows) {
      const c = v.companyId ? company.get(v.companyId) : undefined;
      vendors.set(v.id, { key: vendorKeyOf(v), name: c?.name ?? v.name, code: v.code });
    }
    const directWanted = q.vendors.includes(DIRECT);
    const vendorIdFilter = q.vendors.length ? vendorRows.filter((v) => q.vendors.includes(vendorKeyOf(v))).map((v) => v.id) : null;

    // ---- Counts ---------------------------------------------------------------------------------------------
    const dateMatch = (field: string) => ({
      ...(from || toExclusive
        ? {
            [field]: {
              ...(from ? { $gte: { $date: from.toISOString() } } : {}),
              ...(toExclusive ? { $lt: { $date: toExclusive.toISOString() } } : {}),
            },
          }
        : {}),
    });
    const vendorMatch = vendorIdFilter
      ? { $or: [{ vendorId: { $in: vendorIdFilter } }, ...(directWanted ? [{ vendorId: null }] : [])] }
      : {};
    const modes = q.modes.filter((m): m is InterviewMode => (MODES as string[]).includes(m));
    const countries = q.countries.map((c) => c.toUpperCase());
    const countryMatch = countries.length ? { country: { $in: [...countries, ...countries.map((c) => c.toLowerCase())] } } : {};
    const dayExpr = (field: string) => ({ $dateToString: { format: '%Y-%m-%d', date: `$${field}`, timezone: tz } });

    type Agg = { _id: { s: string; v: string | null; d?: string; st: string; rr: boolean }; n: number; loi: number; loiN: number };
    const responseAgg: Agg[] = surveyIds.length
      ? ((await this.prisma.response.aggregateRaw({
          pipeline: [
            {
              $match: {
                tenantId: user.tenantId,
                surveyId: { $in: surveyIds },
                isTest: false,
                ...dateMatch('startedAt'),
                ...vendorMatch,
                ...(modes.length ? { mode: { $in: modes } } : {}),
                ...countryMatch,
              },
            },
            {
              $project: {
                surveyId: 1,
                vendorId: 1,
                status: 1,
                rr: { $and: [{ $eq: ['$status', 'COMPLETE'] }, { $eq: ['$reviewState', 'REJECTED'] }] },
                d: dayExpr('startedAt'),
                ms: {
                  $cond: [
                    { $and: [{ $eq: ['$status', 'COMPLETE'] }, { $ne: ['$completedAt', null] }, { $ne: ['$startedAt', null] }] },
                    { $subtract: ['$completedAt', '$startedAt'] },
                    null,
                  ],
                },
              },
            },
            {
              $group: {
                _id: { s: '$surveyId', v: '$vendorId', st: '$status', rr: '$rr', ...(k === 'clicks' ? { d: '$d' } : {}) },
                n: { $sum: 1 },
                // Interviews over 24 hours are left out of the length, as on the dashboard.
                loi: { $sum: { $cond: [{ $and: [{ $gte: ['$ms', 0] }, { $lte: ['$ms', 86_400_000] }] }, '$ms', 0] } },
                loiN: { $sum: { $cond: [{ $and: [{ $gte: ['$ms', 0] }, { $lte: ['$ms', 86_400_000] }] }, 1, 0] } },
              },
            },
          ],
        })) as unknown as Agg[])
      : [];
    // Entry rejections without an interview (closed vendor, duplicate, security): gross clicks only. They carry no
    // mode or country, so a mode or country filter leaves them out.
    type EntryAgg = { _id: { s: string; v: string | null; d?: string }; n: number };
    const entryAgg: EntryAgg[] =
      surveyIds.length && !modes.length && !countries.length
        ? ((await this.prisma.redirectEvent.aggregateRaw({
            pipeline: [
              {
                $match: {
                  tenantId: user.tenantId,
                  surveyId: { $in: surveyIds },
                  isTest: false,
                  responseId: null,
                  ...dateMatch('createdAt'),
                  ...vendorMatch,
                },
              },
              {
                $group: { _id: { s: '$surveyId', v: '$vendorId', ...(k === 'clicks' ? { d: dayExpr('createdAt') } : {}) }, n: { $sum: 1 } },
              },
            ],
          })) as unknown as EntryAgg[])
        : [];

    // Per survey + vendor (+ day for the clicks report).
    const cells = new Map<string, { s: string; v: string | null; d: string | null; c: Counts }>();
    const cell = (s: string, v: string | null, d: string | null) => {
      const key = `${s}|${v ?? ''}|${d ?? ''}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { s, v, d, c: zero() }));
      return c.c;
    };
    for (const r of responseAgg) {
      const c = cell(r._id.s, r._id.v ?? null, r._id.d ?? null);
      const n = Number(r.n);
      c.clicks += n;
      if (r._id.st === 'COMPLETE' && !r._id.rr) c.complete += n;
      else if (r._id.st === 'COMPLETE' && r._id.rr) c.rejected += n;
      else if (r._id.st === 'TERMINATE') c.terminate += n;
      else if (r._id.st === 'QUOTA_FULL') c.quotaFull += n;
      else if (r._id.st === 'QUALITY_FAIL' || r._id.st === 'SECURITY_REJECT' || r._id.st === 'DUPLICATE') c.rejected += n;
      else if (r._id.st === 'IN_PROGRESS' || r._id.st === 'PARTIAL') c.dropOff += n;
      if (r._id.st === 'COMPLETE' && !r._id.rr) {
        c.loiMs += Number(r.loi);
        c.loiN += Number(r.loiN);
      }
    }
    for (const r of entryAgg) cell(r._id.s, r._id.v ?? null, r._id.d ?? null).rejectedAtEntry += Number(r.n);

    // ---- Money from invoices ---------------------------------------------------------------------------------
    const invoices = await this.invoices(user.tenantId, surveyIds);
    const moneyOf = (s: string, v: string | null, completes: number): Money => {
      const inv = invoices.get(s);
      if (!inv) return { revenue: null, payout: null, currency: null };
      const payout = inv.cpi.has(v ?? '') ? inv.cpi.get(v ?? '')! * completes : null;
      return { revenue: inv.revenuePerComplete * completes, payout, currency: inv.currency };
    };

    // ---- Group into report rows -----------------------------------------------------------------------------
    interface Group {
      key: string;
      sort: string;
      fixed: ReportRow;
      c: Counts;
      surveys: Set<string>;
      revenue: number | null;
      payout: number | null;
      currencies: Set<string>;
      unpriced: boolean;
    }
    const groups = new Map<string, Group>();
    for (const x of cells.values()) {
      const s = surveys.get(x.s);
      if (!s) continue;
      const v = x.v ? vendors.get(x.v) : undefined;
      const vendorName = x.v ? (v?.name ?? 'Removed vendor') : 'Survey link';
      let key: string;
      let sort: string;
      let fixed: ReportRow;
      if (k === 'overall') {
        key = `${x.s}|${x.v ?? DIRECT}`;
        sort = `${s.clientName}|${s.projectName}|${s.name}|${vendorName}`.toLowerCase();
        fixed = {
          clientName: s.clientName || null,
          contactPerson: s.contactPerson || null,
          vendorName,
          vendorCode: v?.code ?? null,
          projectId: s.projectId,
          projectName: s.projectName,
          surveyName: s.name,
          surveyStatus: STATUS_LABEL[s.status] ?? s.status,
          category: CATEGORY_LABEL[s.category] ?? (s.category || null),
        };
      } else if (k === 'conversion') {
        key = x.s;
        sort = `${s.projectName}|${s.name}`.toLowerCase();
        fixed = {
          projectId: s.projectId,
          projectName: s.projectName,
          surveyName: s.name,
          surveyStatus: STATUS_LABEL[s.status] ?? s.status,
          clientName: s.clientName || null,
          target: s.targetCompletes,
        };
      } else if (k === 'client') {
        key = s.clientKey;
        sort = (s.clientName || '~').toLowerCase();
        fixed = { clientName: s.clientName || 'No client', contactPerson: s.contactPerson || null };
      } else if (k === 'vendor') {
        key = x.v ? (v?.key ?? x.v) : DIRECT;
        sort = vendorName.toLowerCase();
        fixed = { vendorName, vendorCode: x.v ? ((v && company.get(v.key)?.code) ?? v?.code ?? null) : null };
      } else {
        key = x.d ?? '';
        sort = key;
        fixed = { date: x.d };
      }
      let g = groups.get(key);
      if (!g)
        groups.set(
          key,
          (g = { key, sort, fixed, c: zero(), surveys: new Set(), revenue: null, payout: null, currencies: new Set(), unpriced: false }),
        );
      addCounts(g.c, x.c);
      g.surveys.add(x.s);
      if (k !== 'clicks' && k !== 'conversion') {
        const m = moneyOf(x.s, x.v, x.c.complete);
        if (m.currency) g.currencies.add(m.currency);
        if (m.revenue === null) g.unpriced = true;
        else g.revenue = (g.revenue ?? 0) + m.revenue;
        if (m.payout !== null) g.payout = (g.payout ?? 0) + m.payout;
        else if (x.c.complete > 0) g.unpriced = true;
      }
    }

    const finish = (
      fixed: ReportRow,
      c: Counts,
      surveysN: number,
      revenue: number | null,
      payout: number | null,
      currencies: Set<string>,
    ): ReportRow => {
      const mixed = currencies.size > 1;
      const rev = mixed ? null : revenue;
      const pay = mixed ? null : payout;
      const profit = rev !== null && pay !== null ? rev - pay : null;
      const clicks = c.clicks;
      return {
        ...fixed,
        surveys: surveysN,
        clicks,
        grossClicks: clicks + c.rejectedAtEntry,
        complete: c.complete,
        terminate: c.terminate,
        quotaFull: c.quotaFull,
        rejected: c.rejected,
        dropOff: c.dropOff,
        revenue: money(rev),
        payout: money(pay),
        profit: money(profit),
        costPerClick: perClick(pay, clicks),
        revenuePerClick: perClick(rev, clicks),
        profitPerClick: perClick(profit, clicks),
        conversionRatio: pct(c.complete, clicks),
        incidence: pct(c.complete, c.complete + c.terminate),
        rejectionRatio: pct(c.rejected, clicks),
        dropOffRatio: pct(c.dropOff, clicks),
        avgLoi: c.loiN ? Math.round((c.loiMs / c.loiN / 60_000) * 10) / 10 : null,
        currency: mixed ? 'Mixed' : ([...currencies][0] ?? null),
      };
    };

    const sorted = [...groups.values()].sort((a, b) => a.sort.localeCompare(b.sort));
    const rows = sorted.map((g) => finish(g.fixed, g.c, g.surveys.size, g.revenue, g.payout, g.currencies));
    const all = zero();
    const allSurveys = new Set<string>();
    let rev: number | null = null;
    let pay: number | null = null;
    const currencies = new Set<string>();
    let unpriced = false;
    for (const g of sorted) {
      addCounts(all, g.c);
      for (const s of g.surveys) allSurveys.add(s);
      if (g.revenue !== null) rev = (rev ?? 0) + g.revenue;
      if (g.payout !== null) pay = (pay ?? 0) + g.payout;
      for (const c of g.currencies) currencies.add(c);
      unpriced ||= g.unpriced;
    }
    const totals = finish({}, all, allSurveys.size, rev, pay, currencies);
    // A target only adds up per survey.
    if (k === 'conversion') totals.target = [...allSurveys].reduce((n, id) => n + (surveys.get(id)?.targetCompletes ?? 0), 0) || null;

    // ---- Columns and notes ----------------------------------------------------------------------------------
    const offered = KIND_COLUMNS[k].all;
    const picked = q.columns.filter((c) => offered.includes(c));
    const columns = (picked.length ? picked : KIND_COLUMNS[k].defaults).map((key) => COLUMN.get(key)!);
    const notes: string[] = [];
    const wantsMoney = columns.some((c) => c.type === 'money');
    if (wantsMoney && invoices.size === 0)
      notes.push(
        'Revenue and payout come from survey invoices. No survey in this report has an invoice yet, so the money columns are empty.',
      );
    else if (wantsMoney && unpriced)
      notes.push(
        'Some rows have no revenue or payout because their survey has no invoice yet, or the invoice has no cost per complete for that vendor. Totals add up only the priced rows.',
      );
    if (wantsMoney && currencies.size > 1) notes.push('Invoices use more than one currency, so money is not added up across them.');
    if ((modes.length || countries.length) && columns.some((c) => c.key === 'grossClicks'))
      notes.push(
        'Entries turned away before the survey started have no mode or country, so gross clicks equal clicks while a mode or country filter is on.',
      );

    return {
      kind: k,
      title: KIND_TITLE[k],
      from: q.from ?? null,
      to: q.to ?? null,
      tz,
      generatedAt: new Date().toISOString(),
      columns,
      rows: rows.map((r) => pick(r, columns)),
      totals: pick(totals, columns),
      notes,
    };
  }

  /**
   * Price per complete and vendor cost per complete of each survey, from its invoice (ADR 0070). Read straight from
   * the SurveyInvoice collection, so reports work whether or not invoicing is installed: no collection, no money.
   * Cancelled invoices are left out. Revenue per complete = the invoice's amount before tax (fieldwork line, extra
   * lines, minus discount) / completes billed.
   */
  private async invoices(tenantId: string, surveyIds: string[]) {
    const out = new Map<string, { revenuePerComplete: number; currency: string; cpi: Map<string, number> }>();
    if (!surveyIds.length) return out;
    let docs: Array<Record<string, unknown>>;
    try {
      const res = (await this.prisma.$runCommandRaw({
        find: 'SurveyInvoice',
        filter: { tenantId, surveyId: { $in: surveyIds }, status: { $ne: 'CANCELLED' } },
        projection: {
          surveyId: 1,
          currency: 1,
          billing: 1,
          completes: 1,
          ratePerComplete: 1,
          fixedFee: 1,
          extraLines: 1,
          discountPercent: 1,
          vendorPayouts: 1,
        },
        batchSize: 10_000,
      })) as { cursor?: { firstBatch?: Array<Record<string, unknown>> } };
      docs = res.cursor?.firstBatch ?? [];
    } catch {
      return out;
    }
    const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    for (const d of docs) {
      const completes = num(d.completes);
      const main = d.billing === 'FIXED' ? num(d.fixedFee) : completes * num(d.ratePerComplete);
      const extras = Array.isArray(d.extraLines)
        ? (d.extraLines as Array<Record<string, unknown>>).reduce((s, l) => s + num(l.quantity) * num(l.unitPrice), 0)
        : 0;
      const taxable = (main + extras) * (1 - num(d.discountPercent) / 100);
      const cpi = new Map<string, number>();
      if (Array.isArray(d.vendorPayouts))
        for (const p of d.vendorPayouts as Array<Record<string, unknown>>)
          cpi.set(typeof p.vendorId === 'string' ? p.vendorId : '', num(p.cpi));
      out.set(String(d.surveyId), {
        revenuePerComplete: completes > 0 ? taxable / completes : 0,
        currency: typeof d.currency === 'string' ? d.currency : 'USD',
        cpi,
      });
    }
    return out;
  }

  // ---- Downloads ---------------------------------------------------------------------------------------------

  async csv(user: AuthUser, kind: string, query: unknown) {
    const r = await this.run(user, kind, query);
    const esc = (v: Cell) => {
      if (v === null || v === undefined) return '';
      const s = String(v);
      // Cells that a spreadsheet would run as a formula are prefixed (CSV injection).
      const safe = /^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? `'${s}` : s;
      return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = [r.columns.map((c) => esc(c.label)).join(',')];
    for (const row of r.rows) lines.push(r.columns.map((c) => esc(row[c.key] ?? null)).join(','));
    lines.push(r.columns.map((c, i) => esc(i === 0 && c.type === 'text' ? 'Total' : (r.totals[c.key] ?? null))).join(','));
    return { name: `${fileName(r)}.csv`, data: Buffer.from(`\uFEFF${lines.join('\r\n')}\r\n`, 'utf8') };
  }

  async xlsx(user: AuthUser, kind: string, query: unknown) {
    const r = await this.run(user, kind, query);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'SampCode';
    const ws = wb.addWorksheet(r.title.slice(0, 31));
    ws.addRow([r.title]).font = { bold: true, size: 14 };
    ws.addRow([`Dates: ${r.from ?? 'first survey'} to ${r.to ?? 'today'} (${r.tz})`]);
    ws.addRow([`Generated: ${r.generatedAt}`]);
    ws.addRow([]);
    const head = ws.addRow(r.columns.map((c) => c.label));
    head.font = { bold: true };
    head.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEFF' } };
    });
    const fmt: Record<ColumnType, string | undefined> = {
      text: undefined,
      int: '#,##0',
      money: '#,##0.00##',
      percent: '0.0"%"',
      minutes: '0.0',
    };
    for (const row of r.rows) ws.addRow(r.columns.map((c) => row[c.key] ?? null));
    const total = ws.addRow(r.columns.map((c, i) => (i === 0 && c.type === 'text' ? 'Total' : (r.totals[c.key] ?? null))));
    total.font = { bold: true };
    r.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = Math.min(40, Math.max(12, c.label.length + 2, ...r.rows.slice(0, 500).map((row) => String(row[c.key] ?? '').length + 2)));
      if (fmt[c.type]) col.numFmt = fmt[c.type]!;
    });
    ws.views = [{ state: 'frozen', ySplit: 5 }];
    if (r.notes.length) {
      ws.addRow([]);
      for (const n of r.notes) ws.addRow([n]).font = { italic: true };
    }
    const about = wb.addWorksheet('Columns');
    about.addRow(['Column', 'Meaning']).font = { bold: true };
    for (const c of r.columns) about.addRow([c.label, c.hint]);
    about.getColumn(1).width = 26;
    about.getColumn(2).width = 100;
    return { name: `${fileName(r)}.xlsx`, data: Buffer.from(await wb.xlsx.writeBuffer()) };
  }
}

function isScopedUser(user: AuthUser) {
  return user.role !== 'ADMIN' && user.projectScope === 'ASSIGNED';
}

function nextDay(d: string) {
  const t = new Date(`${d}T00:00:00.000Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

function pick(row: ReportRow, columns: ColumnDef[]): ReportRow {
  return Object.fromEntries(columns.map((c) => [c.key, row[c.key] ?? null]));
}

function fileName(r: ReportResult) {
  const range = r.from || r.to ? `-${r.from ?? 'start'}-to-${r.to ?? 'today'}` : '';
  return `sampcode-${r.kind}-report${range}`;
}
