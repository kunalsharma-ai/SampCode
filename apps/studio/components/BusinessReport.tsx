'use client';
/**
 * Reports section (Kunal 2026-12-30, ADR 0073): combined reports across every survey the member can see.
 * Overall, conversion, client, vendor and clicks reports share this page: a date range, filters, a column
 * picker, "Run report", a results table with a total row, and Excel/CSV downloads of exactly what is shown.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, ChevronDown, Download, FileBarChart, Play, Plus, RotateCcw, Search, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { InfoTip } from '@/components/neon/InfoTip';

export const REPORT_KINDS = ['overall', 'conversion', 'client', 'vendor', 'clicks'] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
/** How many filters each report has (the server sends the list); only sizes the loading placeholder. */
const LOADING_FILTERS: Record<ReportKind, number> = { overall: 7, conversion: 5, client: 6, vendor: 2, clicks: 4 };

const TITLES: Record<ReportKind, string> = {
  overall: 'Overall report',
  conversion: 'Conversion report',
  client: 'Client report',
  vendor: 'Vendor report',
  clicks: 'Clicks report',
};
const BLURBS: Record<ReportKind, string> = {
  overall: 'Every survey by sample source: clicks, completes, money and ratios across all your surveys.',
  conversion: 'Every respondent whose interview ended: UID, VID, response status, conversion and approval, money and LOI.',
  client: 'Totals per client company across all their surveys.',
  vendor: 'Totals per sample vendor across every survey they sent respondents to.',
  clicks: 'Every click: each respondent who entered a survey, including entries turned away at the door.',
};

type ColumnType = 'text' | 'int' | 'money' | 'percent' | 'minutes';
interface Column {
  key: string;
  label: string;
  type: ColumnType;
  hint: string;
}
interface Option {
  value: string;
  label: string;
  project?: string;
  used?: boolean;
}
interface Options {
  kinds: Array<{
    value: ReportKind;
    label: string;
    columns: Column[];
    defaults: string[];
    filters: string[];
    /** Columns each picked filter adds or drops (API FILTER_COLUMNS). */
    filterColumns?: Partial<Record<string, ColumnRule>>;
    perRespondent: boolean;
  }>;
  columns: Column[];
  filters: Partial<Record<FilterKey, Option[]>>;
  unavailable: Array<{ key: string; label: string; reason: string }>;
}
type Cell = string | number | null;
interface Result {
  kind: ReportKind;
  title: string;
  from: string | null;
  to: string | null;
  tz: string;
  generatedAt: string;
  columns: Column[];
  rows: Array<Record<string, Cell>>;
  totals: Record<string, Cell>;
  summary: Array<{ label: string; value: Cell; type: ColumnType }>;
  rowCount: number;
  notes: string[];
}

type FilterKey =
  | 'clients'
  | 'contacts'
  | 'projectManagers'
  | 'salesPeople'
  | 'vendors'
  | 'categories'
  | 'projects'
  | 'surveys'
  | 'modes'
  | 'countries'
  | 'statuses'
  | 'responseStatuses'
  | 'conversionStatuses';
const FILTER_KEYS: FilterKey[] = [
  'clients',
  'contacts',
  'projectManagers',
  'salesPeople',
  'vendors',
  'categories',
  'projects',
  'surveys',
  'modes',
  'countries',
  'statuses',
  'responseStatuses',
  'conversionStatuses',
];
/** Label and "nothing picked" text of each filter; some reports name a filter differently (Kunal's reference screens). */
const FILTER_TEXT: Record<FilterKey, { label: string; all: string }> = {
  clients: { label: 'Client', all: 'All clients' },
  contacts: { label: "Client's contact person", all: 'All contact people' },
  projectManagers: { label: 'Project manager', all: 'All project managers' },
  salesPeople: { label: 'Sales person', all: 'All sales people' },
  vendors: { label: 'Vendor', all: 'All vendors' },
  categories: { label: 'Sample options', all: 'B2B, B2C and Healthcare' },
  projects: { label: 'Project', all: 'All projects' },
  surveys: { label: 'Survey', all: 'All surveys' },
  modes: { label: 'Mode', all: 'Online, phone and face to face' },
  countries: { label: 'Country', all: 'All countries' },
  statuses: { label: 'Survey status', all: 'Any status' },
  responseStatuses: { label: 'Response status', all: 'Every status' },
  conversionStatuses: { label: 'Conversion status', all: 'Converted and not converted' },
};
const filterText = (kind: ReportKind, key: FilterKey) =>
  kind === 'client' && key === 'categories' ? { label: 'Project category', all: 'B2B, B2C and Healthcare' } : FILTER_TEXT[key];
