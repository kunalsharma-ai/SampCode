/**
 * Survey JSON written by other tools (Kunal 2027-01-01). AI chat tools and other survey platforms describe the same
 * things SampCode has with other words: a question `type` of "text", termination rules with a `conditions` list of
 * `{ questionId, operator, value }` objects and a `message`, a top-level `skipLogic` list, answer options with
 * `disqualify: true`. Before validation these are rewritten into SampCode's own form, so such files import with
 * their screening, terminations and branching intact instead of failing (or, worse, losing the logic silently).
 *
 * Rules:
 * - Only shapes that have one clear meaning are rewritten, and never over a SampCode field that is already there.
 * - Logic that cannot be read is reported as a problem with its place in the file, never dropped.
 * - Every rewrite is listed in `notes`, so the person can see what changed.
 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface CompatProblem {
  path: string;
  message: string;
}

export interface CompatResult {
  value: unknown;
  notes: string[];
  problems: CompatProblem[];
}

/** Question types other tools use, and the SampCode type with the same meaning. */
const TYPE_ALIASES: Record<string, { type: string; multiline?: boolean; rating?: boolean; nps?: boolean; yesNo?: boolean }> = {
  // Issue #257: rating, NPS and yes/no questions as AI tools write them.
  rating: { type: 'scale', rating: true },
  rating_scale: { type: 'scale', rating: true },
  ratingscale: { type: 'scale', rating: true },
  star: { type: 'scale', rating: true },
  stars: { type: 'scale', rating: true },
  star_rating: { type: 'scale', rating: true },
  starrating: { type: 'scale', rating: true },
  likert: { type: 'scale', rating: true },
  likert_scale: { type: 'scale', rating: true },
  likertscale: { type: 'scale', rating: true },
  linear_scale: { type: 'scale' },
  linearscale: { type: 'scale' },
  opinion_scale: { type: 'scale' },
  opinionscale: { type: 'scale' },
  nps: { type: 'scale', nps: true },
  net_promoter: { type: 'scale', nps: true },
  net_promoter_score: { type: 'scale', nps: true },
  netpromoterscore: { type: 'scale', nps: true },
  yes_no: { type: 'single', yesNo: true },
  yesno: { type: 'single', yesNo: true },
  boolean: { type: 'single', yesNo: true },
  text: { type: 'open' },
  short_text: { type: 'open' },
  shorttext: { type: 'open' },
  text_input: { type: 'open' },
  textinput: { type: 'open' },
  string: { type: 'open' },
  open_ended: { type: 'open' },
  openended: { type: 'open' },
  open_text: { type: 'open' },
  opentext: { type: 'open' },
  textarea: { type: 'open', multiline: true },
  long_text: { type: 'open', multiline: true },
  longtext: { type: 'open', multiline: true },
  paragraph: { type: 'open', multiline: true },
  essay: { type: 'open', multiline: true },
  comment: { type: 'open', multiline: true },
  number: { type: 'numeric' },
  integer: { type: 'numeric' },
  decimal: { type: 'numeric' },
  radio: { type: 'single' },
  single_choice: { type: 'single' },
  singlechoice: { type: 'single' },
  single_select: { type: 'single' },
  singleselect: { type: 'single' },
  dropdown: { type: 'single' },
  checkbox: { type: 'multi' },
  checkboxes: { type: 'multi' },
  multi_select: { type: 'multi' },
  multiselect: { type: 'multi' },
  multiple_select: { type: 'multi' },
  multi_choice: { type: 'multi' },
  matrix: { type: 'grid' },
  rank: { type: 'ranking' },
  constant_sum: { type: 'sum' },
  statement: { type: 'info' },
  description: { type: 'info' },
  instruction: { type: 'info' },
  instructions: { type: 'info' },
  note: { type: 'info' },
  display: { type: 'info' },
};

const CHOICE_TYPES = new Set(['single', 'multi', 'ranking', 'hotspot']);

