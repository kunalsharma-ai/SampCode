/**
 * Internal IDs (page IDs, block IDs, grid row IDs) have strict rules because they end up in data
 * exports, URLs and logic. People never need to see those rules: an ID that breaks them (typed with
 * a space or punctuation, copied from a page title, written by an import, a template, the AI or the
 * JSON view) is made safe silently before the definition is validated. Text people read (titles,
 * welcome text, question text, labels) is never touched and may hold any character.
 */

export const PAGE_ID_RULE = /^[A-Za-z0-9_-]{1,64}$/;
export const GRID_ROW_ID_RULE = /^[A-Za-z0-9_]{1,32}$/;

/**
 * "Page 1 intro" -> "Page_1_intro", as the person types (a trailing space becomes a trailing _ so the
 * next word can follow). Keeps what the person typed as far as the rules allow.
 */
export function toPageId(text: string): string {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64);
}

/** For a finished ID: "  Page 1 – intro. " -> "Page_1_intro" (no doubled or edge underscores). */
function cleanId(text: string, max: number): string {
  return toPageId(String(text ?? '').trim())
    .replace(/_{2,}/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, max);
}

function toRowId(text: string): string {
  return cleanId(text, 64).replace(/-/g, '_').slice(0, 32);
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Picks a unique safe ID: the cleaned text, else the fallback, with _2, _3… added on a clash. */
function unique(clean: string, fallback: string, used: Set<string>, max: number): string {
  const base = clean || fallback;
  let id = base;
  for (let n = 2; used.has(id.toLowerCase()); n++) {
    const suffix = `_${n}`;
    id = base.slice(0, max - suffix.length) + suffix;
  }
  used.add(id.toLowerCase());
  return id;
}

/**
 * Returns a copy of an (untrusted) survey definition with every page ID, block ID and grid row ID
 * that breaks the rules replaced by a safe, unique one, and loops and blocks pointing at the new page
 * IDs. Valid IDs are kept as they are. Anything that is not shaped like a survey is returned as is,
 * so validation still reports it. Returns the same object when nothing needed fixing.
 */
export function repairIds<T>(input: T): T {
  if (!isObj(input) || !Array.isArray(input.pages)) return input;
  let changed = false;
  const pagesIn = input.pages as unknown[];

  const usedPages = new Set(
    pagesIn
      .filter((p) => isObj(p) && typeof p.id === 'string' && PAGE_ID_RULE.test(p.id))
      .map((p) => ((p as Obj).id as string).toLowerCase()),
  );
  const renamed = new Map<string, string>();
  const pages = pagesIn.map((p, i) => {
    if (!isObj(p)) return p;
    let page = p;
    if (!(typeof p.id === 'string' && PAGE_ID_RULE.test(p.id))) {
      const raw = typeof p.id === 'string' ? p.id : '';
      const id = unique(cleanId(raw, 64), `P${i + 1}`, usedPages, 64);
      if (raw) renamed.set(raw, id);
      page = { ...p, id };
      changed = true;
    }
    if (Array.isArray(page.questions)) {
      let qChanged = false;
      const questions = (page.questions as unknown[]).map((q) => {
        if (!isObj(q) || !Array.isArray(q.rows)) return q;
        const rowsIn = q.rows as unknown[];
        const used = new Set(
          rowsIn
            .filter((r) => isObj(r) && typeof r.id === 'string' && GRID_ROW_ID_RULE.test(r.id))
            .map((r) => ((r as Obj).id as string).toLowerCase()),
        );
        let rChanged = false;
        const rows = rowsIn.map((r, j) => {
          if (!isObj(r) || (typeof r.id === 'string' && GRID_ROW_ID_RULE.test(r.id))) return r;
          rChanged = true;
          return { ...r, id: unique(toRowId(typeof r.id === 'string' ? r.id : ''), `r${j + 1}`, used, 32) };
        });
        if (!rChanged) return q;
        qChanged = true;
        return { ...q, rows };
      });
      if (qChanged) {
        page = { ...page, questions };
        changed = true;
      }
    }
    return page;
  });

  const mapPages = (list: unknown) =>
    Array.isArray(list)
      ? list.map((x) => (typeof x === 'string' ? (renamed.get(x) ?? (PAGE_ID_RULE.test(x) ? x : cleanId(x, 64) || x)) : x))
      : list;
  const fixList = (key: 'loops' | 'blocks') => {
    const list = input[key];
    if (!Array.isArray(list)) return list;
    const usedBlocks = new Set(
      key === 'blocks'
        ? list
            .filter((b) => isObj(b) && typeof b.id === 'string' && PAGE_ID_RULE.test(b.id))
            .map((b) => ((b as Obj).id as string).toLowerCase())
        : [],
    );
    return list.map((item, i) => {
      if (!isObj(item)) return item;
      const pagesOut = mapPages(item.pages);
      const pagesSame = JSON.stringify(pagesOut) === JSON.stringify(item.pages);
      let id = item.id;
      if (key === 'blocks' && !(typeof id === 'string' && PAGE_ID_RULE.test(id))) {
        id = unique(cleanId(typeof id === 'string' ? id : '', 64), `B${i + 1}`, usedBlocks, 64);
      }
      if (pagesSame && id === item.id) return item;
      changed = true;
      return { ...item, id, pages: pagesOut };
    });
  };
  const loops = fixList('loops');
  const blocks = fixList('blocks');

  if (!changed) return input;
  const out: Obj = { ...input, pages };
  if (loops !== undefined) out.loops = loops;
  if (blocks !== undefined) out.blocks = blocks;
  return out as T;
}
