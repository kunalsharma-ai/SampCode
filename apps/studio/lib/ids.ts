/**
 * Studio feedback V2: IDs that people type ("Page 1", "Q 5") are made safe as they type, so a draft
 * never fails to save because of a space. Page IDs allow letters, digits, _ and -; variable names
 * must start with a letter and allow letters, digits and _.
 */
import type { SurveyDefinition } from '@zapx/survey-schema';

export const PAGE_ID_RULE = /^[A-Za-z0-9_-]{1,64}$/;

/** "Page 1 – intro" -> "Page_1_intro". Keeps what the person typed as far as the rules allow. */
export function toPageId(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 64);
}

/** "q 5a" -> "q_5a"; a leading digit gets a Q in front ("5" -> "Q5"). */
export function toVariableName(text: string): string {
  const base = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9_]/g, '');
  return (/^[0-9_]/.test(base) ? `Q${base}` : base).slice(0, 64);
}

/**
 * Gives every page with an ID the rules don't allow (from an import, the JSON view or an older
 * draft) a safe, unique one, and updates loops and blocks that name it. Returns null when all are fine.
 */
export function fixPageIds(def: SurveyDefinition): SurveyDefinition | null {
  const used = new Set(def.pages.filter((p) => PAGE_ID_RULE.test(p.id)).map((p) => p.id.toLowerCase()));
  const renamed = new Map<string, string>();
  const pages = def.pages.map((p, i) => {
    if (PAGE_ID_RULE.test(p.id)) return p;
    let id = toPageId(p.id) || `P${i + 1}`;
    for (let n = 2; used.has(id.toLowerCase()); n++) id = `${toPageId(p.id) || 'P'}_${n}`.slice(0, 64);
    used.add(id.toLowerCase());
    renamed.set(p.id, id);
    return { ...p, id };
  });
  if (!renamed.size) return null;
  const map = (ids: string[]) => ids.map((x) => renamed.get(x) ?? x);
  return {
    ...def,
    pages,
    loops: (def.loops ?? []).map((l) => ({ ...l, pages: map(l.pages) })),
    blocks: (def.blocks ?? []).map((b) => ({ ...b, pages: map(b.pages) })),
  };
}

/** "pages.0.questions.2.text" -> "Page 1 › question 3 › text", for error lists. */
export function friendlyPath(path: string): string {
  if (!path) return path;
  const parts = path.split('.');
  const out: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i]!;
    const n = parts[i + 1];
    const idx = n !== undefined && /^\d+$/.test(n) ? Number(n) + 1 : null;
    if (k === 'pages' && idx) {
      out.push(`Page ${idx}`);
      i++;
    } else if (k === 'questions' && idx) {
      out.push(`question ${idx}`);
      i++;
    } else if (k === 'options' && idx) {
      out.push(`answer ${idx}`);
      i++;
    } else if (k === 'id' && out.length && out[out.length - 1]!.startsWith('Page')) out.push('Page ID');
    else if (k === 'id' && out.length && out[out.length - 1]!.startsWith('question')) out.push('variable name');
    else out.push(idx ? `${k} ${idx}` : k);
    if (idx && !['pages', 'questions', 'options'].includes(k)) i++;
  }
  return out.join(' › ');
}
