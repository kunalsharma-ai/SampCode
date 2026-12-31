/**
 * Reports section (ADR 0073): one combined view of every survey the member can see, across projects, clients and
 * vendors. Five reports share the same scoping and money rules.
 *
 *   overall     one row per survey and sample source (vendor, or the survey's own link)
 *   conversion  one row per respondent whose interview ended, with its conversion and approval status
 *   client      one row per client company
 *   vendor      one row per vendor company
 *   clicks      one row per click: every respondent who entered, plus entries turned away at the door
 *
 * Each report has its own filters and default columns (Kunal's reference screens, KIND_FILTERS / KIND_COLUMNS).
 * Counts come from Response (real interviews only, test links left out) started inside the date range, plus entry
 * rejections that never became an interview (RedirectEvent without a response), which count as gross clicks only.
 * Money comes only from survey invoices (ADR 0070, SurveyInvoice): a survey without a saved invoice has no revenue
 * or payout, shown as empty, never as 0. Project manager and sales person come from the client company (ADR 0089):
 * its Project manager field and the sales person picked there from the members marked as sales person.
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
/** Reports with one row per respondent (click) rather than totals per group. */
export const ROW_KINDS: readonly ReportKind[] = ['conversion', 'clicks'];
const isRowKind = (k: ReportKind) => ROW_KINDS.includes(k);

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
  { key: 'clientName', label: 'Client Name', type: 'text', hint: "The project's client (Companies page)." },
  { key: 'contactPerson', label: "Client's Contact Person", type: 'text', hint: 'Contact name saved on the client company.' },
  { key: 'projectManager', label: 'Project Manager', type: 'text', hint: 'Project manager saved on the client company.' },
  {
    key: 'salesPerson',
    label: 'Sales Person',
    type: 'text',
    hint: 'Sales person picked on the client company (members marked as sales person on Users & permissions).',
  },
  { key: 'vendorName', label: 'Vendor Name', type: 'text', hint: 'Sample vendor, or "Survey link" for respondents who came without one.' },
  { key: 'vendorCode', label: 'Vendor ID', type: 'text', hint: 'The vendor ID used on links (vid=).' },
  { key: 'projectId', label: 'Project ID', type: 'text', hint: "SampCode's ID of the project." },
  { key: 'projectName', label: 'Project Name', type: 'text', hint: 'Project the survey belongs to.' },
  { key: 'surveyName', label: 'Survey Name', type: 'text', hint: 'Survey name.' },
  { key: 'surveyStatus', label: 'Survey Status', type: 'text', hint: 'Draft, Live, Hold or Closed now.' },
  { key: 'category', label: 'Project Category', type: 'text', hint: 'Project category: B2B, B2C or Healthcare.' },
  { key: 'surveys', label: 'Surveys', type: 'int', hint: 'Surveys with activity in the date range.' },
  // ---- One row per respondent (Conversion and Clicks reports)
  { key: 'uid', label: 'UID', type: 'text', hint: 'Respondent ID the vendor sent (uid=, or the vendor’s own variable).' },
  { key: 'vid', label: 'VID', type: 'text', hint: 'Vendor ID on the respondent’s link (vid=); empty for the survey’s own link.' },
  {
    key: 'responseStatus',
    label: 'Response Status',
    type: 'text',
    hint: 'How the interview ended: complete, terminate, quota full, rejects, in progress.',
  },
  {
    key: 'conversionStatus',
    label: 'Conversion Status',
    type: 'text',
    hint: 'Converted = a counted complete (not rejected in review); everything else is not converted.',
  },
  {
    key: 'approvalStatus',
    label: 'Approval Status',
    type: 'text',
    hint: 'Quality review of the interview: Approved, Rejected, Pending review or Not reviewed.',
  },
  { key: 'loi', label: 'LOI (min)', type: 'minutes', hint: 'Length of interview, start to finish, in minutes.' },
  {
    key: 'ipAddress',
    label: 'IP Address',
    type: 'text',
    hint: 'SampCode never stores respondents’ IP addresses (only a keyed fingerprint for duplicate checks), so this stays empty.',
  },
  { key: 'country', label: 'Country', type: 'text', hint: 'Respondent country.' },
  { key: 'mode', label: 'Mode', type: 'text', hint: 'Online, phone or face to face.' },
  { key: 'device', label: 'Device', type: 'text', hint: 'Desktop, tablet or mobile.' },
  { key: 'startedAt', label: 'Started', type: 'text', hint: 'When the respondent entered (your time zone).' },
  { key: 'finishedAt', label: 'Finished', type: 'text', hint: 'When the interview ended (your time zone).' },
  { key: 'qualityScore', label: 'Quality Score', type: 'int', hint: 'Quality score 0-100, when scoring is on.' },
  // ---- Totals per group
  { key: 'clicks', label: 'Clicks', type: 'int', hint: 'Unique respondents who entered the survey (one per respondent ID).' },
  {
    key: 'grossClicks',
    label: 'Gross Clicks',
    type: 'int',
    hint: 'Clicks plus entries turned away before the survey started (duplicates, closed vendor, security).',
  },
  { key: 'complete', label: 'Complete', type: 'int', hint: 'Counted completes (completes rejected in quality review left out).' },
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
/** Kunal's reference screens name some columns differently per report. */
const LABELS: Partial<Record<ReportKind, Record<string, string>>> = {
  overall: { category: 'Sample Option' },
  client: { clientName: 'Client' },
  conversion: { projectName: 'Project' },
  clicks: { projectName: 'Project' },
};
export const columnFor = (kind: ReportKind, key: string): ColumnDef => {
  const c = COLUMN.get(key)!;
  const label = LABELS[kind]?.[key];
  return label ? { ...c, label } : c;
};