const POSITIVE = new Set([
  'equals',
  'equal',
  'eq',
  'is',
  '==',
  '=',
  '===',
  'selected',
  'is_selected',
  'contains',
  'includes',
  'include',
  'in',
  'any_of',
  'anyof',
  'one_of',
  'oneof',
  'is_any_of',
  'is_one_of',
  'includes_any',
  'contains_any',
  'matches',
]);
const NEGATIVE = new Set([
  'not_equals',
  'not_equal',
  'notequals',
  'neq',
  'ne',
  '!=',
  '!==',
  '<>',
  'is_not',
  'isnot',
  'not_selected',
  'is_not_selected',
  'not_contains',
  'does_not_contain',
  'doesnt_contain',
  'not_includes',
  'excludes',
  'not_in',
  'notin',
  'none_of',
  'noneof',
  'is_none_of',
  'is_not_any_of',
]);
const COMPARE: Record<string, string> = {
  greater_than: '>',
  greaterthan: '>',
  gt: '>',
  '>': '>',
  more_than: '>',
  above: '>',
  greater_than_or_equal: '>=',
  greater_than_or_equal_to: '>=',
  greater_or_equal: '>=',
  gte: '>=',
  ge: '>=',
  '>=': '>=',
  at_least: '>=',
  min: '>=',
  less_than: '<',
  lessthan: '<',
  lt: '<',
  '<': '<',
  below: '<',
  under: '<',
  less_than_or_equal: '<=',
  less_than_or_equal_to: '<=',
  less_or_equal: '<=',
  lte: '<=',
  le: '<=',
  '<=': '<=',
  at_most: '<=',
  max: '<=',
};
const ANSWERED = new Set(['answered', 'is_answered', 'not_empty', 'is_not_empty', 'notempty', 'exists', 'has_answer']);
const NOT_ANSWERED = new Set(['not_answered', 'is_not_answered', 'empty', 'is_empty', 'isempty', 'not_exists', 'no_answer']);
const BETWEEN = new Set(['between', 'in_range', 'range']);
const NOT_BETWEEN = new Set(['not_between', 'outside', 'not_in_range']);

/** Keys other tools use for the pieces of one condition. */
const Q_KEYS = ['questionId', 'question_id', 'questionID', 'question', 'qid', 'variable', 'var', 'field', 'source', 'sourceQuestionId'];
const OP_KEYS = ['operator', 'op', 'comparison', 'comparator', 'condition', 'type'];
const VALUE_KEYS = ['value', 'values', 'answer', 'answers', 'code', 'codes', 'optionCode', 'optionCodes', 'option', 'options', 'equals'];
const LIST_KEYS = ['conditions', 'rules', 'criteria', 'all', 'any', 'and', 'or'];
const LOGIC_KEYS = ['logic', 'logicType', 'logic_type', 'match', 'combinator', 'conditionLogic', 'condition_logic', 'join', 'operator'];

const norm = (s: unknown) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

function firstKey(o: Obj, keys: string[]): string | undefined {
  return keys.find((k) => o[k] !== undefined && o[k] !== null);
}

interface QInfo {
  type: string;
  options: Obj[];
  page: number;
  index: number;
}

/** Brackets around an expression whose top level is `or`, before it is joined with `and` or negated. */
function wrap(expr: string): string {
  return /\s(or)\s/i.test(expr) ? `(${expr})` : expr;
}

function andJoin(a: string | undefined, b: string): string {
  const own = a?.trim();
  if (!own) return b;
  if (own === b) return own;
  return `${wrap(own)} and ${wrap(b)}`;
}

function negate(expr: string): string {
  return /^selected\([^()]*\)$/.test(expr) ? `not ${expr}` : `not (${expr})`;
}

function literal(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  return JSON.stringify(String(v));
}

class Converter {
  notes = new Set<string>();
  problems: CompatProblem[] = [];
  questions = new Map<string, QInfo>();

  constructor(pages: unknown[]) {
    pages.forEach((p, pi) => {
      if (!isObj(p) || !Array.isArray(p.questions)) return;
      p.questions.forEach((q, qi) => {
        if (!isObj(q) || typeof q.id !== 'string') return;
        this.questions.set(q.id, {
          type: typeof q.type === 'string' ? (TYPE_ALIASES[norm(q.type)]?.type ?? q.type) : '',
          options: Array.isArray(q.options) ? q.options.filter(isObj) : [],
          page: pi,
          index: qi,
        });
      });
    });
  }

