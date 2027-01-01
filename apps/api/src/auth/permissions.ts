/**
 * Per-option permissions (ADR 0072, Kunal 2026-12-30), replacing the six checkboxes of issue #145.
 *
 * Users & permissions shows a grid: one row per option of the studio (Dashboard, Surveys, Companies, …) with
 * Access (view), Edit and Delete, a "Full access" click per row and one for the whole member. The grid only
 * ever takes away from what the member's role allows:
 *
 *   - administrators always have full access (so nobody can lock the organization out);
 *   - programmers have full access unless the grid says otherwise;
 *   - viewers are external people who only watch the live status of the surveys picked for them (Kunal
 *     2026-12-30, ADR 0080): the grid does not apply to them and they reach no option of the studio;
 *   - interviewers only use the CAPI and phone apps, which the grid does not cover.
 *
 * Stored on `User.permissions`: null = full access (every member before this change), an object
 * `{ [option]: ['view', 'edit', …] }` = the granted actions per option (missing option = full), or a legacy
 * array of issue #145 keys, which is read as the matching grid (`legacyToGrid`).
 */
export const ACTIONS = ['view', 'edit', 'delete'] as const;
export type Action = (typeof ACTIONS)[number];

export interface OptionDef {
  key: string;
  label: string;
  description: string;
  /** The actions this option has; a grid cell without one shows a dash. */
  actions: readonly Action[];
}

/** The options of the grid, in menu order. Keep the keys in step with apps/studio/lib/permissions.ts. */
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
const DEFS = OPTIONS as readonly (OptionDef & { key: OptionKey })[];
export const OPTION_KEYS = OPTIONS.map((o) => o.key) as [OptionKey, ...OptionKey[]];
const BY_KEY = new Map<string, OptionDef>(DEFS.map((o) => [o.key, o]));
export const optionDef = (key: string) => BY_KEY.get(key);

/** Granted actions per option. */
export type Grid = Record<OptionKey, Action[]>;
/** Effective access: every option and action, true or false. */
export type Access = Record<OptionKey, Record<Action, boolean>>;

/** The roles the grid applies to. Viewers (ADR 0080) have no options at all, only the survey status dashboard. */
export const gridRole = (role: string) => role === 'PROGRAMMER';

export const fullGrid = (): Grid => Object.fromEntries(DEFS.map((o) => [o.key, [...o.actions]])) as Grid;

/** Only real actions of the option, in order; edit and delete need Access where the option has it. */
function cleanActions(def: OptionDef, picked: readonly unknown[]): Action[] {
  const set = new Set(picked.filter((a): a is Action => (ACTIONS as readonly unknown[]).includes(a) && def.actions.includes(a as Action)));
  if (def.actions.includes('view') && !set.has('view')) return [];
  return def.actions.filter((a) => set.has(a));
}

/** Issue #145 keys read as the grid (the old checkboxes did not limit any other option). */
export function legacyToGrid(keys: readonly unknown[]): Grid {
  const has = (k: string) => keys.includes(k);
  const g = fullGrid();
  g.surveys = ['view', ...(has('survey.edit') ? (['edit'] as const) : []), ...(has('survey.delete') ? (['delete'] as const) : [])];
  g.launch = has('survey.publish') ? ['edit'] : [];
  g.exports = has('data.export') ? ['view'] : [];
  g.reportal = has('reportal.manage') ? ['view', 'edit'] : ['view'];
  return g;
}

/** The stored value read leniently into a full grid: unknown options and actions are dropped, missing options are full. */
export function readGrid(stored: unknown): Grid {
  if (Array.isArray(stored)) return legacyToGrid(stored);
  const g = fullGrid();
  if (!stored || typeof stored !== 'object') return g;
  for (const o of DEFS) {
    const v = (stored as Record<string, unknown>)[o.key];
    if (Array.isArray(v)) g[o.key] = cleanActions(o, v);
  }
  return g;
}

const sameGrid = (a: Grid, b: Grid) => OPTION_KEYS.every((k) => a[k].length === b[k].length && a[k].every((x) => b[k].includes(x)));

/**
 * What to store for a member: null when the grid does not apply to the role or grants everything
 * (the role's default), else the granted actions of every option.
 */
export function storedGrid(role: string, picked: unknown): Grid | null {
  if (!gridRole(role) || picked === null || picked === undefined) return null;
  const g = readGrid(picked);
  return sameGrid(g, fullGrid()) ? null : g;
}