const isFilterKey = (k: string): k is FilterKey => (FILTER_KEYS as string[]).includes(k);
type Picked = Record<FilterKey, string[]>;
const noFilters = (): Picked => Object.fromEntries(FILTER_KEYS.map((k) => [k, []])) as unknown as Picked;

// ---- Columns follow the filters (Kunal 2026-12-31) -------------------------------------------------------------
interface ColumnRule {
  add?: string[];
  drop?: string[];
}
/** Value of the vendor filter's "Survey link (no vendor)" choice (API DIRECT_VENDOR). */
const DIRECT_VENDOR = '__direct__';
/**
 * The Columns row for the picked filters: `base` with the rules of every picked filter applied (an added column wins
 * over a dropped one). Copy of the API's syncColumns in business-reports.service.ts: keep the two alike.
 */
function syncColumns(
  base: string[],
  filters: FilterKey[],
  picked: Picked,
  rules: Partial<Record<string, ColumnRule>>,
  offered: Column[],
): string[] {
  const add = new Set<string>();
  const drop = new Set<string>();
  for (const f of filters) {
    const v = picked[f];
    if (!v.length) continue;
    const rule = rules[f === 'vendors' && v.every((x) => x === DIRECT_VENDOR) ? 'vendors:direct' : f];
    for (const c of rule?.add ?? []) add.add(c);
    for (const c of rule?.drop ?? []) drop.add(c);
  }
  if (!add.size && !drop.size) return base;
  const type = new Map(offered.map((c) => [c.key, c.type]));
  const isText = (c: string) => type.get(c) === 'text';
  const out = base.filter((c) => add.has(c) || !drop.has(c));
  for (const c of offered.map((x) => x.key).filter((x) => add.has(x) && !out.includes(x))) {
    if (isText(c)) {
      let at = -1;
      out.forEach((x, i) => {
        if (isText(x)) at = i;
      });
      out.splice(at + 1, 0, c);
    } else out.push(c);
  }
  return out.length ? out : base;
}

// ---- Dates ---------------------------------------------------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const PRESETS = ['all', 'today', 'yesterday', '7d', '30d', 'month', 'lastMonth', 'year', 'custom'] as const;
type Preset = (typeof PRESETS)[number];
const PRESET_LABEL: Record<Preset, string> = {
  all: 'All time',
  today: 'Today',
  yesterday: 'Yesterday',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  month: 'This month',
  lastMonth: 'Last month',
  year: 'This year',
  custom: 'Custom dates',
};
function presetRange(p: Preset, now = new Date()): { from: string; to: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (p) {
    case 'today':
      return { from: ymd(today), to: ymd(today) };
    case 'yesterday':
      return { from: ymd(addDays(today, -1)), to: ymd(addDays(today, -1)) };
    case '7d':
      return { from: ymd(addDays(today, -6)), to: ymd(today) };
    case '30d':
      return { from: ymd(addDays(today, -29)), to: ymd(today) };
    case 'month':
      return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    case 'lastMonth':
      return {
        from: ymd(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: ymd(new Date(today.getFullYear(), today.getMonth(), 0)),
      };
    case 'year':
      return { from: ymd(new Date(today.getFullYear(), 0, 1)), to: ymd(today) };
    default:
      return { from: '', to: '' };
  }
}
const showDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// ---- Cells ---------------------------------------------------------------------------------------------------
function formatCell(v: Cell, type: ColumnType): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return v;
  if (type === 'int') return v.toLocaleString();
  if (type === 'percent') return `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })}%`;
  if (type === 'money') return v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(v) < 10 ? 4 : 2 });
  if (type === 'minutes') return v.toLocaleString(undefined, { maximumFractionDigits: 1 });
  return String(v);
}
const isNumeric = (t: ColumnType) => t !== 'text';

