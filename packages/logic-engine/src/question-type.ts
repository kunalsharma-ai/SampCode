/**
 * Change a question's type after it was created (Kunal, 2026-12-31): e.g. a question added as Single
 * choice by mistake becomes Multiple choice without retyping it.
 *
 * Only types whose answers are close enough to carry the question over are offered:
 * - answer lists: Single choice, Multiple choice, Ranking and Constant sum (they all have options);
 * - Open text and Numeric (a typed answer);
 * - Numeric and Rating scale (a number between a minimum and a maximum).
 *
 * Text, variable name, help text, HTML, media, display condition, validations, "required" and the
 * answer options with their codes always stay. Settings the new type does not have are removed, and
 * the plan lists them (and logic elsewhere that needs a look) so the studio can ask before applying.
 */
import { catalogTypeOf, type Question, type QuestionType, type SurveyDefinition } from '@zapx/survey-schema';
import { analyzeSurvey } from './analyze.js';
import { parse, references } from './expression.js';

/** The types each type can be changed into, in the order the studio lists them. */
const FAMILY: Partial<Record<QuestionType, QuestionType[]>> = {
  single: ['multi', 'ranking', 'sum'],
  multi: ['single', 'ranking', 'sum'],
  ranking: ['single', 'multi', 'sum'],
  sum: ['single', 'multi', 'ranking'],
  open: ['numeric'],
  numeric: ['open', 'scale'],
  scale: ['numeric'],
};

/** Changes whose stored answers mean the same in logic: `selected(Q, 2)` and `Q == 2` work for both. */
const SAME_LOGIC = new Set(['single>multi', 'multi>single', 'numeric>scale', 'scale>numeric']);

/** Question types that carry their options forward to later questions (carry forward / loops). */
const LIST_SOURCES = new Set<QuestionType>(['single', 'multi', 'ranking']);

/** The library entry used for the new type when the question came from the library. */
const BASE_CATALOG: Partial<Record<QuestionType, string>> = {
  single: 'single',
  multi: 'multi',
  ranking: 'ranking',
  sum: 'constant-sum',
  open: 'open-ended',
  numeric: 'numeric-entry',
  scale: 'numeric-rating',
};

const isInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n);

/** Why `q` cannot become `to`, or undefined when it can. */
function blocker(q: Question, to: QuestionType): string | undefined {
  if (!FAMILY[q.type]?.includes(to)) return 'not a compatible type';
  if (to === 'ranking' || to === 'sum') {
    const n = 'options' in q && Array.isArray(q.options) ? q.options.length : 0;
    if (n < 2) return 'needs at least 2 answer options';
    if (n > 30) return 'allows at most 30 answer options';
  }
  if (q.type === 'open' && to === 'numeric' && q.format && q.format !== 'text') return `the answer box is set to ${q.format}`;
  if (q.type === 'numeric' && to === 'scale') {
    const min = q.min ?? 0;
    const max = q.max ?? 10;
    if (!isInt(min) || !isInt(max) || min < -10 || min > 10 || max < 1 || max > 20 || min >= max)
      return 'a rating scale needs whole numbers from -10…10 up to 1…20';
  }
  return undefined;
}

/** The types `q` can be changed into (only safe conversions; see the file comment). */
export function typeChangeTargets(q: Question): QuestionType[] {
  return (FAMILY[q.type] ?? []).filter((t) => !blocker(q, t));
}

export interface TypeChangePlan {
  /** The question as it will be. */
  question: Question;
  /** The whole survey with the question changed (and carry forward links to it removed when needed). */
  def: SurveyDefinition;
  /** Settings removed or changed, in plain words. Empty: nothing is lost. */
  changes: string[];
  /** Logic elsewhere that uses this question and should be checked (nothing is removed from it). */
  review: string[];
}

const NAMES: Record<string, string> = {
  single: 'Single choice',
  multi: 'Multiple choice',
  ranking: 'Ranking',
  sum: 'Constant sum',
  open: 'Open text',
  numeric: 'Numeric',
  scale: 'Rating scale',
};