const FUNNEL = ['clicks', 'grossClicks', 'complete', 'terminate', 'quotaFull', 'rejected', 'dropOff'];
const MONEY = ['revenue', 'payout', 'profit', 'costPerClick', 'revenuePerClick', 'profitPerClick', 'currency'];
const RATIOS = ['conversionRatio', 'incidence', 'rejectionRatio', 'dropOffRatio', 'avgLoi'];
const PER_RESPONDENT = [
  'projectName',
  'uid',
  'vid',
  'responseStatus',
  'vendorName',
  'vendorCode',
  'revenue',
  'payout',
  'loi',
  'approvalStatus',
  'ipAddress',
];
const PER_RESPONDENT_EXTRA = [
  'surveyName',
  'clientName',
  'projectManager',
  'salesPerson',
  'conversionStatus',
  'country',
  'mode',
  'device',
  'startedAt',
  'finishedAt',
  'qualityScore',
  'currency',
];

/** Columns each report offers, in order, and the ones ticked when the report opens (Kunal's reference screens). */
export const KIND_COLUMNS: Record<ReportKind, { all: string[]; defaults: string[] }> = {
  overall: {
    all: [
      'clientName',
      'contactPerson',
      'projectManager',
      'salesPerson',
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
  conversion: { all: [...PER_RESPONDENT, ...PER_RESPONDENT_EXTRA], defaults: PER_RESPONDENT },
  client: {
    all: ['clientName', 'contactPerson', 'projectManager', 'salesPerson', 'surveys', ...FUNNEL, ...MONEY, ...RATIOS],
    defaults: [
      'clientName',
      'revenue',
      'payout',
      'profit',
      'revenuePerClick',
      'costPerClick',
      'profitPerClick',
      'clicks',
      'conversionRatio',
    ],
  },
  vendor: {
    all: ['vendorCode', 'vendorName', 'surveys', ...FUNNEL, ...MONEY, ...RATIOS],
    defaults: [
      'vendorCode',
      'vendorName',
      'revenue',
      'payout',
      'profit',
      'clicks',
      'conversionRatio',
      'revenuePerClick',
      'costPerClick',
      'profitPerClick',
    ],
  },
  clicks: { all: [...PER_RESPONDENT, ...PER_RESPONDENT_EXTRA], defaults: PER_RESPONDENT },
};

export type FilterKey =
  | 'clients'
  | 'contacts'
  | 'vendors'
  | 'categories'
  | 'projects'
  | 'surveys'
  | 'modes'
  | 'countries'
  | 'statuses'
  | 'responseStatuses'
  | 'conversionStatuses'
  | 'projectManagers'
  | 'salesPeople';
/** Filters of each report, in screen order (Kunal's reference screens). */
export const KIND_FILTERS: Record<ReportKind, FilterKey[]> = {
  overall: ['clients', 'contacts', 'vendors', 'categories', 'projectManagers', 'salesPeople', 'projects'],
  conversion: ['projects', 'vendors', 'responseStatuses', 'conversionStatuses', 'countries'],
  client: ['clients', 'contacts', 'projectManagers', 'salesPeople', 'projects', 'categories'],
  vendor: ['vendors', 'projects'],
  clicks: ['vendors', 'responseStatuses', 'projects', 'countries'],
};

/**
 * Columns follow the filters (Kunal 2026-12-31): picking a client, vendor, project, sample option and so on swaps the
 * Columns row to what makes sense for that pick; with nothing picked the report's defaults stay. Each rule adds and
 * drops columns from the report's defaults. When two picked filters disagree, an added column wins over a dropped one.
 * `vendors:direct` applies when the only vendor picked is "Survey link (no vendor)": such rows have no vendor, so
 * vendor ID and payout columns would always be empty. No money or people the data model does not keep.
 */
export type ColumnRuleKey = FilterKey | 'vendors:direct';
export interface ColumnRule {
  add?: string[];
  drop?: string[];
}
const VENDOR_FUNNEL = ['complete', 'terminate', 'quotaFull', 'rejected', 'dropOff'];
const PROJECT_FUNNEL = ['surveyName', 'surveyStatus', 'complete', 'terminate', 'quotaFull', 'dropOff', 'incidence', 'avgLoi'];
export const FILTER_COLUMNS: Record<ReportKind, Partial<Record<ColumnRuleKey, ColumnRule>>> = {
  overall: {
    clients: { add: ['contactPerson', 'surveyName', 'surveyStatus', 'profit', 'incidence'], drop: ['costPerClick'] },
    contacts: { add: ['contactPerson', 'surveyName'] },
    vendors: { add: ['vendorCode', 'surveyName', ...VENDOR_FUNNEL, 'incidence'], drop: ['revenue', 'revenuePerClick', 'profitPerClick'] },
    'vendors:direct': {
      add: ['surveyName', ...VENDOR_FUNNEL, 'incidence'],
      drop: ['vendorCode', 'payout', 'costPerClick', 'profitPerClick'],
    },
    categories: { add: ['category', 'surveyName', 'incidence'] },
    // ADR 0089: picking a project manager or sales person shows that column.
    projectManagers: { add: ['projectManager', 'surveyName'] },
    salesPeople: { add: ['salesPerson', 'surveyName'] },
    projects: { add: PROJECT_FUNNEL },
  },
  client: {
    clients: { add: ['contactPerson', 'surveys', 'complete', 'rejectionRatio'] },
    contacts: { add: ['contactPerson', 'surveys'] },
    projectManagers: { add: ['projectManager', 'surveys'] },
    salesPeople: { add: ['salesPerson', 'surveys'] },
    projects: { add: ['surveys', 'complete', 'terminate', 'quotaFull', 'incidence', 'avgLoi'] },
    categories: { add: ['surveys', 'complete', 'incidence'] },
  },
  vendor: {
    vendors: { add: ['surveys', ...VENDOR_FUNNEL, 'rejectionRatio', 'incidence'], drop: ['revenue', 'revenuePerClick'] },
    'vendors:direct': {
      add: ['surveys', ...VENDOR_FUNNEL, 'rejectionRatio', 'incidence'],
      drop: ['vendorCode', 'payout', 'profit', 'costPerClick', 'profitPerClick'],
    },
    projects: { add: ['surveys', 'complete', 'terminate', 'quotaFull', 'incidence', 'avgLoi'] },
  },
  conversion: {
    projects: { add: ['surveyName', 'finishedAt'] },
    vendors: { drop: ['revenue'] },
    'vendors:direct': { drop: ['vid', 'vendorCode', 'payout'] },
    responseStatuses: { add: ['conversionStatus', 'finishedAt', 'qualityScore'] },
    conversionStatuses: { add: ['conversionStatus', 'finishedAt'] },
    countries: { add: ['country'] },
  },
  clicks: {
    projects: { add: ['surveyName', 'startedAt'] },
    vendors: { drop: ['revenue'] },
    'vendors:direct': { drop: ['vid', 'vendorCode', 'payout'] },
    responseStatuses: { add: ['startedAt', 'finishedAt', 'qualityScore'] },
    countries: { add: ['country'] },
  },
};

/** Value of the vendor filter's "Survey link (no vendor)" choice. */
export const DIRECT_VENDOR = '__direct__';

/**
 * The Columns row for the picked filters: `base` (the defaults, or the member's own pick) with the rules of every
 * picked filter applied. Text columns that get added go after the last text column; numbers go at the end, in the
 * report's own column order. The studio has a copy of this (BusinessReport.tsx syncColumns); keep the two alike.
 */
export function syncColumns(kind: ReportKind, base: string[], picked: Partial<Record<FilterKey, string[]>>): string[] {
  const rules = FILTER_COLUMNS[kind];
  const add = new Set<string>();
  const drop = new Set<string>();
  for (const f of KIND_FILTERS[kind]) {
    const v = picked[f] ?? [];
    if (!v.length) continue;
    const key: ColumnRuleKey = f === 'vendors' && v.every((x) => x === DIRECT_VENDOR) ? 'vendors:direct' : f;
    const rule = rules[key];
    for (const c of rule?.add ?? []) add.add(c);
    for (const c of rule?.drop ?? []) drop.add(c);
  }
  if (!add.size && !drop.size) return base;
  const offered = KIND_COLUMNS[kind].all;
  const isText = (c: string) => COLUMN.get(c)?.type === 'text';
  const out = base.filter((c) => add.has(c) || !drop.has(c));
  for (const c of offered.filter((x) => add.has(x) && !out.includes(x))) {
    if (isText(c)) {
      let at = -1;
      out.forEach((x, i) => isText(x) && (at = i));
      out.splice(at + 1, 0, c);
    } else out.push(c);
  }
  return out.length ? out : base;
}

export const KIND_TITLE: Record<ReportKind, string> = {
  overall: 'Overall report',
  conversion: 'Conversion report',
  client: 'Client report',
  vendor: 'Vendor report',
  clicks: 'Clicks report',
};

/** Most rows a report shows on screen; downloads carry up to EXPORT_ROWS. */
export const SCREEN_ROWS = 2000;
export const EXPORT_ROWS = 100_000;

const MODES: InterviewMode[] = ['CAWI', 'CATI', 'CAPI'];
const RESPONSE_STATUS_LABEL: Record<string, string> = {
  COMPLETE: 'Complete',
  TERMINATE: 'Terminate',
  QUOTA_FULL: 'Quota full',
  QUALITY_FAIL: 'Quality fail',
  SECURITY_REJECT: 'Security reject',
  DUPLICATE: 'Duplicate',
  IN_PROGRESS: 'In progress',
  PARTIAL: 'Partial',
  TECHNICAL_ERROR: 'Technical error',
  ENTRY_REJECTED: 'Turned away at entry',
};
const APPROVAL_LABEL: Record<string, string> = {
  NONE: 'Not reviewed',
  PENDING: 'Pending review',
  ACCEPTED: 'Approved',
  REJECTED: 'Rejected',
};
const MODE_LABEL: Record<string, string> = { CAWI: 'Online', CATI: 'Phone', CAPI: 'Face to face' };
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
  /** ADR 0089: project manager names saved on client companies. */
  projectManagers: list,
  /** ADR 0089: ids of sales people (members) picked on client companies. */
  salesPeople: list,
  vendors: list,
  categories: list,
  modes: list,
  countries: list,
  projects: list,
  surveys: list,
  statuses: list,
  /** Conversion and Clicks reports: response statuses (COMPLETE, TERMINATE…, ENTRY_REJECTED). */
  responseStatuses: list,
  /** Conversion report: CONVERTED and/or NOT_CONVERTED. */
  conversionStatuses: list,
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
  /** Key numbers shown as tiles above the table. */
  summary: Array<{ label: string; value: Cell; type: ColumnType }>;
  /** Rows the report has; `rows` holds at most SCREEN_ROWS of them on screen. */
  rowCount: number;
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
const DIRECT = DIRECT_VENDOR;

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
  projectManager: string;
  salesPersonId: string | null;
  salesPerson: string;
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

  /** ADR 0089: ids of the sales people picked on client companies (they stay listed after being unmarked). */
  private async pickedSalesPeople(tenantId: string) {
    const rows = await this.prisma.company.findMany({
      where: { tenantId, deletedAt: null, salesPersonId: { not: null } },
      select: { salesPersonId: true },
    });
    return [...new Set(rows.map((r) => r.salesPersonId).filter((id): id is string => !!id))];
  }

  /** Choices for the filters: only what the member can see. */
  async options(user: AuthUser) {
    const [surveys, vendors, companies, countryRows, salesMembers] = await Promise.all([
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
        select: { id: true, name: true, kind: true, contactName: true, projectManager: true, salesPersonId: true },
      }),
      this.prisma.response.groupBy({
        by: ['country'],
        where: { tenantId: user.tenantId, isTest: false, country: { not: null } },
        _count: { _all: true },
      }),
      // ADR 0089: members marked as sales person, and any picked on a client before being unmarked.
      this.prisma.user.findMany({
        where: { tenantId: user.tenantId, OR: [{ salesPerson: true }, { id: { in: await this.pickedSalesPeople(user.tenantId) } }] },
        select: { id: true, name: true, salesPerson: true },
      }),
    ]);
    const company = new Map(companies.map((c) => [c.id, c]));
    const clients = new Map<
      string,
      { value: string; label: string; contact: string | null; manager: string | null; sales: string | null }
    >();
    const projects = new Map<string, { value: string; label: string }>();
    const categories = new Set<string>();
    for (const s of surveys) {
      const key = clientKeyOf(s.project);
      if (key !== 'none' && !clients.has(key)) {
        const c = s.project.clientId ? company.get(s.project.clientId) : undefined;
        clients.set(key, {
          value: key,
          label: c?.name ?? s.project.client ?? 'Client',
          contact: c?.contactName?.trim() || null,
          manager: c?.projectManager?.trim() || null,
          sales: c?.salesPersonId ?? null,
        });
      }
      projects.set(s.projectId, { value: s.projectId, label: s.project.name });
      if (s.project.category) categories.add(s.project.category);
    }
    // Client companies with no project yet are offered too, so the list matches the Companies page.
    for (const c of companies)
      if ((c.kind === 'CLIENT' || c.kind === 'BOTH') && !clients.has(c.id) && !isScopedUser(user))
        clients.set(c.id, {
          value: c.id,
          label: c.name,
          contact: c.contactName?.trim() || null,
          manager: c.projectManager?.trim() || null,
          sales: c.salesPersonId ?? null,
        });
    const vendorOpts = new Map<string, { value: string; label: string }>();
    for (const v of vendors) {
      const key = vendorKeyOf(v);
      if (!vendorOpts.has(key))
        vendorOpts.set(key, { value: key, label: v.companyId ? (company.get(v.companyId)?.name ?? v.name) : v.name });
    }
    const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label);
    const contacts = [...new Set([...clients.values()].map((c) => c.contact).filter((c): c is string => !!c))].sort();
    // Same name typed with other capitals counts once (the filter matches without case).
    const managers = new Map<string, string>();
    for (const c of clients.values())
      if (c.manager && !managers.has(c.manager.toLowerCase())) managers.set(c.manager.toLowerCase(), c.manager);
    // Scoped members see only the sales people of clients they can see; others every member marked as sales person.
    const onClients = new Set([...clients.values()].map((c) => c.sales).filter(Boolean));
    const salesPeople = salesMembers
      .filter((m) => onClients.has(m.id) || (m.salesPerson && !isScopedUser(user)))
      .map((m) => ({ value: m.id, label: m.name }))
      .sort(byLabel);
    return {
      kinds: REPORT_KINDS.map((k) => ({
        value: k,
        label: KIND_TITLE[k],
        columns: KIND_COLUMNS[k].all.map((c) => columnFor(k, c)),
        defaults: KIND_COLUMNS[k].defaults,
        filters: KIND_FILTERS[k],
        filterColumns: FILTER_COLUMNS[k],
        perRespondent: isRowKind(k),
      })),
      columns: COLUMNS,
      filters: {
        clients: [...clients.values()].sort(byLabel),
        contacts: contacts.map((c) => ({ value: c, label: c })),
        projectManagers: [...managers.values()].sort((a, b) => a.localeCompare(b)).map((m) => ({ value: m, label: m })),
        salesPeople,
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
        responseStatuses: Object.entries(RESPONSE_STATUS_LABEL).map(([value, label]) => ({ value, label })),
        conversionStatuses: [
          { value: 'CONVERTED', label: 'Converted (counted complete)' },
          { value: 'NOT_CONVERTED', label: 'Not converted' },
        ],
      },
      /** Filters of other tools that SampCode has no data for (none since ADR 0089). */
      unavailable: [] as Array<{ key: string; label: string; reason: string }>,
    };
  }

  async run(user: AuthUser, kind: string, rawQuery: unknown, limit = SCREEN_ROWS): Promise<ReportResult> {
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
      select: { id: true, name: true, contactName: true, code: true, projectManager: true, salesPersonId: true },
    });
    const company = new Map(companies.map((c) => [c.id, c]));
    const salesIds = [...new Set(companies.map((c) => c.salesPersonId).filter((id): id is string => !!id))];
    const salesName = new Map(
      (salesIds.length
        ? await this.prisma.user.findMany({ where: { tenantId: user.tenantId, id: { in: salesIds } }, select: { id: true, name: true } })
        : []
      ).map((u) => [u.id, u.name]),
    );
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
    const managers = new Set(q.projectManagers.map((c) => c.toLowerCase()));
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
        projectManager: c?.projectManager?.trim() ?? '',
        salesPersonId: c?.salesPersonId ?? null,
        salesPerson: c?.salesPersonId ? (salesName.get(c.salesPersonId) ?? '') : '',
        category: s.project.category ?? '',
      };
      if (q.clients.length && !q.clients.includes(clientKey)) continue;
      if (contacts.size && !contacts.has(info.contactPerson.toLowerCase())) continue;
      if (managers.size && !managers.has(info.projectManager.toLowerCase())) continue;
      if (q.salesPeople.length && !(info.salesPersonId && q.salesPeople.includes(info.salesPersonId))) continue;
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

    if (isRowKind(k))
      return this.respondentRows(user, k, q, { tz, from, toExclusive, surveys, vendors, vendorIdFilter, directWanted, countries, limit });

    type Agg = { _id: { s: string; v: string | null; st: string; rr: boolean }; n: number; loi: number; loiN: number };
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
                _id: { s: '$surveyId', v: '$vendorId', st: '$status', rr: '$rr' },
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
    type EntryAgg = { _id: { s: string; v: string | null }; n: number };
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
                $group: { _id: { s: '$surveyId', v: '$vendorId' }, n: { $sum: 1 } },
              },
            ],
          })) as unknown as EntryAgg[])
        : [];

    // Per survey + vendor.
    const cells = new Map<string, { s: string; v: string | null; c: Counts }>();
    const cell = (s: string, v: string | null) => {
      const key = `${s}|${v ?? ''}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { s, v, c: zero() }));
      return c.c;
    };
    for (const r of responseAgg) {
      const c = cell(r._id.s, r._id.v ?? null);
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
    for (const r of entryAgg) cell(r._id.s, r._id.v ?? null).rejectedAtEntry += Number(r.n);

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
          projectManager: s.projectManager || null,
          salesPerson: s.salesPerson || null,
          vendorName,
          vendorCode: v?.code ?? null,
          projectId: s.projectId,
          projectName: s.projectName,
          surveyName: s.name,
          surveyStatus: STATUS_LABEL[s.status] ?? s.status,
          category: CATEGORY_LABEL[s.category] ?? (s.category || null),
        };
      } else if (k === 'client') {
        key = s.clientKey;
        sort = (s.clientName || '~').toLowerCase();
        fixed = {
          clientName: s.clientName || 'No client',
          contactPerson: s.contactPerson || null,
          projectManager: s.projectManager || null,
          salesPerson: s.salesPerson || null,
        };
      } else {
        key = x.v ? (v?.key ?? x.v) : DIRECT;
        sort = vendorName.toLowerCase();
        fixed = { vendorName, vendorCode: x.v ? ((v && company.get(v.key)?.code) ?? v?.code ?? null) : null };
      }
      let g = groups.get(key);
      if (!g)
        groups.set(
          key,
          (g = { key, sort, fixed, c: zero(), surveys: new Set(), revenue: null, payout: null, currencies: new Set(), unpriced: false }),
        );
      addCounts(g.c, x.c);
      g.surveys.add(x.s);
      const m = moneyOf(x.s, x.v, x.c.complete);
      if (m.currency) g.currencies.add(m.currency);
      if (m.revenue === null) g.unpriced = true;
      else g.revenue = (g.revenue ?? 0) + m.revenue;
      if (m.payout !== null) g.payout = (g.payout ?? 0) + m.payout;
      else if (x.c.complete > 0) g.unpriced = true;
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

    // ---- Columns and notes ----------------------------------------------------------------------------------
    const offered = KIND_COLUMNS[k].all;
    const picked = q.columns.filter((c) => offered.includes(c));
    const columns = (picked.length ? picked : KIND_COLUMNS[k].defaults).map((key) => columnFor(k, key));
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
      rows: rows.slice(0, limit).map((r) => pick(r, columns)),
      totals: pick(totals, columns),
      summary: [
        { label: 'Clicks', value: totals.clicks ?? null, type: 'int' },
        { label: 'Complete', value: totals.complete ?? null, type: 'int' },
        { label: 'Conversion Ratio', value: totals.conversionRatio ?? null, type: 'percent' },
        { label: 'Revenue', value: totals.revenue ?? null, type: 'money' },
        { label: 'Profit', value: totals.profit ?? null, type: 'money' },
      ],
      rowCount: rows.length,
      notes,
    };
  }

  /**
   * Conversion and Clicks reports: one row per respondent. Clicks = every real entry in the range (interviews, and
   * entries turned away before an interview existed); Conversion = interviews that ended (not still in progress),
   * with their conversion status (Converted = a counted complete).
   */
  private async respondentRows(
    user: AuthUser,
    k: ReportKind,
    q: ReportQuery,
    ctx: {
      tz: string;
      from: Date | null;
      toExclusive: Date | null;
      surveys: Map<string, SurveyInfo>;
      vendors: Map<string, VendorInfo>;
      vendorIdFilter: string[] | null;
      directWanted: boolean;
      countries: string[];
      limit: number;
    },
  ): Promise<ReportResult> {
    const surveyIds = [...ctx.surveys.keys()];
    const statuses = q.responseStatuses.filter((st) => st in RESPONSE_STATUS_LABEL);
    const interviewStatuses = statuses.filter((st) => st !== 'ENTRY_REJECTED');
    const conv = new Set(q.conversionStatuses);
    const range =
      ctx.from || ctx.toExclusive
        ? { ...(ctx.from ? { gte: ctx.from } : {}), ...(ctx.toExclusive ? { lt: ctx.toExclusive } : {}) }
        : undefined;
    const vendorWhere = ctx.vendorIdFilter
      ? { OR: [{ vendorId: { in: ctx.vendorIdFilter } }, ...(ctx.directWanted ? [{ vendorId: null }] : [])] }
      : {};
    const countryWhere = ctx.countries.length ? { country: { in: [...ctx.countries, ...ctx.countries.map((c) => c.toLowerCase())] } } : {};
    // Converted / not converted (Conversion report only; both or none = all).
    const convWhere =
      k === 'conversion' && conv.size === 1
        ? conv.has('CONVERTED')
          ? { status: 'COMPLETE' as const, reviewState: { not: 'REJECTED' as const } }
          : { NOT: { status: 'COMPLETE' as const, reviewState: { not: 'REJECTED' as const } } }
        : {};
    const skipInterviews = statuses.length > 0 && interviewStatuses.length === 0;
    const where = {
      tenantId: user.tenantId,
      surveyId: { in: surveyIds },
      isTest: false,
      ...(range ? { startedAt: range } : {}),
      ...vendorWhere,
      ...countryWhere,
      ...(interviewStatuses.length
        ? { status: { in: interviewStatuses as never } }
        : k === 'conversion'
          ? { status: { notIn: ['IN_PROGRESS'] as never } }
          : {}),
      ...convWhere,
    };
    const [interviews, interviewCount] =
      surveyIds.length && !skipInterviews
        ? await Promise.all([
            this.prisma.response.findMany({
              where,
              select: {
                surveyId: true,
                vendorId: true,
                uid: true,
                status: true,
                reviewState: true,
                country: true,
                mode: true,
                device: true,
                startedAt: true,
                completedAt: true,
                qualityScore: true,
              },
              orderBy: { startedAt: 'desc' },
              take: ctx.limit,
            }),
            this.prisma.response.count({ where }),
          ])
        : [[], 0];
    // Clicks report: entries turned away before an interview existed (no country, so a country filter leaves them out).
    const wantEntries =
      k === 'clicks' && surveyIds.length && !ctx.countries.length && (!statuses.length || statuses.includes('ENTRY_REJECTED'));
    const entryWhere = {
      tenantId: user.tenantId,
      surveyId: { in: surveyIds },
      isTest: false,
      responseId: null,
      ...(range ? { createdAt: range } : {}),
      ...vendorWhere,
    };
    const [entries, entryCount] = wantEntries
      ? await Promise.all([
          this.prisma.redirectEvent.findMany({
            where: entryWhere,
            select: { surveyId: true, vendorId: true, uid: true, reason: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: ctx.limit,
          }),
          this.prisma.redirectEvent.count({ where: entryWhere }),
        ])
      : [[], 0];

    const invoices = await this.invoices(user.tenantId, surveyIds);
    const when = (d: Date | null) =>
      d
        ? new Intl.DateTimeFormat('en-GB', { timeZone: ctx.tz, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' }).format(d)
        : null;
    type Raw = { at: number; row: ReportRow; counted: boolean; loi: number | null };
    const raw: Raw[] = [];
    const currencies = new Set<string>();
    let unpriced = false;
    const base = (surveyId: string, vendorId: string | null, uid: string) => {
      const s = ctx.surveys.get(surveyId)!;
      const v = vendorId ? ctx.vendors.get(vendorId) : undefined;
      return {
        projectName: s.projectName,
        surveyName: s.name,
        clientName: s.clientName || null,
        projectManager: s.projectManager || null,
        salesPerson: s.salesPerson || null,
        uid,
        vid: v?.code ?? null,
        vendorName: vendorId ? (v?.name ?? 'Removed vendor') : 'Survey link',
        vendorCode: v?.code ?? null,
        ipAddress: null,
      };
    };
    for (const r of interviews) {
      if (!ctx.surveys.has(r.surveyId)) continue;
      const counted = r.status === 'COMPLETE' && r.reviewState !== 'REJECTED';
      const inv = invoices.get(r.surveyId);
      let revenue: number | null = null;
      let payout: number | null = null;
      if (inv) {
        currencies.add(inv.currency);
        revenue = counted ? inv.revenuePerComplete : 0;
        const cpi = inv.cpi.get(r.vendorId ?? '');
        payout = counted ? (cpi ?? null) : 0;
        if (counted && cpi === undefined) unpriced = true;
      } else if (counted) unpriced = true;
      const ms = r.completedAt && r.startedAt ? r.completedAt.getTime() - r.startedAt.getTime() : null;
      const loi = ms !== null && ms >= 0 && ms <= 86_400_000 ? Math.round((ms / 60_000) * 10) / 10 : null;
      raw.push({
        at: r.startedAt.getTime(),
        counted,
        loi,
        row: {
          ...base(r.surveyId, r.vendorId, r.uid),
          responseStatus: RESPONSE_STATUS_LABEL[r.status] ?? r.status,
          conversionStatus: counted ? 'Converted' : 'Not converted',
          approvalStatus: r.status === 'COMPLETE' ? (APPROVAL_LABEL[r.reviewState] ?? r.reviewState) : null,
          revenue: money(revenue),
          payout: money(payout),
          loi,
          country: r.country ? r.country.toUpperCase() : null,
          mode: MODE_LABEL[r.mode] ?? r.mode,
          device: r.device ?? null,
          startedAt: when(r.startedAt),
          finishedAt: when(r.completedAt),
          qualityScore: r.qualityScore,
          currency: inv?.currency ?? null,
        },
      });
    }
    for (const e of entries) {
      if (!ctx.surveys.has(e.surveyId)) continue;
      raw.push({
        at: e.createdAt.getTime(),
        counted: false,
        loi: null,
        row: {
          ...base(e.surveyId, e.vendorId, e.uid),
          responseStatus: e.reason
            ? `${RESPONSE_STATUS_LABEL.ENTRY_REJECTED} (${e.reason.replace(/_/g, ' ')})`
            : RESPONSE_STATUS_LABEL.ENTRY_REJECTED!,
          conversionStatus: 'Not converted',
          approvalStatus: null,
          revenue: invoices.has(e.surveyId) ? 0 : null,
          payout: invoices.has(e.surveyId) ? 0 : null,
          loi: null,
          startedAt: when(e.createdAt),
          finishedAt: when(e.createdAt),
          currency: invoices.get(e.surveyId)?.currency ?? null,
        },
      });
    }
    raw.sort((a, b) => b.at - a.at);
    const shown = raw.slice(0, ctx.limit);
    const rowCount = interviewCount + entryCount;

    const offered = KIND_COLUMNS[k].all;
    const picked = q.columns.filter((c) => offered.includes(c));
    const columns = (picked.length ? picked : KIND_COLUMNS[k].defaults).map((key) => columnFor(k, key));
    const mixed = currencies.size > 1;
    const sum = (key: string) => {
      const vals = shown.map((r) => r.row[key]).filter((v): v is number => typeof v === 'number');
      return mixed || !vals.length ? null : money(vals.reduce((a, b) => a + b, 0));
    };
    const lois = shown.map((r) => r.loi).filter((v): v is number => v !== null);
    const avgLoi = lois.length ? Math.round((lois.reduce((a, b) => a + b, 0) / lois.length) * 10) / 10 : null;
    const totalsAll: ReportRow = {
      revenue: sum('revenue'),
      payout: sum('payout'),
      loi: avgLoi,
      currency: mixed ? 'Mixed' : ([...currencies][0] ?? null),
    };
    const counted = shown.filter((r) => r.counted).length;

    const notes: string[] = [];
    if (rowCount > shown.length)
      notes.push(
        `Showing the newest ${shown.length.toLocaleString('en')} of ${rowCount.toLocaleString('en')} rows. Totals cover the rows shown; downloads carry up to ${EXPORT_ROWS.toLocaleString('en')} rows.`,
      );
    if (columns.some((c) => c.type === 'money')) {
      if (invoices.size === 0)
        notes.push(
          'Revenue and payout come from survey invoices. No survey in this report has an invoice yet, so the money columns are empty.',
        );
      else if (unpriced)
        notes.push(
          'Some completes have no revenue or payout because their survey has no invoice yet, or the invoice has no cost per complete for that vendor.',
        );
      if (mixed) notes.push('Invoices use more than one currency, so money is not added up.');
    }
    if (columns.some((c) => c.key === 'ipAddress'))
      notes.push(
        'IP Address stays empty: SampCode never stores respondents’ IP addresses, only a keyed fingerprint used for duplicate checks.',
      );
    if (columns.some((c) => c.key === 'loi')) notes.push('The LOI total is the average length of the rows shown.');

    return {
      kind: k,
      title: KIND_TITLE[k],
      from: q.from ?? null,
      to: q.to ?? null,
      tz: ctx.tz,
      generatedAt: new Date().toISOString(),
      columns,
      rows: shown.map((r) => pick(r.row, columns)),
      totals: pick(totalsAll, columns),
      summary: [
        { label: k === 'clicks' ? 'Clicks' : 'Responses', value: rowCount, type: 'int' },
        { label: 'Converted', value: counted, type: 'int' },
        { label: 'Conversion Ratio', value: pct(counted, shown.length), type: 'percent' },
        { label: 'Revenue', value: totalsAll.revenue ?? null, type: 'money' },
        { label: 'Payout', value: totalsAll.payout ?? null, type: 'money' },
      ],
      rowCount,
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
    const r = await this.run(user, kind, query, EXPORT_ROWS);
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
    const r = await this.run(user, kind, query, EXPORT_ROWS);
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
