/**
 * Page numbers to show (issue #141): first, last, and the pages around the current one, with gaps ('…')
 * where pages are left out, e.g. 1 … 4 5 6 … 12.
 */
export function pageNumbers(current: number, total: number): Array<number | '…'> {
  const keep = new Set([1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total));
  if (current <= 3) [2, 3, 4].forEach((n) => n <= total && keep.add(n));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((n) => n >= 1 && keep.add(n));
  const out: Array<number | '…'> = [];
  let last = 0;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - last === 2) out.push(n - 1);
    else if (n - last > 2) out.push('…');
    out.push(n);
    last = n;
  }
  return out;
}