/** Every expression in the survey that reads `id`, with a readable place. */
function expressionsUsing(def: SurveyDefinition, id: string): Array<{ where: string; expr: string }> {
  const out: Array<{ where: string; expr: string }> = [];
  const uses = (expr: string | undefined) => {
    if (!expr) return false;
    try {
      return references(parse(expr)).some((r) => r.name.toLowerCase() === id.toLowerCase());
    } catch {
      return new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(expr);
    }
  };
  for (const p of def.pages) {
    if (uses(p.condition)) out.push({ where: `Page ${p.id} display condition`, expr: p.condition! });
    for (const q of p.questions) {
      if (uses(q.condition)) out.push({ where: `${q.id} display condition`, expr: q.condition! });
      for (const v of 'validations' in q ? q.validations : []) if (uses(v.expr)) out.push({ where: `${q.id} validation`, expr: v.expr });
    }
  }
  for (const t of def.terminations ?? []) if (uses(t.condition)) out.push({ where: `Termination ${t.id}`, expr: t.condition });
  for (const qu of def.quotas ?? []) if (uses(qu.condition)) out.push({ where: `Quota ${qu.id}`, expr: qu.condition });
  for (const v of def.variables ?? []) if (uses(v.expr)) out.push({ where: `Variable ${v.id}`, expr: v.expr });
  return out;
}

/**
 * Work out what changing question `questionId` to `to` does. Throws when the change is not one of
 * {@link typeChangeTargets}.
 */