const storeKey = (kind: ReportKind) => `sampcode.reports.columns.${kind}`;

/** A dropdown with a search box and ticks; an empty pick means "all". */
function MultiPick({
  id,
  label,
  all,
  options,
  value,
  onChange,
}: {
  id: string;
  label: string;
  all: string;
  options: Option[];
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const shown = options.filter((o) => !text || `${o.label} ${o.project ?? ''}`.toLowerCase().includes(text.toLowerCase()));
  const names = value.map((v) => options.find((o) => o.value === v)?.label ?? v);
  const summary = value.length === 0 ? all : value.length <= 2 ? names.join(', ') : `${names[0]} and ${value.length - 1} more`;
  return (
    <div className="br-pick" ref={box}>
      <span className="br-pick-label" id={`${id}-label`}>
        {label}
      </span>
      <button
        type="button"
        className={`br-pick-btn${value.length ? ' set' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-value`}
        onClick={() => setOpen(!open)}
        data-testid={`filter-${id}`}
      >
        <span id={`${id}-value`} className="ellipsis">
          {summary}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {value.length ? (
        <button type="button" className="br-pick-clear" aria-label={`Clear ${label}`} onClick={() => onChange([])}>
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
      {open ? (
        <div className="br-pick-pop" role="dialog" aria-label={label}>
          {options.length > 6 ? (
            <label className="br-pick-search">
              <Search size={14} aria-hidden="true" />
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={`Search ${label.toLowerCase()}`}
                aria-label={`Search ${label}`}
              />
            </label>
          ) : null}
          <div className="br-pick-list" role="listbox" aria-multiselectable="true" aria-label={label}>
            {shown.length === 0 ? <p className="muted small">{options.length ? 'Nothing matches.' : 'Nothing to pick yet.'}</p> : null}
            {shown.map((o) => {
              const on = value.includes(o.value);
              return (
                <label key={o.value} className="check br-pick-item" role="option" aria-selected={on}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
                  />
                  <span className="ellipsis">
                    {o.label}
                    {o.project ? <span className="muted small"> · {o.project}</span> : null}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="br-pick-foot">
            <button type="button" className="link" onClick={() => onChange([])} disabled={!value.length}>
              Clear
            </button>
            <button type="button" className="primary small" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function BusinessReport({ kind }: { kind: ReportKind }) {
  const me = useMe();
  const [options, setOptions] = useState<Options | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preset, setPreset] = useState<Preset>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<Picked>(noFilters);
  /** The member's usual columns (last pick with no filter on, else the defaults); filters change the row from these. */
  const [base, setBase] = useState<string[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [lastRun, setLastRun] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [running, setRunning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const kindInfo = options?.kinds.find((k) => k.value === kind);
  const columnInfo = useMemo(() => new Map((kindInfo?.columns ?? []).map((c) => [c.key, c])), [kindInfo]);
  const kindFilters = useMemo(() => (kindInfo?.filters ?? []).filter(isFilterKey), [kindInfo]);
  const canDownload = !me?.permissions || me.permissions.includes('data.export');

  useEffect(() => {
    api<Options>('/business-reports/options')
      .then(setOptions)
      .catch((e: Error) => setError(e.message));
  }, []);

  // Columns: the member's last pick for this report, else the report's defaults.
  useEffect(() => {
    if (!kindInfo) return;
    let saved: unknown;
    try {
      saved = JSON.parse(localStorage.getItem(storeKey(kind)) ?? '[]');
    } catch {
      saved = [];
    }
    const valid = Array.isArray(saved)
      ? (saved as unknown[]).filter((c): c is string => typeof c === 'string' && kindInfo.columns.some((x) => x.key === c))
      : [];
    setBase(valid.length ? valid : [...kindInfo.defaults]);
    setResult(null);
    setSort(null);
  }, [kind, kindInfo]);

  // Columns follow the filters: whenever a filter pick changes, the row is rebuilt from the usual columns.
  const pickedKey = kindFilters.map((f) => `${f}=${picked[f].join(',')}`).join('&');
  const anyFilter = kindFilters.some((f) => picked[f].length);
  useEffect(() => {
    if (!kindInfo || !base.length) return;
    setColumns(syncColumns(base, kindFilters, picked, kindInfo.filterColumns ?? {}, kindInfo.columns));
    setAdding(false);
    // picked is read through pickedKey so a re-render with the same picks keeps manual column changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindInfo, base, pickedKey]);

  const params = useCallback(
    (cols: string[]) => {
      const p = new URLSearchParams();
      if (from) p.set('from', from);
      if (to) p.set('to', to);
      p.set('tz', tz);
      for (const f of kindFilters) if (picked[f].length) p.set(f, picked[f].join(','));
      if (cols.length) p.set('columns', cols.join(','));
      return p.toString();
    },
    [from, to, tz, picked, kindFilters],
  );

  const run = useCallback(
    async (cols = columns) => {
      if (!cols.length) return;
      setRunning(true);
      setError(null);
      try {
        const query = params(cols);
        setResult(await api<Result>(`/business-reports/${kind}?${query}`));
        setLastRun(query);
        setSort(null);
      } catch (e) {
        setError(e instanceof ApiError || e instanceof Error ? e.message : 'The report could not be run');
      } finally {
        setRunning(false);
      }
    },
    [columns, kind, params],
  );

  // The report runs once by itself when it opens, with all dates and no filters.
  const first = useRef<string | null>(null);
  useEffect(() => {
    if (columns.length && options && first.current !== kind) {
      first.current = kind;
      void run(columns);
    }
  }, [columns, options, kind, run]);

  /** A manual change. With no filter on it becomes the member's usual columns; with filters on it lasts until they change. */
  const saveColumns = (next: string[]) => {
    setColumns(next);
    if (!anyFilter) keepBase(next);
  };
  const keepBase = (next: string[]) => {
    setBase(next);
    try {
      localStorage.setItem(storeKey(kind), JSON.stringify(next));
    } catch {
      /* private mode: the pick lasts until the page closes */
    }
  };

  const choosePreset = (p: Preset) => {
    setPreset(p);
    if (p !== 'custom') {
      const r = presetRange(p);
      setFrom(r.from);
      setTo(r.to);
    }
  };

  const rows = useMemo(() => {
    if (!result) return [];
    if (!sort) return result.rows;
    return [...result.rows].sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
  }, [result, sort]);

  const filterCount = kindFilters.reduce((n, f) => n + (picked[f].length ? 1 : 0), 0);
  const unpicked = (kindInfo?.columns ?? []).map((c) => c.key).filter((c) => !columns.includes(c));
  const dateText = from || to ? `${from ? showDay(from) : 'First survey'} – ${to ? showDay(to) : 'Today'}` : 'All time';
  const stale = !!result && lastRun !== null && lastRun !== params(columns);
  const rules = kindInfo?.filterColumns ?? {};
  const syncedBy = kindFilters.filter((f) => picked[f].length && (rules[f] || (f === 'vendors' && rules['vendors:direct'])));

  return (
    <Shell>
      <PageHeader icon={FileBarChart} tone={3} title={TITLES[kind]} help="page.reports">
        {BLURBS[kind]}
      </PageHeader>

      <nav className="br-kinds" aria-label="Reports">
        {REPORT_KINDS.map((k) => (
          <Link
            key={k}
            href={`/reports/${k}`}
            className={`br-kind${k === kind ? ' active' : ''}`}
            aria-current={k === kind ? 'page' : undefined}
          >
            {TITLES[k]}
          </Link>
        ))}
      </nav>

      <ErrorNote error={error ? { message: error } : null} />

      <section className="panel br-filters" aria-labelledby="br-filters-title" data-testid="report-filters">
        <div className="br-filters-head">
          <h2 id="br-filters-title">
            Filters
            {filterCount ? <span className="badge">{filterCount} on</span> : null}
          </h2>
          <div className="br-dates" data-testid="report-dates">
            <CalendarDays size={16} aria-hidden="true" />
            <label className="sr-only" htmlFor="br-preset">
              Dates
            </label>
            <select id="br-preset" value={preset} onChange={(e) => choosePreset(e.target.value as Preset)} aria-label="Dates">
              {PRESETS.map((p) => (
                <option key={p} value={p}>
                  {PRESET_LABEL[p]}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label="From"
              value={from}
              max={to || undefined}
              onChange={(e) => {
                setPreset('custom');
                setFrom(e.target.value);
              }}
            />
            <span aria-hidden="true">–</span>
            <input
              type="date"
              aria-label="To"
              value={to}
              min={from || undefined}
              onChange={(e) => {
                setPreset('custom');
                setTo(e.target.value);
              }}
            />
          </div>
        </div>

        <div className="br-filter-grid">
          {/* Until the filters arrive, empty boxes hold their place so the page does not jump (CLS). */}
          {!options
            ? Array.from({ length: LOADING_FILTERS[kind] }, (_, n) => (
                <div className="br-pick" key={`loading-${n}`} aria-hidden="true">
                  <span className="br-pick-label">&nbsp;</span>
                  <button type="button" className="br-pick-btn" disabled tabIndex={-1}>
                    <span className="ellipsis muted">Loading…</span>
                  </button>
                </div>
              ))
            : null}
          {(kindInfo?.filters ?? []).map((key) => {
            const unavailable = options?.unavailable.find((u) => u.key === key);
            if (unavailable)
              return (
                <div className="br-pick" key={key}>
                  <span className="br-pick-label">
                    {unavailable.label}
                    <InfoTip
                      size={13}
                      entry={{
                        title: unavailable.label,
                        what: unavailable.reason,
                        how: [],
                        where:
                          'This filter will work once SampCode records it. Until then it is shown so the report matches the layout you know.',
                      }}
                    />
                  </span>
                  <button type="button" className="br-pick-btn" disabled data-testid={`filter-${key}`}>
                    <span className="ellipsis">Not tracked in SampCode yet</span>
                  </button>
                </div>
              );
            if (!isFilterKey(key)) return null;
            const t = filterText(kind, key);
            return (
              <MultiPick
                key={key}
                id={key}
                label={t.label}
                all={t.all}
                options={options?.filters[key] ?? []}
                value={picked[key]}
                onChange={(v) => setPicked({ ...picked, [key]: v })}
              />
            );
          })}
        </div>

        <div className="br-columns" role="group" aria-labelledby="br-columns-title">
          <span className="br-pick-label" id="br-columns-title">
            Columns
          </span>
          <div className="br-chips" data-testid="report-columns">
            {columns.map((c) => {
              const info = columnInfo.get(c);
              return (
                <span key={c} className="br-chip" title={info?.hint}>
                  {info?.label ?? c}
                  <button
                    type="button"
                    aria-label={`Remove column ${info?.label ?? c}`}
                    onClick={() => saveColumns(columns.filter((x) => x !== c))}
                    disabled={columns.length === 1}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </span>
              );
            })}
            <div className="br-add">
              <button
                type="button"
                className="br-chip br-chip-add"
                onClick={() => setAdding(!adding)}
                aria-expanded={adding}
                disabled={!unpicked.length}
              >
                <Plus size={12} aria-hidden="true" /> Add column
              </button>
              {adding && unpicked.length ? (
                <div className="br-pick-pop" role="menu" aria-label="Add column">
                  <div className="br-pick-list">
                    {unpicked.map((c) => {
                      const info = columnInfo.get(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          role="menuitem"
                          className="br-add-item"
                          onClick={() => {
                            saveColumns([...columns, c]);
                            if (unpicked.length === 1) setAdding(false);
                          }}
                        >
                          <strong>{info?.label ?? c}</strong>
                          <span className="muted small">{info?.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
            <button type="button" className="link small" onClick={() => kindInfo && keepBase([...kindInfo.defaults])}>
              <RotateCcw size={12} aria-hidden="true" /> Default columns
            </button>
          </div>
          {syncedBy.length ? (
            <p className="muted small br-synced" data-testid="columns-synced">
              Columns follow your {syncedBy.length === 1 ? 'filter' : 'filters'}:{' '}
              {syncedBy.map((f) => filterText(kind, f).label).join(', ')}. Add or remove any column; clearing the filters brings back your
              usual columns.
            </p>
          ) : null}
        </div>

        <div className="br-actions">
          <button
            type="button"
            className="link"
            onClick={() => {
              setPicked(noFilters());
              choosePreset('all');
            }}
            disabled={!filterCount && preset === 'all'}
          >
            Clear filters
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void run()}
            disabled={running || !columns.length}
            data-testid="run-report"
          >
            <Play size={16} aria-hidden="true" /> {running ? 'Running…' : 'Run report'}
          </button>
        </div>
      </section>

      {result ? (
        <section className="panel br-result" aria-labelledby="br-result-title" data-testid="report-result">
          <div className="br-result-head">
            <div>
              <h2 id="br-result-title">{result.title}</h2>
              <p className="muted small">
                {dateText} · {result.rowCount.toLocaleString()} {result.rowCount === 1 ? 'row' : 'rows'}
                {result.rowCount > result.rows.length ? ` (newest ${result.rows.length.toLocaleString()} shown, all in the download)` : ''}
                {stale ? <span className="br-stale"> · Settings changed: run the report again to update</span> : null}
              </p>
            </div>
            {canDownload ? (
              <div className="row" style={{ gap: 8 }}>
                <a
                  className="btn"
                  href={`/api/business-reports/${kind}/export.xlsx?${params(result.columns.map((c) => c.key))}`}
                  data-testid="download-xlsx"
                >
                  <Download size={16} aria-hidden="true" /> Excel
                </a>
                <a
                  className="btn"
                  href={`/api/business-reports/${kind}/export.csv?${params(result.columns.map((c) => c.key))}`}
                  data-testid="download-csv"
                >
                  <Download size={16} aria-hidden="true" /> CSV
                </a>
              </div>
            ) : null}
          </div>

          {result.summary.length ? (
            <div className="br-kpis">
              {result.summary.map((x) => (
                <div key={x.label} className="br-kpi">
                  <span className="muted small">{x.label}</span>
                  <strong>{formatCell(x.value, x.type)}</strong>
                </div>
              ))}
            </div>
          ) : null}

          {result.rows.length === 0 ? (
            <p className="muted br-empty">No respondents match these dates and filters. Test responses are never counted.</p>
          ) : (
            <div className="sc-table-scroll br-table-wrap">
              <table className="data br-table">
                <thead>
                  <tr>
                    {result.columns.map((c) => {
                      const on = sort?.key === c.key;
                      return (
                        <th
                          key={c.key}
                          className={isNumeric(c.type) ? 'num' : undefined}
                          aria-sort={on ? (sort!.dir === 1 ? 'ascending' : 'descending') : 'none'}
                          title={c.hint}
                        >
                          <button
                            type="button"
                            className="br-sort"
                            onClick={() => setSort(on && sort!.dir === -1 ? null : { key: c.key, dir: on ? -1 : 1 })}
                          >
                            {c.label}
                            {on ? (
                              sort!.dir === 1 ? (
                                <ArrowUp size={12} aria-hidden="true" />
                              ) : (
                                <ArrowDown size={12} aria-hidden="true" />
                              )
                            ) : null}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      {result.columns.map((c) => (
                        <td key={c.key} className={isNumeric(c.type) ? 'num' : undefined}>
                          {formatCell(r[c.key] ?? null, c.type)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr data-testid="report-total">
                    {result.columns.map((c, i) => (
                      <td key={c.key} className={isNumeric(c.type) ? 'num' : undefined}>
                        {i === 0 && c.type === 'text' ? 'Total' : c.type === 'text' ? '' : formatCell(result.totals[c.key] ?? null, c.type)}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {result.notes.length ? (
            <ul className="br-notes muted small" data-testid="report-notes">
              {result.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : running ? (
        <p className="muted">Running the report…</p>
      ) : null}
    </Shell>
  );
}
