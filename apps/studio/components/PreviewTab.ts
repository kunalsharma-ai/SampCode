/**
 * Full-page question preview in its own browser tab (client feedback 2026-11). The editor keeps the
 * unsaved draft in this browser's storage, and the preview tab (/surveys/:id/preview) follows it as
 * it changes. Nothing leaves the browser.
 */
import { parseSurveyDefinition, type Question, type SurveyDefinition } from '@zapx/survey-schema';
import { fixPageIds } from '@/lib/ids';

export const previewKey = (surveyId: string) => `sampcode-preview:${surveyId}`;

export function syncPreviewTab(surveyId: string, def: SurveyDefinition) {
  try {
    localStorage.setItem(previewKey(surveyId), JSON.stringify({ def, at: Date.now() }));
  } catch {
    // Storage full or blocked: the preview tab falls back to the saved draft.
  }
}

/**
 * Opens the preview tab. `mode` 'survey' (Kunal, 2027-01-02) runs the whole survey from the start and
 * keeps `questionId` only for the tab's "This question only" switch; 'question' shows that question alone.
 */
export function openPreviewTab(surveyId: string, def: SurveyDefinition, questionId?: string, mode: 'survey' | 'question' = 'question') {
  syncPreviewTab(surveyId, def);
  const qs = new URLSearchParams();
  if (questionId) qs.set('q', questionId);
  if (questionId && mode === 'survey') qs.set('mode', 'survey');
  const query = qs.toString();
  const url = `/surveys/${encodeURIComponent(surveyId)}/preview${query ? `?${query}` : ''}`;
  window.open(url, '_blank', 'noopener');
}

export function readPreviewDraft(surveyId: string): SurveyDefinition | null {
  try {
    const raw = localStorage.getItem(previewKey(surveyId));
    return raw ? ((JSON.parse(raw) as { def: SurveyDefinition }).def ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * A survey with only this question, so it can be tried on its own: its condition is dropped, a
 * dynamic answer list shows all its answers, and validations that use other questions are left out.
 */
export function questionOnly(def: SurveyDefinition, qid: string): SurveyDefinition | null {
  const q = def.pages.flatMap((p) => p.questions).find((x) => x.id === qid);
  if (!q) return null;
  const KEYWORDS = new Set(['and', 'or', 'not', 'in', 'true', 'false', 'null']);
  /** Names in the rule other than this question (quoted text and function names don't count). */
  const usesOthers = (expr: string) =>
    [...expr.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '""').matchAll(/([A-Za-z_][A-Za-z0-9_]*)(?:\.[A-Za-z0-9_]+)?(\s*\()?/g)].some(
      (m) => !m[2] && !KEYWORDS.has(m[1]!) && m[1] !== q.id,
    );
  const single = (
    q.type === 'info'
      ? { ...q, condition: undefined }
      : { ...q, condition: undefined, validations: q.validations.filter((v) => !usesOthers(v.expr)) }
  ) as Question;
  if ('optionsFrom' in single) delete (single as { optionsFrom?: unknown }).optionsFrom;
  return {
    ...def,
    welcome: undefined,
    intro: undefined,
    pages: [{ id: 'P1', questions: [single] }],
    terminations: [],
    quotas: [],
    loops: [],
    blocks: [],
    variables: [],
    recodes: [],
    cleaning: [],
    settings: { ...def.settings, showProgress: false },
  };
}

/**
 * Studio feedback V2 ("question preview is not working"): one mistake anywhere in the draft (a page
 * ID with a space, say) used to stop every preview. Page IDs are fixed for the preview, and a single
 * question is checked on its own, so it previews whatever state the rest of the survey is in.
 */
export function previewable(raw: unknown, qid: string | null): { def: SurveyDefinition | null; problem: string | null } {
  const draft = raw as SurveyDefinition;
  const fixed = draft && Array.isArray(draft.pages) ? (fixPageIds(draft) ?? draft) : draft;
  if (qid && fixed && Array.isArray(fixed.pages)) {
    const one = questionOnly(fixed, qid);
    if (!one) return { def: null, problem: `Question ${qid} is no longer in the survey.` };
    const parsed = parseSurveyDefinition(one);
    if (parsed.ok) return { def: parsed.definition, problem: null };
    return { def: null, problem: `Question ${qid} is not complete yet: ${parsed.issues[0]?.message ?? 'check it in the editor'}.` };
  }
  const parsed = parseSurveyDefinition(fixed);
  if (parsed.ok) return { def: parsed.definition, problem: null };
  return { def: null, problem: `The survey has errors, so it can't be previewed yet: ${parsed.issues[0]?.message ?? ''}` };
}