  problem(path: string, message: string) {
    this.problems.push({ path, message });
  }

  /** The answer code for a value: a number, a numeric string, or an answer label of the question. */
  code(q: QInfo | undefined, qid: string, v: unknown, path: string): number | string | null {
    if (typeof v === 'number') return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (isObj(v)) return this.code(q, qid, v.code ?? v.value ?? v.label ?? v.text, path);
    const s = String(v ?? '').trim();
    if (s !== '' && Number.isFinite(Number(s))) return Number(s);
    if (q && CHOICE_TYPES.has(q.type)) {
      const hit = q.options.find((o) => norm(o.label ?? o.text) === norm(s) || norm(o.value) === norm(s));
      if (hit) {
        const c = hit.code ?? hit.value;
        if (typeof c === 'number') return c;
        if (typeof c === 'string' && Number.isFinite(Number(c))) return Number(c);
      }
      this.problem(path, `"${s}" is not an answer of ${qid}. Use the answer's code (a number) or its exact label.`);
      return null;
    }
    return s;
  }

  /** One `{ questionId, operator, value }` condition (or a nested group) as a SampCode expression. */
  one(c: unknown, path: string): string | null {
    if (typeof c === 'string') return c.trim() || null;
    if (!isObj(c)) {
      this.problem(path, 'A condition must be text such as "selected(S1, 3)" or an object with questionId, operator and value.');
      return null;
    }
    if (typeof c.expression === 'string' && c.expression.trim()) return c.expression.trim();
    const listKey = firstKey(c, LIST_KEYS);
    if (listKey && Array.isArray(c[listKey]) && !firstKey(c, Q_KEYS)) return this.group(c, path);
    const qKey = firstKey(c, Q_KEYS);
    const qid = qKey ? String(c[qKey]).trim() : '';
    if (!qid) {
      this.problem(path, 'This condition does not say which question it is about (add "questionId").');
      return null;
    }
    const [base, member] = qid.split('.', 2) as [string, string | undefined];
    const q = this.questions.get(base);
    const opKey = OP_KEYS.find((k) => typeof c[k] === 'string');
    const op = opKey ? norm(c[opKey]) : 'equals';
    const vKey = firstKey(c, VALUE_KEYS);
    const raw = vKey ? c[vKey] : undefined;
    const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
    const ref = member ? `${base}.${member}` : base;
    if (ANSWERED.has(op)) return `answered(${base})`;
    if (NOT_ANSWERED.has(op)) return `not answered(${base})`;
    const vpath = `${path}.${vKey ?? 'value'}`;
    if (BETWEEN.has(op) || NOT_BETWEEN.has(op)) {
      const lo = list[0] ?? c.min;
      const hi = list[1] ?? c.max;
      if (lo === undefined || hi === undefined) {
        this.problem(vpath, 'A "between" condition needs two values, e.g. [18, 65].');
        return null;
      }
      const e = `${ref} >= ${literal(lo)} and ${ref} <= ${literal(hi)}`;
      return NOT_BETWEEN.has(op) ? `not (${e})` : e;
    }
    if (COMPARE[op]) {
      if (list.length !== 1) {
        this.problem(vpath, `"${String(c[opKey!])}" needs exactly one value.`);
        return null;
      }
      return `${ref} ${COMPARE[op]} ${literal(list[0])}`;
    }
    const positive = POSITIVE.has(op);
    if (!positive && !NEGATIVE.has(op)) {
      this.problem(`${path}.${opKey ?? 'operator'}`, `The operator "${String(opKey ? c[opKey] : '')}" is not known.`);
      return null;
    }
    if (!list.length) {
      this.problem(vpath, 'This condition has no value to compare with.');
      return null;
    }
    const codes = list.map((v, i) => this.code(q, base, v, Array.isArray(raw) ? `${vpath}.${i}` : vpath));
    if (codes.some((x) => x === null)) return null;
    if (!member && q && CHOICE_TYPES.has(q.type) && codes.every((x) => typeof x === 'number')) {
      const sorted = [...new Set(codes as number[])].sort((a, b) => a - b);
      const e = `selected(${base}, ${sorted.join(', ')})`;
      return positive ? e : `not ${e}`;
    }
    const e = codes.length === 1 ? `${ref} == ${literal(codes[0])}` : `${ref} in [${codes.map(literal).join(', ')}]`;
    return positive ? e : `not (${e})`;
  }