/** What a member may really do, per option and action. */
export function effectiveAccess(role: string, stored: unknown): Access {
  const g = role === 'ADMIN' ? fullGrid() : gridRole(role) ? readGrid(stored) : null;
  const out = {} as Access;
  for (const o of DEFS) {
    const granted = g?.[o.key] ?? [];
    out[o.key] = {
      view: o.actions.includes('view') ? granted.includes('view') : granted.length > 0,
      // Viewers stay read only whatever the grid says.
      edit: role !== 'VIEWER' && granted.includes('edit'),
      delete: role !== 'VIEWER' && granted.includes('delete'),
    };
  }
  return out;
}

/** The issue #145 keys a member still has, for older clients (`me.permissions`). */
export function legacyPermissions(role: string, stored: unknown): string[] {
  if (role !== 'ADMIN' && role !== 'PROGRAMMER') return [];
  const a = effectiveAccess(role, stored);
  return [
    ...(a.surveys.edit ? ['survey.create', 'survey.edit'] : []),
    ...(a.launch.edit ? ['survey.publish'] : []),
    ...(a.surveys.delete ? ['survey.delete'] : []),
    ...(a.exports.view ? ['data.export'] : []),
    ...(a.reportal.edit ? ['reportal.manage'] : []),
  ];
}

// ---- Which option and action each API route needs ----------------------------------------------

interface Rule {
  pattern: RegExp;
  option: OptionKey;
  /** For reads (GET/HEAD) a different option, e.g. a survey's own links are part of the survey. */
  readOption?: OptionKey;
  /** Every method counts as this action (downloads are "access" even when started with a POST). */
  action?: Action;
}

/** POST routes that only read (analysis tables, logic check, redirect preview). */
const READ_ONLY_POSTS = [
  /^surveys\/:id\/analysis(\/|$)/,
  /^surveys\/:id\/check$/,
  /^vendors\/:id\/redirect-preview$/,
  /^surveys\/:id\/analysis\/assistant/,
];
/** POST routes that remove (archive, erase). */
const DELETE_POSTS = [/^surveys\/:id\/(archive|restore)$/, /^surveys\/:id\/captures\/erase$/, /^surveys\/:id\/cati\/erase-phones$/];

/**
 * First match wins. Routes that match nothing are not limited by the grid: sign-in, the member's own
 * preferences, notifications, organization settings (administrators only by role), the CAPI and phone apps of
 * interviewers, respondent links and provider webhooks.
 */
const RULES: Rule[] = [
  // Round 2 dashboards: a company's page needs Companies, a survey's Overview needs Surveys.
  { pattern: /^dashboard\/companies(\/|$)/, option: 'companies' },
  { pattern: /^dashboard\/surveys(\/|$)/, option: 'surveys' },
  { pattern: /^dashboard(\/|$)/, option: 'dashboard' },
  { pattern: /^library(\/|$)/, option: 'library' },
  { pattern: /^companies(\/|$)/, option: 'companies' },
  { pattern: /^automation(\/|$)/, option: 'automation' },
  { pattern: /^api-keys(\/|$)/, option: 'api_keys' },
  { pattern: /^surveys\/:id\/reportal$/, option: 'reportal' },
  { pattern: /^surveys\/:id\/(export|jobs\/export)$/, option: 'exports', action: 'view' },
  { pattern: /^reports\/:id\/export\.xlsx$/, option: 'exports', action: 'view' },
  { pattern: /^exports(\/|$)/, option: 'exports', action: 'view' },
  { pattern: /^business-reports\/:kind\/export\.(csv|xlsx)$/, option: 'exports', action: 'view' },
  { pattern: /^business-reports(\/|$)/, option: 'reports' },
  // Invoice downloads (PDF, Excel) are part of seeing the invoice.
  { pattern: /^surveys\/:id\/invoice(\.pdf|\.xlsx)?$/, option: 'invoices' },
  { pattern: /^surveys\/:id\/(analysis|reports|responses)(\/|$)/, option: 'analysis' },
  { pattern: /^reports(\/|$)/, option: 'analysis' },
  { pattern: /^surveys\/:id\/(publish|status|access)$/, option: 'launch', readOption: 'surveys' },
  { pattern: /^projects\/:id\/status$/, option: 'launch', readOption: 'surveys' },
  { pattern: /^projects\/:projectId\/vendors/, option: 'vendors' },
  { pattern: /^projects\/:id\/redirect-defaults/, option: 'vendors' },
  { pattern: /^(vendors|vendor-presets|callbacks)(\/|$)/, option: 'vendors' },
  // Every survey's own permanent links show on Share & manage; making vendor links is distribution.
  { pattern: /^surveys\/:id\/links$/, option: 'vendors', readOption: 'surveys' },
  { pattern: /^surveys\/:id\/(distributions|contacts|links|sampleon)(\/|$)/, option: 'vendors' },
  // Security checks of the survey and its vendors (ADR 0075) sit in the Vendors & redirects tab.
  { pattern: /^surveys\/:id\/security$/, option: 'vendors' },
  // Vendor cards' live status and each vendor's own report (ADR 0086).
  { pattern: /^surveys\/:id\/vendor-stats(\/|$)/, option: 'vendors' },
  { pattern: /^surveys\/:id\/(fieldwork|supervisor|backchecks|appeals|quality|captures)(\/|$)/, option: 'fieldwork' },
  { pattern: /^(quality\/blocks|captures)(\/|$)/, option: 'fieldwork' },
  { pattern: /^surveys\/:id\/(cati|phone|capi)(\/|$)/, option: 'phone' },
  // The do-not-call list is managed from the survey's Interviewers tab.
  { pattern: /^cati\/do-not-call(\/|$)/, option: 'phone' },
  { pattern: /^(surveys|projects|changesets|imports|glossary)(\/|$)/, option: 'surveys' },
  { pattern: /^qa\/runs/, option: 'surveys' },
  { pattern: /^media(\/|$)/, option: 'surveys' },
];

