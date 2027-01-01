'use client';
/**
 * Table controls (Kunal 2027-01-01: "har tables me filters, calendar, sorting, filtering"): one hook that sorts,
 * searches, filters and date-limits the rows of a table on the page. It only changes which rows show and in what
 * order; the rows, their actions and the data stay as they are. Works on rows already loaded in the browser, so
 * it adds no server work.
 */
import { useMemo, useState } from 'react';

export type SortValue = string | number | null | undefined;
export interface TableColumn<T> {
  key: string;
  /** Value used for sorting; columns without one are not sortable. */
  sort?: (row: T) => SortValue;
}
export interface TableFilter<T> {
  key: string;
  label: string;
  /** The row's value for this filter (one value, or several for tags). */
  value: (row: T) => string | string[] | null | undefined;
  /** Fixed choices and their labels; left out, the choices are the values found in the rows. */
  options?: Array<[string, string]>;
}
export interface TableOptions<T> {
  columns: TableColumn<T>[];
  /** Text the search box looks in. */
  search?: (row: T) => Array<string | null | undefined>;
  /** Date used by the From / To calendar. */
  date?: (row: T) => string | Date | null | undefined;
  filters?: TableFilter<T>[];
  initialSort?: { key: string; dir: 'asc' | 'desc' };
}
export type SortDir = 'asc' | 'desc';

const collator = typeof Intl !== 'undefined' ? new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }) : null;
function compare(a: SortValue, b: SortValue): number {
  const emptyA = a === null || a === undefined || a === '';
  const emptyB = b === null || b === undefined || b === '';
  if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1; // empty values always last
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator ? collator.compare(String(a), String(b)) : String(a).localeCompare(String(b));
}
const dayStart = (s: string) => new Date(`${s}T00:00:00`).getTime();
const dayEnd = (s: string) => new Date(`${s}T23:59:59.999`).getTime();

export function useTable<T>(rows: T[] | null | undefined, opts: TableOptions<T>) {
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(opts.initialSort ?? null);
  const [query, setQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [picked, setPicked] = useState<Record<string, string>>({});
  const list = rows ?? [];

  const options = useMemo(() => {
    const out: Record<string, Array<[string, string]>> = {};
    for (const f of opts.filters ?? []) {
      if (f.options) {
        out[f.key] = f.options;
        continue;
      }
      const seen = new Set<string>();
      for (const r of list) {
        const v = f.value(r);
        for (const x of Array.isArray(v) ? v : [v]) if (x) seen.add(x);
      }
      out[f.key] = [...seen].sort((a, b) => compare(a, b)).map((v) => [v, v]);
    }
    return out;
  }, [list, opts.filters]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const lo = from ? dayStart(from) : null;
    const hi = to ? dayEnd(to) : null;
    let out = list.filter((r) => {
      if (q && opts.search && !opts.search(r).some((t) => t && t.toLowerCase().includes(q))) return false;
      if ((lo !== null || hi !== null) && opts.date) {
        const d = opts.date(r);
        const t = d ? new Date(d).getTime() : NaN;
        if (Number.isNaN(t)) return false;
        if (lo !== null && t < lo) return false;
        if (hi !== null && t > hi) return false;
      }
      for (const f of opts.filters ?? []) {
        const want = picked[f.key];
        if (!want) continue;
        const v = f.value(r);
        if (!(Array.isArray(v) ? v.includes(want) : v === want)) return false;
      }
      return true;
    });
    const col = sort ? opts.columns.find((c) => c.key === sort.key) : undefined;
    if (sort && col?.sort) {
      const get = col.sort;
      out = out
        .map((r, i) => ({ r, i, v: get(r) }))
        .sort((a, b) => {
          const c = compare(a.v, b.v);
          const empty = a.v === null || a.v === undefined || a.v === '' || b.v === null || b.v === undefined || b.v === '';
          return (empty ? c : sort.dir === 'asc' ? c : -c) || a.i - b.i;
        })
        .map((x) => x.r);
    }
    return out;
  }, [list, query, from, to, picked, sort, opts.columns, opts.filters]);

  const sortBy = (key: string) =>
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : (opts.initialSort ?? null)));
  const active = !!query.trim() || !!from || !!to || Object.values(picked).some(Boolean);
  const clear = () => {
    setQuery('');
    setFrom('');
    setTo('');
    setPicked({});
  };
  return {
    shown,
    total: list.length,
    sort,
    sortBy,
    sortable: (key: string) => !!opts.columns.find((c) => c.key === key)?.sort,
    query,
    setQuery,
    from,
    setFrom,
    to,
    setTo,
    hasSearch: !!opts.search,
    hasDate: !!opts.date,
    filters: (opts.filters ?? []).map((f) => ({ key: f.key, label: f.label, options: options[f.key] ?? [], value: picked[f.key] ?? '' })),
    setFilter: (key: string, value: string) => setPicked((p) => ({ ...p, [key]: value })),
    active,
    clear,
  };
}
export type TableState = ReturnType<typeof useTable<unknown>>;