  /** A list of conditions joined with the rule's `logic` ("and"/"all" or "or"/"any"). */
  group(o: Obj, path: string): string | null {
    const listKey = firstKey(o, LIST_KEYS)!;
    const items = o[listKey] as unknown[];
    let logic: 'and' | 'or' = listKey === 'any' || listKey === 'or' ? 'or' : 'and';
    let explicit = listKey === 'any' || listKey === 'or' || listKey === 'all' || listKey === 'and';
    const lk = LOGIC_KEYS.find((k) => typeof o[k] === 'string' && ['and', 'all', 'or', 'any', 'every', 'some'].includes(norm(o[k])));
    if (lk) {
      logic = ['or', 'any', 'some'].includes(norm(o[lk])) ? 'or' : 'and';
      explicit = true;
    }
    const parts = items.map((c, i) => this.one(c, `${path}.${listKey}.${i}`));
    if (parts.some((p) => p === null)) return null;
    if (!parts.length) {
      this.problem(`${path}.${listKey}`, 'The list of conditions is empty.');
      return null;
    }
    // "S1 equals 3" and "S1 equals 4" in one list can never both be true: the list means either of them.
    if (!explicit && logic === 'and' && parts.length > 1 && this.sameQuestionEquals(items)) {
      logic = 'or';
      this.notes.add('Condition lists that compare one question with different answers were read as "any of them".');
    }
    const ps = parts as string[];
    // "selected(S1, 4) or selected(S1, 5)" is written as "selected(S1, 4, 5)", as the Build tab writes it.
    const sel = ps.map((p) => /^selected\(([A-Za-z][A-Za-z0-9_]*), (-?\d+(?:\.\d+)?(?:, -?\d+(?:\.\d+)?)*)\)$/.exec(p));
    if (logic === 'or' && sel.every((m) => m && m[1] === sel[0]![1])) {
      const codes = [...new Set(sel.flatMap((m) => m![2]!.split(', ').map(Number)))].sort((a, b) => a - b);
      return `selected(${sel[0]![1]}, ${codes.join(', ')})`;
    }
    return ps.length === 1 ? ps[0]! : ps.map((p) => (logic === 'and' ? wrap(p) : p)).join(` ${logic} `);
  }

  private sameQuestionEquals(items: unknown[]): boolean {
    const ids = new Set<string>();
    for (const c of items) {
      if (!isObj(c)) return false;
      const qKey = firstKey(c, Q_KEYS);
      const opKey = OP_KEYS.find((k) => typeof c[k] === 'string');
      const op = opKey ? norm(c[opKey]) : 'equals';
      if (!qKey || !POSITIVE.has(op)) return false;
      const q = this.questions.get(String(c[qKey]));
      if (q && q.type === 'multi') return false;
      ids.add(String(c[qKey]));
    }
    return ids.size === 1;
  }