export interface Needed {
  option: OptionKey;
  action: Action;
}

/** The option and action a request needs, from its method and route pattern, or null when the grid does not govern it. */
export function accessForRoute(method: string, routePath: string): Needed | null {
  const path = routePath.replace(/^\/?api\//, '').replace(/\/$/, '');
  const m = method.toUpperCase();
  const read = m === 'GET' || m === 'HEAD' || m === 'OPTIONS';
  const rule = RULES.find((r) => r.pattern.test(path));
  if (!rule) return null;
  const option = read && rule.readOption ? rule.readOption : rule.option;
  let action: Action =
    rule.action ??
    (read || READ_ONLY_POSTS.some((r) => r.test(path))
      ? 'view'
      : m === 'DELETE' || DELETE_POSTS.some((r) => r.test(path))
        ? 'delete'
        : 'edit');
  // An option without that action: removing falls back to editing, editing to access.
  const def = optionDef(option)!;
  if (!def.actions.includes(action)) action = action === 'delete' && def.actions.includes('edit') ? 'edit' : def.actions[0]!;
  return { option, action };
}

const ACTION_WORD: Record<Action, string> = { view: 'access', edit: 'edit', delete: 'delete' };

/** The refusal text for a missing permission, e.g. "You do not have delete access to Surveys." */
export const deniedMessage = (n: Needed) =>
  `You do not have ${ACTION_WORD[n.action]} permission for ${optionDef(n.option)?.label ?? n.option}. Ask your administrator.`;

// ---- Access period (viewers and interviewers) ----------------------------------------------------

/** The roles that can be given an access period that ends on its own. */
export const periodRole = (role: string) => role === 'VIEWER' || role === 'INTERVIEWER';

/**
 * Why a member may not sign in or use SampCode now because of their access period, or null. The period only
 * counts for viewers and interviewers; a role change to another role ignores it.
 */
export function accessPeriodProblem(
  m: { role: string; accessStartsAt?: Date | null; accessExpiresAt?: Date | null },
  now = new Date(),
): { code: 'ACCESS_NOT_STARTED' | 'ACCESS_EXPIRED'; message: string } | null {
  if (!periodRole(m.role)) return null;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (m.accessStartsAt && m.accessStartsAt.getTime() > now.getTime())
    return { code: 'ACCESS_NOT_STARTED', message: `Your access starts on ${day(m.accessStartsAt)}. Ask your administrator.` };
  if (m.accessExpiresAt && m.accessExpiresAt.getTime() <= now.getTime())
    return { code: 'ACCESS_EXPIRED', message: `Your access ended on ${day(m.accessExpiresAt)}. Ask your administrator.` };
  return null;
}
