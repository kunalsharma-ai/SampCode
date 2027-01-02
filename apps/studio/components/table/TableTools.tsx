'use client';
/**
 * Shared table controls (Kunal 2027-01-01): a toolbar with search, filters and a From / To calendar, and column
 * headers that sort on click. Used with lib/useTable.ts. Plain HTML controls, so they are light and keyboard
 * friendly; the native date input gives every browser's own calendar. Controls are named with title, not
 * aria-label, so a page's own form labels (Role, Email…) stay unique.
 */
import type { ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, CalendarDays, Search, X } from 'lucide-react';
import type { TableState } from '@/lib/useTable';

export function TableToolbar({
  t,
  label,
  placeholder = 'Search',
  dateLabel = 'Date',
  children,
}: {
  t: TableState;
  /** What the rows are, for the count ("companies"). */
  label: string;
  placeholder?: string;
  dateLabel?: string;
  /** Extra controls on the right (for example a view switch). */
  children?: ReactNode;
}) {
  return (
    <div className="tt-bar" role="search">
      {t.hasSearch ? (
        <span className="tt-search">
          <Search size={15} aria-hidden="true" />
          <input
            type="search"
            value={t.query}
            onChange={(e) => t.setQuery(e.target.value)}
            placeholder={placeholder}
            title={`Search ${label}`}
          />
        </span>
      ) : null}
      {t.filters.map((f) => (
        <span key={f.key} className="tt-filter">
          <select value={f.value} onChange={(e) => t.setFilter(f.key, e.target.value)} title={`Filter by ${f.label.toLowerCase()}`}>
            <option value="">{`All ${f.label.toLowerCase()}`}</option>
            {f.options.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </span>
      ))}
      {t.hasDate ? (
        <span className="tt-dates">
          <CalendarDays size={15} aria-hidden="true" />
          <input
            type="date"
            value={t.from}
            max={t.to || undefined}
            onChange={(e) => t.setFrom(e.target.value)}
            title={`${dateLabel} from`}
          />
          <span aria-hidden="true">–</span>
          <input type="date" value={t.to} min={t.from || undefined} onChange={(e) => t.setTo(e.target.value)} title={`${dateLabel} to`} />
        </span>
      ) : null}
      {t.active ? (
        <button type="button" className="tt-clear" onClick={t.clear}>
          <X size={14} aria-hidden="true" /> Clear
        </button>
      ) : null}
      <span className="tt-count" aria-live="polite">
        {t.active ? `${t.shown.length} of ${t.total} ${label}` : `${t.total} ${t.total === 1 ? label.replace(/s$/, '') : label}`}
      </span>
      {children}
    </div>
  );
}

/** A header cell that sorts its column on click (ascending, descending, back to the first order). */
export function SortTh({ t, k, children, className }: { t: TableState; k: string; children: ReactNode; className?: string }) {
  if (!t.sortable(k)) return <th className={className}>{children}</th>;
  const dir = t.sort?.key === k ? t.sort.dir : null;
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown;
  return (
    <th
      className={`tt-sort${dir ? ' is-sorted' : ''}${className ? ` ${className}` : ''}`}
      aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
    >
      <button type="button" onClick={() => t.sortBy(k)} title="Sort">
        {children}
        <Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
}

/** The row shown when filters leave nothing. */
export function NoMatchRow({ t, colSpan }: { t: TableState; colSpan: number }) {
  if (!t.active || t.shown.length) return null;
  return (
    <tr className="tt-empty">
      <td colSpan={colSpan}>
        Nothing matches these filters.{' '}
        <button type="button" className="link" onClick={t.clear}>
          Clear filters
        </button>
      </td>
    </tr>
  );
}

/**
 * A heading that sorts a list the server pages (All surveys): the server knows one order per column, so the
 * heading picks that order and shows it as sorted.
 */
export function ServerSortTh({
  value,
  current,
  onSort,
  desc,
  children,
  className,
}: {
  value: string;
  current: string;
  onSort: (v: string) => void;
  /** The server's order for this column runs high to low (newest, most). */
  desc?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const on = current === value;
  const Icon = !on ? ArrowUpDown : desc ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      className={`tt-sort${on ? ' is-sorted' : ''}${className ? ` ${className}` : ''}`}
      aria-sort={on ? (desc ? 'descending' : 'ascending') : 'none'}
    >
      <button type="button" onClick={() => onSort(value)} title="Sort">
        {children}
        <Icon size={13} aria-hidden="true" />
      </button>
    </th>
  );
}