  /** A rule's condition, from `condition` (text, object or list) or a `conditions`-style list. */
  ruleCondition(rule: Obj, path: string): string | null | undefined {
    if (typeof rule.condition === 'string' && rule.condition.trim()) return rule.condition.trim();
    if (isObj(rule.condition)) return this.one(rule.condition, `${path}.condition`);
    if (Array.isArray(rule.condition)) return this.group({ ...rule, conditions: rule.condition }, path);
    for (const k of ['conditions', 'rules', 'criteria', 'when', 'if', 'all', 'any']) {
      const v = rule[k];
      if (Array.isArray(v)) return this.group({ ...rule, [k === 'when' || k === 'if' ? 'conditions' : k]: v }, path);
      if (isObj(v)) return this.one(v, `${path}.${k}`);
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    const qKey = firstKey(rule, Q_KEYS);
    if (qKey && firstKey(rule, VALUE_KEYS)) return this.one(rule, path);
    return undefined;
  }
}

const STATUS_ALIASES: Record<string, 'terminate' | 'quality_fail'> = {
  terminate: 'terminate',
  terminated: 'terminate',
  disqualify: 'terminate',
  disqualified: 'terminate',
  screenout: 'terminate',
  screen_out: 'terminate',
  screened_out: 'terminate',
  reject: 'terminate',
  quality_fail: 'quality_fail',
  qualityfail: 'quality_fail',
  quality: 'quality_fail',
};

const SKIP_KEYS = [
  'skipLogic',
  'skip_logic',
  'skipLogicRules',
  'branching',
  'branchingLogic',
  'branching_logic',
  'displayLogic',
  'display_logic',
];
const TARGET_KEYS = [
  'target',
  'targetId',
  'targetQuestionId',
  'targetQuestion',
  'targetPageId',
  'targets',
  'targetQuestionIds',
  'targetQuestions',
  'questionIds',
  'questions',
  'showQuestions',
  'hideQuestions',
  'skipQuestions',
];
const JUMP_KEYS = ['skipTo', 'skip_to', 'skipToQuestionId', 'jumpTo', 'jump_to', 'goTo', 'go_to', 'goto', 'nextQuestionId', 'then'];
const SHOW_ACTIONS = new Set(['show', 'display', 'show_if', 'display_if', 'ask', 'ask_if', 'show_question', 'show_questions', 'enable']);
const HIDE_ACTIONS = new Set([
  'hide',
  'skip',
  'hide_if',
  'skip_if',
  'hide_question',
  'hide_questions',
  'skip_question',
  'skip_questions',
  'disable',
]);
const JUMP_ACTIONS = new Set(['skip_to', 'skipto', 'jump_to', 'jumpto', 'go_to', 'goto', 'jump', 'branch', 'branch_to', 'next']);
const END_ACTIONS = new Set(['terminate', 'disqualify', 'screen_out', 'screenout', 'end_survey_terminate', 'terminate_survey']);
const END_TARGETS = new Set(['end', 'end_of_survey', 'end_survey', 'survey_end', 'submit', 'finish', 'complete', 'thank_you']);

/**
 * Rewrite survey JSON from other tools into SampCode's form. Returns the input itself (and no notes) when it
 * has nothing to rewrite. Works on a copy; the input is never changed.
 */
export function normalizeForeignSurvey(input: unknown): CompatResult {
  if (!isObj(input) || !Array.isArray(input.pages)) return { value: input, notes: [], problems: [] };
  const src = input;
  const def: Obj = structuredClone(src);
  const pages = def.pages as unknown[];
  const cv = new Converter(pages);
  const terminations: unknown[] = Array.isArray(def.terminations) ? (def.terminations as unknown[]) : [];
  const termIds = new Set(terminations.filter(isObj).map((t) => String(t.id)));
  const newTermId = (base: string) => {
    let id = base;
    for (let n = 2; termIds.has(id); n++) id = `${base}_${n}`;
    termIds.add(id);
    return id;
  };
  const addTermination = (condition: string, message: unknown, label: string) => {
    if (terminations.some((t) => isObj(t) && t.condition === condition)) return;
    terminations.push({
      id: newTermId(
        `TERM_${
          condition
            .replace(/[^A-Za-z0-9]+/g, '_')
            .replace(/^_|_$/g, '')
            .slice(0, 40) || 'RULE'
        }`,
      ),
      condition,
      status: 'terminate',
      label,
      ...(typeof message === 'string' && message.trim() ? { message: message.trim() } : {}),
    });
  };
  /** Every question in page order, for "skip to" ranges. */
  const order: { id: string; page: number; q: Obj }[] = [];
  const pageIds = new Map<string, number>();

  // 1. Question types and answer options.
  pages.forEach((p, pi) => {
    if (!isObj(p)) return;
    if (typeof p.id === 'string') pageIds.set(p.id, pi);
    if (!Array.isArray(p.questions)) return;
    p.questions.forEach((q, qi) => {
      if (!isObj(q)) return;
      if (typeof q.id === 'string') order.push({ id: q.id, page: pi, q });
      const alias = typeof q.type === 'string' ? TYPE_ALIASES[norm(q.type)] : undefined;
      if (alias && q.type !== alias.type) {
        const hasOptions = Array.isArray(q.options) && q.options.length > 0;
        // A rating or Likert question that lists its answers ("Strongly agree"…) is a single choice.
        const type = alias.type === 'scale' && !alias.nps && hasOptions ? 'single' : alias.type;
        cv.notes.add(`Question type "${String(q.type)}" was read as "${type}".`);
        q.type = type;
        if (alias.multiline && q.multiline === undefined) q.multiline = true;
        if (type === 'scale' && alias.nps) {
          q.nps = true;
          q.min = 0;
          q.max = 10;
          delete q.options;
        } else if (type === 'scale' && alias.rating && q.min === undefined && q.max === undefined) {
          const n = typeof q.scale === 'number' ? q.scale : typeof q.stars === 'number' ? q.stars : 5;
          q.min = 1;
          q.max = Math.min(Math.max(2, Math.round(n)), 10);
          cv.notes.add(`Rating questions with no range were given a 1-${String(q.max)} scale.`);
        }
        if (alias.yesNo && !hasOptions) {
          q.options = [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ];
          cv.notes.add('Yes/no questions were given the answers Yes (code 1) and No (code 2).');
        }
      }
      if (Array.isArray(q.options)) {
        const disq: number[] = [];
        q.options = q.options.map((o, oi) => {
          if (typeof o === 'string') {
            cv.notes.add('Answer options written as plain text were given codes 1, 2, 3…');
            return { code: oi + 1, label: o };
          }
          if (!isObj(o)) return o;
          const out = { ...o };
          if (out.code === undefined) {
            const c = out.value ?? out.id;
            if (typeof c === 'number' || (typeof c === 'string' && c.trim() !== '' && Number.isFinite(Number(c)))) out.code = Number(c);
          }
          if (out.label === undefined && typeof out.text === 'string') out.label = out.text;
          const flag = ['terminate', 'disqualify', 'disqualifies', 'screenOut', 'screenout', 'isTerminate', 'terminates'].some(
            (k) => out[k] === true,
          );
          if (flag && typeof out.code === 'number') disq.push(out.code);
          return out;
        });
        if (disq.length && typeof q.id === 'string') {
          const condition = `selected(${q.id}, ${[...new Set(disq)].sort((a, b) => a - b).join(', ')})`;
          addTermination(condition, q.terminationMessage ?? q.terminateMessage ?? q.disqualifyMessage, `Terminated at ${q.id}`);
          cv.notes.add('Answers marked to disqualify became termination rules.');
        }
      }
      // Later rules read answer labels from the question as it is now: its final type, and answers given
      // codes above (plain-text answers, Yes/No added to a yes/no question).
      if (typeof q.id === 'string') {
        const info = cv.questions.get(q.id);
        if (info) {
          info.type = typeof q.type === 'string' ? q.type : info.type;
          info.options = Array.isArray(q.options) ? q.options.filter(isObj) : [];
        }
      }
      // A question's own display condition written as a list of condition objects.
      const path = `pages.${pi}.questions.${qi}`;
      if (typeof q.condition !== 'string') {
        const c =
          q.condition !== undefined ||
          q.conditions !== undefined ||
          q.displayLogic !== undefined ||
          q.showIf !== undefined ||
          q.display_logic !== undefined ||
          q.show_if !== undefined
            ? cv.ruleCondition(
                {
                  ...(q.condition !== undefined ? { condition: q.condition } : {}),
                  ...(Array.isArray(q.conditions) ? { conditions: q.conditions } : {}),
                  ...(q.displayLogic !== undefined ? { when: q.displayLogic } : {}),
                  ...(q.showIf !== undefined ? { if: q.showIf } : {}),
                  ...(q.display_logic !== undefined ? { when: q.display_logic } : {}),
                  ...(q.show_if !== undefined ? { if: q.show_if } : {}),
                  ...(typeof q.logic === 'string' ? { logic: q.logic } : {}),
                },
                path,
              )
            : undefined;
        if (c) {
          q.condition = c;
          cv.notes.add('Question display conditions written as condition lists were rewritten as SampCode conditions.');
        }
      }
    });
    if (typeof p.condition !== 'string' && (p.condition !== undefined || Array.isArray(p.conditions))) {
      const c = cv.ruleCondition({ condition: p.condition, conditions: p.conditions, logic: p.logic }, `pages.${pi}`);
      if (c) p.condition = c;
    }
  });

  // 2. Termination rules written with `conditions` lists, a `message`, or another status word.
  terminations.forEach((t, i) => {
    if (!isObj(t)) return;
    const path = `terminations.${i}`;
    if (typeof t.condition !== 'string' || !t.condition.trim()) {
      const c = cv.ruleCondition(t, path);
      if (c === undefined)
        cv.problem(`${path}.condition`, 'This termination has no condition. Add one, e.g. "condition": "selected(S1, 3)".');
      else if (c !== null) {
        t.condition = c;
        cv.notes.add('Termination rules written as condition lists were rewritten as SampCode conditions.');
      }
      delete t.conditions;
    }
    if (t.id === undefined || t.id === null || t.id === '') t.id = newTermId(`TERM_${i + 1}`);
    if (typeof t.status === 'string' && STATUS_ALIASES[norm(t.status)] && t.status !== STATUS_ALIASES[norm(t.status)])
      t.status = STATUS_ALIASES[norm(t.status)];
    if (t.message === undefined) {
      const m = t.terminationMessage ?? t.terminateMessage ?? t.text ?? t.screenOutMessage;
      if (typeof m === 'string') t.message = m;
    }
    if (t.label === undefined && typeof t.name === 'string') t.label = t.name;
  });

  // 3. Skip logic kept in its own list: written onto the display conditions of the questions it hides or shows,
  // as SampCode's own skip logic does.
  const addCondition = (id: string, clause: string): boolean => {
    const q = order.find((x) => x.id === id);
    if (q) {
      q.q.condition = andJoin(typeof q.q.condition === 'string' ? q.q.condition : undefined, clause);
      return true;
    }
    const pi = pageIds.get(id);
    if (pi !== undefined && isObj(pages[pi])) {
      const p = pages[pi] as Obj;
      p.condition = andJoin(typeof p.condition === 'string' ? p.condition : undefined, clause);
      return true;
    }
    return false;
  };
  const rulesFrom: { rules: unknown[]; path: string; source?: string }[] = [];
  for (const k of SKIP_KEYS) if (Array.isArray(def[k])) rulesFrom.push({ rules: def[k] as unknown[], path: k });
  if (Array.isArray(def.logic)) rulesFrom.push({ rules: def.logic as unknown[], path: 'logic' });
  pages.forEach((p, pi) => {
    if (!isObj(p) || !Array.isArray(p.questions)) return;
    p.questions.forEach((q, qi) => {
      if (!isObj(q)) return;
      for (const k of ['skipLogic', 'skip_logic', 'branching']) {
        const v = q[k];
        if (Array.isArray(v) || isObj(v))
          rulesFrom.push({ rules: Array.isArray(v) ? v : [v], path: `pages.${pi}.questions.${qi}.${k}`, source: String(q.id) });
      }
    });
  });

  for (const { rules, path: base, source } of rulesFrom) {
    rules.forEach((r, i) => {
      const path = `${base}.${i}`;
      if (!isObj(r)) {
        cv.problem(path, 'A skip logic rule must be an object with a condition and what to show, hide or skip to.');
        return;
      }
      const cond = cv.ruleCondition(r, path);
      if (cond === null) return;
      if (cond === undefined) {
        cv.problem(`${path}.condition`, 'This skip logic rule has no condition. Add one, e.g. "condition": "selected(S2, 1)".');
        return;
      }
      const action = norm(r.action ?? r.type ?? r.then_action ?? '');
      const jumpKey = firstKey(r, JUMP_KEYS);
      const targetKey = firstKey(r, TARGET_KEYS);
      const rawTarget = jumpKey && !targetKey ? r[jumpKey] : targetKey ? r[targetKey] : undefined;
      const targets = (Array.isArray(rawTarget) ? rawTarget : rawTarget === undefined ? [] : [rawTarget]).map((t) =>
        isObj(t) ? String(t.id ?? t.questionId ?? '') : String(t),
      );
      const kind =
        END_ACTIONS.has(action) ||
        (targets.length === 1 && ['terminate', 'disqualify', 'screen_out', 'screenout'].includes(norm(targets[0])))
          ? 'terminate'
          : SHOW_ACTIONS.has(action) || targetKey === 'showQuestions'
            ? 'show'
            : HIDE_ACTIONS.has(action) || targetKey === 'hideQuestions' || targetKey === 'skipQuestions'
              ? 'hide'
              : JUMP_ACTIONS.has(action) || (jumpKey && !targetKey) || (!action && targets.length === 1)
                ? 'jump'
                : null;
      if (kind === 'terminate') {
        addTermination(cond, r.message ?? r.terminationMessage, typeof r.label === 'string' ? r.label : 'Terminated by skip logic');
        cv.notes.add('Skip logic rules that end the survey became termination rules.');
        return;
      }
      if (!kind) {
        cv.problem(`${path}.action`, `The action "${String(r.action ?? '')}" is not known. Use "show", "hide" or "skip_to".`);
        return;
      }
      if (!targets.length) {
        cv.problem(path, 'This skip logic rule does not say which question or page it shows, hides or skips to.');
        return;
      }
      if (kind === 'show' || kind === 'hide') {
        const clause = kind === 'show' ? cond : negate(cond);
        for (const t of targets) if (!addCondition(t, clause)) cv.problem(path, `"${t}" is not a question or page ID of this survey.`);
        cv.notes.add('Skip logic rules were written as display conditions of the questions they show or hide.');
        return;
      }
      // Skip to: every question after the rule's source question and before the target is hidden when it holds.
      const target = targets[0]!;
      const from =
        (typeof r.sourceQuestionId === 'string' && r.sourceQuestionId) ||
        (typeof r.fromQuestion === 'string' && r.fromQuestion) ||
        (typeof r.afterQuestion === 'string' && r.afterQuestion) ||
        source ||
        lastReferenced(
          cond,
          order.map((o) => o.id),
        );
      const fromIdx = order.findIndex((o) => o.id === from);
      if (fromIdx === -1) {
        cv.problem(path, 'This "skip to" rule does not say after which question it applies (add "sourceQuestionId").');
        return;
      }
      let toIdx: number;
      if (END_TARGETS.has(norm(target))) toIdx = order.length;
      else {
        toIdx = order.findIndex((o) => o.id === target);
        if (toIdx === -1 && pageIds.has(target)) toIdx = order.findIndex((o) => o.page >= pageIds.get(target)!);
        if (toIdx === -1) {
          cv.problem(path, `"${target}" is not a question or page ID of this survey.`);
          return;
        }
      }
      if (toIdx <= fromIdx) {
        cv.problem(path, `"${target}" comes before ${from}: skip logic can only jump forward.`);
        return;
      }
      const clause = negate(cond);
      for (const o of order.slice(fromIdx + 1, toIdx)) addCondition(o.id, clause);
      cv.notes.add('"Skip to" rules were written as display conditions of the questions they skip.');
    });
  }
  for (const k of [...SKIP_KEYS, 'logic']) if (k in def && (k !== 'logic' || Array.isArray(def.logic))) delete def[k];
  for (const o of order) for (const k of ['skipLogic', 'skip_logic', 'branching', 'conditions', 'displayLogic', 'showIf']) delete o.q[k];
  if (terminations.length) def.terminations = terminations;

  const notes = [...cv.notes];
  if (!notes.length && !cv.problems.length) return { value: input, notes: [], problems: [] };
  return { value: def, notes, problems: cv.problems };
}

/** The question referenced last in survey order by an expression (the source of a "skip to" rule). */
function lastReferenced(expr: string, ids: string[]): string | undefined {
  let best = -1;
  ids.forEach((id, i) => {
    if (new RegExp(`(^|[^A-Za-z0-9_])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_])`).test(expr) && i > best) best = i;
  });
  return best === -1 ? undefined : ids[best];
}
