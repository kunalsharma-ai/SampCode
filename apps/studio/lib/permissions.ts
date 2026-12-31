import type { Me } from './api';

/**
 * Per-option permissions (ADR 0072): the options of the grid on Users & permissions, with Access (view), Edit and
 * Delete. Same keys as apps/api/src/auth/permissions.ts, which enforces them; the studio hides or disables what a
 * member may not do.
 */
export const ACTIONS = ['view', 'edit', 'delete'] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = { view: 'Access', edit: 'Edit', delete: 'Delete' };

export interface OptionDef {
  key: string;
  label: string;
  description: string;
  actions: readonly Action[];
}

export const OPTIONS = [
  { key: 'dashboard', label: 'Dashboard', description: 'The home dashboard and search.', actions: ['view'] },
  {
    key: 'surveys',
    label: 'Surveys',
    description: 'Open, add and build surveys: questions, design, languages, QA lab and quotas. Delete = delete or archive.',
    actions: ['view', 'edit', 'delete'],
  },
  { key: 'launch', label: 'Publish & status', description: 'Publish surveys and change Draft, Live, Hold or Closed.', actions: ['edit'] },
  {
    key: 'vendors',
    label: 'Vendors & distribution',
    description: 'Survey vendors, redirects, links, contacts, email waves and SampAudience.',
    actions: ['view', 'edit', 'delete'],
  },
  {
    key: 'phone',
    label: 'Interviewers & phone',
    description: 'CAPI assignments, phone interviews, call lists and do-not-call.',
    actions: ['view', 'edit', 'delete'],
  },
  {
    key: 'fieldwork',
    label: 'Quality & fieldwork',
    description: 'Fieldwork, supervisor, back-checks, appeals, review queue, fraud blocks and captures.',
    actions: ['view', 'edit', 'delete'],
  },
  {
    key: 'analysis',
    label: 'Analysis & reports',
    description: 'Responses, frequencies, crosstabs, dashboards and saved reports.',
    actions: ['view', 'edit', 'delete'],
  },
  { key: 'exports', label: 'Data downloads', description: 'Download data, SPSS and Excel exports.', actions: ['view'] },
  { key: 'reportal', label: 'Reportal links', description: 'See and share survey reportal links.', actions: ['view', 'edit'] },
  { key: 'invoices', label: 'Invoices', description: 'Survey invoices and vendor payouts (Invoice tab).', actions: ['view', 'edit'] },
  { key: 'companies', label: 'Companies', description: 'Clients and vendors on the Companies page.', actions: ['view', 'edit', 'delete'] },
  { key: 'library', label: 'Question bank', description: 'Saved questions and survey templates.', actions: ['view', 'edit', 'delete'] },
  { key: 'automation', label: 'Automation', description: 'Automation rules and their runs.', actions: ['view', 'edit', 'delete'] },
  { key: 'reports', label: 'Reports', description: 'Combined reports across all surveys (Reports menu).', actions: ['view'] },
  { key: 'api_keys', label: 'API keys', description: 'Personal API keys for integrations.', actions: ['view', 'edit', 'delete'] },
] as const satisfies readonly OptionDef[];

export type OptionKey = (typeof OPTIONS)[number]['key'];
/** The options typed loosely, for loops over their actions. */
export const OPTION_DEFS = OPTIONS as readonly (OptionDef & { key: OptionKey })[];
/** Granted actions per option. */
export type Grid = Record<OptionKey, Action[]>;
/** Effective access per option and action, as GET /auth/me answers it. */
export type Access = Record<OptionKey, Record<Action, boolean>>;

export const fullGrid = (): Grid => Object.fromEntries(OPTION_DEFS.map((o) => [o.key, [...o.actions]])) as Grid;
/** No access to anything. */
export const emptyGrid = (): Grid => Object.fromEntries(OPTION_DEFS.map((o) => [o.key, []])) as unknown as Grid;
/**
 * ADR 0085: the pages a sales person usually needs, offered as one click on Users & permissions: dashboard, surveys
 * and analysis to look at, clients on Companies to keep up to date, invoices and the Reports section. The admin can
 * change any cell after.
 */
export const salesGrid = (): Grid => ({
  ...emptyGrid(),
  dashboard: ['view'],
  surveys: ['view'],
  analysis: ['view'],
  companies: ['view', 'edit'],
  invoices: ['view'],
  reports: ['view'],
});
export const isFullGrid = (g: Grid) => OPTION_DEFS.every((o) => o.actions.every((a) => g[o.key]?.includes(a)));

/** A grid from the API (null = full access), filled in for options it leaves out. */
export function gridFrom(stored: Partial<Grid> | null | undefined): Grid {
  const g = fullGrid();
  if (!stored) return g;
  for (const o of OPTION_DEFS) if (Array.isArray(stored[o.key])) g[o.key] = o.actions.filter((a) => stored[o.key]!.includes(a));
  return g;
}

/**
 * One cell ticked or unticked: Edit and Delete need Access, so ticking them ticks Access and unticking Access
 * unticks them.
 */
export function toggleCell(g: Grid, key: OptionKey, action: Action, on: boolean): Grid {
  const def = OPTION_DEFS.find((o) => o.key === key)!;
  const now = new Set(g[key]);
  if (on) {
    now.add(action);
    if (action !== 'view' && def.actions.includes('view')) now.add('view');
  } else {
    now.delete(action);
    if (action === 'view') {
      now.delete('edit');
      now.delete('delete');
    }
  }
  return { ...g, [key]: def.actions.filter((a) => now.has(a)) };
}

/** How many of the grid's cells are granted, e.g. "21 of 33". */
export function gridCount(g: Grid) {
  const total = OPTION_DEFS.reduce((n, o) => n + o.actions.length, 0);
  const on = OPTION_DEFS.reduce((n, o) => n + o.actions.filter((a) => g[o.key]?.includes(a)).length, 0);
  return { on, total };
}

/** Whether the signed-in member may do this on an option. Older servers without `access` fall back to the role. */
export function canDo(me: Me | null | undefined, option: OptionKey, action: Action = 'view'): boolean {
  if (!me) return false;
  if (me.role === 'ADMIN') return true;
  if (me.role === 'INTERVIEWER') return false;
  if (me.role === 'VIEWER' && action !== 'view') return false;
  const a = me.access?.[option];
  return a ? a[action] : true;
}

/** Issue #145 checkbox keys, still used by some screens; each is one cell of the grid now. */
export type Permission = 'survey.create' | 'survey.edit' | 'survey.publish' | 'survey.delete' | 'data.export' | 'reportal.manage';
const LEGACY: Record<Permission, [OptionKey, Action]> = {
  'survey.create': ['surveys', 'edit'],
  'survey.edit': ['surveys', 'edit'],
  'survey.publish': ['launch', 'edit'],
  'survey.delete': ['surveys', 'delete'],
  'data.export': ['exports', 'view'],
  'reportal.manage': ['reportal', 'edit'],
};

/** Whether the signed-in member may do this. Viewers never change anything; admins may do everything. */
export function can(me: Me | null | undefined, p: Permission): boolean {
  if (!me) return false;
  if (me.role === 'ADMIN') return true;
  if (me.role !== 'PROGRAMMER') return false;
  if (me.access) return canDo(me, ...LEGACY[p]);
  return me.permissions ? me.permissions.includes(p) : true;
}