export function planTypeChange(def: SurveyDefinition, questionId: string, to: QuestionType): TypeChangePlan {
  const q = def.pages.flatMap((p) => p.questions).find((x) => x.id === questionId);
  if (!q) throw new Error(`No question ${questionId}`);
  const why = blocker(q, to);
  if (why || q.type === 'info') throw new Error(`${NAMES[q.type] ?? q.type} cannot become ${NAMES[to] ?? to}: ${why}`);

  const changes: string[] = [];
  // Everything every question has stays as it is.
  const base = {
    id: q.id,
    text: q.text,
    help: q.help,
    condition: q.condition,
    required: q.required,
    validations: q.validations,
    media: q.media,
    html: q.html,
    requiredMessage: q.requiredMessage,
  };
  const src = q as Record<string, unknown>;
  let next: Record<string, unknown>;

  if (q.type === 'single' || q.type === 'multi' || q.type === 'ranking' || q.type === 'sum') {
    let options = q.options;
    if (q.type === 'multi' && to !== 'multi' && options.some((o) => o.exclusive)) {
      const names = options.filter((o) => o.exclusive).map((o) => `"${o.label}"`);
      changes.push(
        `${names.join(', ')} no longer ${names.length > 1 ? 'clear' : 'clears'} the other answers (exclusive is for multiple choice only).`,
      );
      options = options.map(({ exclusive: _drop, ...o }) => o);
    }
    next = { ...base, type: to, options, randomize: q.randomize ?? false };
    const from = 'optionsFrom' in q ? q.optionsFrom : undefined;
    if (from) {
      if (to === 'sum') changes.push(`Carry forward from ${from.question} is removed (Constant sum always shows its own options).`);
      else next.optionsFrom = from;
    }
    const display = (src.display as string | undefined) ?? undefined;
    if (display && display !== 'list') {
      if (to === 'single' || to === 'multi') {
        if (to === 'multi' && display === 'search') {
          next.display = 'dropdown';
          changes.push('Searchable dropdown becomes a multi-select dropdown (multiple choice cannot search).');
        } else next.display = display;
      } else changes.push(`Display "${display}" is removed (${NAMES[to]} has one layout).`);
    }
    if (q.type === 'multi' && to !== 'multi') {
      if (q.minSelected !== undefined) changes.push(`Minimum answers (${q.minSelected}) is removed.`);
      if (q.maxSelected !== undefined) changes.push(`Maximum answers (${q.maxSelected}) is removed.`);
    }
    if (q.type === 'ranking' && q.rankCount !== undefined) changes.push(`"Rank only the top ${q.rankCount}" is removed.`);
    if (q.type === 'sum') changes.push(`The total to share (${q.total}${q.unit ? ` ${q.unit}` : ''}) is removed.`);
    if (to === 'sum') {
      next.total = 100;
      next.integer = true;
      changes.push('Respondents share a total of 100 across the options (change it below).');
    }
  } else if (q.type === 'open') {
    // to numeric
    next = { ...base, type: 'numeric', integer: true, display: 'input', placeholder: q.placeholder, dontKnow: q.dontKnow };
    const lost: string[] = [];
    if (q.multiline) lost.push('several lines');
    if (q.maxLength !== undefined && q.maxLength !== 2000) lost.push(`at most ${q.maxLength} characters`);
    if (q.minLength !== undefined) lost.push(`at least ${q.minLength} characters`);
    if (q.pattern) lost.push('the answer pattern');
    if (q.minDate || q.maxDate) lost.push('date limits');
    if (lost.length) changes.push(`Text settings are removed: ${lost.join(', ')}.`);
    changes.push('Only whole numbers are accepted (change it below).');
  } else if (q.type === 'numeric') {
    if (to === 'open') {
      next = { ...base, type: 'open', multiline: false, maxLength: 2000, placeholder: q.placeholder, dontKnow: q.dontKnow };
      const lost: string[] = [];
      if (q.min !== undefined) lost.push(`minimum ${q.min}`);
      if (q.max !== undefined) lost.push(`maximum ${q.max}`);
      if (q.unit) lost.push(`unit "${q.unit}"`);
      if (q.display === 'slider') lost.push('the slider');
      if (lost.length) changes.push(`Number settings are removed: ${lost.join(', ')}.`);
      changes.push('Answers are free text; numbers are no longer checked.');
    } else {
      // to scale
      next = {
        ...base,
        type: 'scale',
        min: q.min ?? 0,
        max: q.max ?? 10,
        minLabel: q.minLabel,
        maxLabel: q.maxLabel,
        nps: false,
        dontKnow: q.dontKnow,
      };
      if (q.min === undefined || q.max === undefined) changes.push(`The scale runs from ${next.min} to ${next.max} (change it below).`);
      const lost: string[] = [];
      if (q.unit) lost.push(`unit "${q.unit}"`);
      if (q.placeholder) lost.push('the placeholder');
      if (q.display === 'slider') lost.push('the slider (a row of buttons instead)');
      if (q.step !== undefined) lost.push(`step ${q.step}`);
      if (lost.length) changes.push(`Removed: ${lost.join(', ')}.`);
    }
  } else {
    // scale to numeric
    const s = q as Extract<Question, { type: 'scale' }>;
    next = {
      ...base,
      type: 'numeric',
      min: s.min,
      max: s.max,
      integer: true,
      display: 'input',
      minLabel: s.minLabel,
      maxLabel: s.maxLabel,
      dontKnow: s.dontKnow,
    };
    if (s.nps) changes.push('NPS reporting (promoters, passives, detractors) is removed.');
    if (s.display && s.display !== 'buttons') changes.push(`The ${s.display} look is removed (a number box instead).`);
  }

  // The library label follows the new type: keep it when that entry builds the new type, else use the plain one.
  if (q.catalogType) {
    const entry = catalogTypeOf(q.catalogType);
    const built = entry?.build(q.id);
    if (built?.length === 1 && built[0]!.type === to) next.catalogType = q.catalogType;
    else if (next.display === 'dropdown' && (to === 'single' || to === 'multi'))
      next.catalogType = to === 'single' ? 'dropdown' : 'multi-dropdown';
    else next.catalogType = BASE_CATALOG[to];
  }

  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  const question = next as Question;

  // Carry forward from this question only works from answer lists that are chosen.
  const pages = def.pages.map((p) => ({
    ...p,
    questions: p.questions.map((x) => {
      if (x.id === q.id) return question;
      const link = 'optionsFrom' in x ? x.optionsFrom : undefined;
      if (link && link.question === q.id && !LIST_SOURCES.has(to)) {
        changes.push(`${x.id} no longer carries forward answers from ${q.id}; it shows all its options.`);
        const { optionsFrom: _drop, ...rest } = x as Record<string, unknown>;
        return rest as Question;
      }
      return x;
    }),
  }));
  const nextDef: SurveyDefinition = { ...def, pages };

  const review: string[] = [];
  if (!SAME_LOGIC.has(`${q.type}>${to}`)) {
    for (const u of expressionsUsing(def, q.id).filter((u) => !u.where.startsWith(`${q.id} `)))
      review.push(`${u.where} uses ${q.id}: ${u.expr}`);
    for (const r of def.recodes ?? [])
      if (r.source.toLowerCase() === q.id.toLowerCase()) review.push(`Recode ${r.id} groups the answers of ${q.id}.`);
  }
  // New problems the logic check finds after the change (a loop over this list, an option code in logic…).
  const key = (i: { code: string; location: string; message: string }) => `${i.code}|${i.location}|${i.message}`;
  try {
    const before = new Set(analyzeSurvey(def).issues.map(key));
    for (const i of analyzeSurvey(nextDef).issues) {
      if (before.has(key(i)) || i.code === 'MULTI_EQUALITY') continue;
      review.push(`${i.severity === 'error' ? 'Error' : 'Warning'}: ${i.message}`);
    }
  } catch {
    // A half-written survey the check cannot read: the list above still applies.
  }
  return { question, def: nextDef, changes, review: [...new Set(review)] };
}

/** Plain name of a question type that can be changed into another, for menus. */
export function typeChangeName(t: QuestionType): string {
  return NAMES[t] ?? t;
}
