'use client';
/**
 * Pagination bar under a survey list (Kunal, 2026-12-26): "Rows per page" (10, 20, 30, 50 or 100), the count,
 * and Previous / page numbers / Next. The chosen page size is remembered in this browser per list.
 */
import { useEffect, useState } from 'react';
import { pageNumbers } from '@/lib/pageNumbers';

export const PAGE_SIZES = [10, 20, 30, 50, 100] as const;

/** Page size state remembered in localStorage under `key`; falls back to `fallback`. */
export function usePageSize(key: string, fallback: number): [number, (n: number) => void] {
  const [size, setSize] = useState(fallback);
  useEffect(() => {
    const saved = Number(localStorage.getItem(key));
    if ((PAGE_SIZES as readonly number[]).includes(saved)) setSize(saved);
  }, [key]);
  const update = (n: number) => {
    setSize(n);
    try {
      localStorage.setItem(key, String(n));
    } catch {
      /* private mode: keep it for this visit only */
    }
  };
  return [size, update];
}

export function Pager({
  total,
  page,
  pageSize,
  onPage,
  onPageSize,
  noun = 'survey',
  testId = 'survey-pages',
}: {
  total: number;
  page: number;
  pageSize: number;
  onPage: (n: number) => void;
  onPageSize: (n: number) => void;
  noun?: string;
  testId?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="sc-pager" data-testid={`${testId}-bar`}>
      <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <label className="row small" style={{ gap: 6, alignItems: 'center' }}>
          <span className="muted">Rows per page</span>
          <select
            value={pageSize}
            aria-label="Rows per page"
            data-testid={`${testId}-size`}
            onChange={(e) => onPageSize(Number(e.target.value))}
            style={{ width: 'auto' }}
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="muted small" data-testid={`${testId}-count`}>
          {from}–{to} of {total} {noun}
          {total === 1 ? '' : 's'} · page {page} of {pages}
        </span>
      </div>
      <nav className="row sc-pages" style={{ gap: 6 }} aria-label="Pages" data-testid={testId}>
        <button disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        {pageNumbers(page, pages).map((n, i) =>
          n === '…' ? (
            <span key={`gap${i}`} className="muted" aria-hidden="true">
              …
            </span>
          ) : (
            <button
              key={n}
              className={n === page ? 'primary' : undefined}
              aria-current={n === page ? 'page' : undefined}
              aria-label={`Page ${n}`}
              onClick={() => onPage(n)}
            >
              {n}
            </button>
          ),
        )}
        <button disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </nav>
    </div>
  );
}
