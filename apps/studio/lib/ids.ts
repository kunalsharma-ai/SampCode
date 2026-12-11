/**
 * Studio feedback V2: IDs that people type ("Page 1", "Q 5") are made safe as they type, so a draft
 * never fails to save because of a space. Page IDs allow letters, digits, _ and -; variable names
 * must start with a letter and allow letters, digits and _.
 */
import { PAGE_ID_RULE, repairIds, toPageId, type SurveyDefinition } from '@zapx/survey-schema';

export { PAGE_ID_RULE, toPageId };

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
 * Gives every page (and block, grid row) with an ID the rules don't allow (from an import, the JSON
 * view or an older draft) a safe, unique one, and updates loops and blocks that name it. The API does
 * the same on every save, so this only keeps the editor in step. Returns null when all are fine.
 */
export function fixPageIds(def: SurveyDefinition): SurveyDefinition | null {
  const fixed = repairIds(def);
  return fixed === def ? null : fixed;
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
