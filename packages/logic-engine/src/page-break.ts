import type { Page, SurveyDefinition } from '@zapx/survey-schema';

/**
 * Page breaks in the builder (Kunal, 2026-12-17). A page is one screen; a page break between two
 * questions moves the questions after it to a new page, and removing a page break joins a page to the
 * page before it again. Loops and randomized blocks that list the pages are kept in step.
 */

/** A page ID not used yet in the survey (P1, P2… by position, then the next free number). */
export function freePageId(def: SurveyDefinition, from = def.pages.length + 1): string {
  const used = new Set(def.pages.map((p) => p.id.toLowerCase()));
  let n = from;
  while (used.has(`p${n}`)) n++;
  return `P${n}`;
}

/**
 * Puts a page break after question `qi` of page `pi`: the questions after it move to a new page right
 * after this one. The new page has the same display condition, and joins the same loops and blocks.
 * Returns the definition unchanged when the question is already the last one on its page.
 */
export function insertPageBreak(def: SurveyDefinition, pi: number, qi: number): SurveyDefinition {
  const page = def.pages[pi];
  if (!page || qi < 0 || qi >= page.questions.length - 1) return def;
  const id = freePageId(def, pi + 2);
  const first: Page = { ...page, questions: page.questions.slice(0, qi + 1) };
  const second: Page = {
    id,
    ...(page.condition ? { condition: page.condition } : {}),
    questions: page.questions.slice(qi + 1),
  };
  const after = (ids: string[]) => ids.flatMap((x) => (x === page.id ? [x, id] : [x]));
  return {
    ...def,
    pages: [...def.pages.slice(0, pi), first, second, ...def.pages.slice(pi + 1)],
    ...(def.loops ? { loops: def.loops.map((l) => ({ ...l, pages: after(l.pages) })) } : {}),
    ...(def.blocks ? { blocks: def.blocks.map((b) => ({ ...b, pages: after(b.pages) })) } : {}),
  };
}

/** What removing the page break before a page changes, for the builder to tell the user. */
export interface MergeResult {
  def: SurveyDefinition;
  /** Randomized blocks left with fewer than 2 pages and so removed. */
  removedBlocks: string[];
  /** Why the page break cannot be removed (the definition is then unchanged). */
  blocked?: string;
}

/**
 * Removes the page break before page `pi`: its questions join the end of the page before it and the page
 * goes. A display condition of the removed page moves onto each of its questions (combined with the
 * question's own), so the same questions are still asked. Its title, description and picture are kept
 * only when the page before has none.
 */
export function removePageBreak(def: SurveyDefinition, pi: number): MergeResult {
  const prev = def.pages[pi - 1];
  const page = def.pages[pi];
  if (!prev || !page) return { def, removedBlocks: [] };
  // Joining a looped (or randomized) page to one outside that loop (block) would change who sees what.
  for (const l of def.loops ?? [])
    if (l.pages.includes(page.id) !== l.pages.includes(prev.id))
      return { def, removedBlocks: [], blocked: `Page ${pi + 1} and the page before it are not in the same loop (${l.id}).` };
  for (const b of def.blocks ?? [])
    if (b.pages.includes(page.id) !== b.pages.includes(prev.id))
      return { def, removedBlocks: [], blocked: `Page ${pi + 1} and the page before it are not in the same randomized block (${b.id}).` };
  // The condition of the page before already applies to the whole merged page; only add what differs.
  const extra = page.condition && page.condition !== prev.condition ? page.condition : undefined;
  const moved = page.questions.map((q) =>
    extra ? { ...q, condition: q.condition ? `(${extra}) and (${q.condition})` : extra } : q,
  ) as Page['questions'];
  const merged: Page = {
    ...prev,
    ...(prev.title || !page.title ? {} : { title: page.title }),
    ...(prev.description || !page.description ? {} : { description: page.description }),
    ...(prev.image || !page.image ? {} : { image: page.image }),
    questions: [...prev.questions, ...moved],
  };
  const drop = (ids: string[]) => {
    const out: string[] = [];
    for (const x of ids) {
      const y = x === page.id ? prev.id : x;
      if (!out.includes(y)) out.push(y);
    }
    return out;
  };
  const removedBlocks: string[] = [];
  const blocks = def.blocks?.flatMap((b) => {
    const pages = drop(b.pages);
    if (pages.length < 2) {
      removedBlocks.push(b.id);
      return [];
    }
    return [{ ...b, pages, ...(b.pick && b.pick > pages.length ? { pick: pages.length } : {}) }];
  });
  return {
    def: {
      ...def,
      pages: [...def.pages.slice(0, pi - 1), merged, ...def.pages.slice(pi + 1)],
      ...(def.loops ? { loops: def.loops.map((l) => ({ ...l, pages: drop(l.pages) })) } : {}),
      ...(blocks ? { blocks } : {}),
    },
    removedBlocks,
  };
}
