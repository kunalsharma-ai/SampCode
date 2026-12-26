'use client';
/**
 * Point-and-click condition builder (Studio feedback V2): pick an earlier question, a plain operator
 * ("is", "is not", "is more than"...) and an answer from its list, instead of typing logic such as
 * `Q1 == 2`. It writes the same logic text the engine runs, so the text view and this builder are two
 * views of one value. Only questions asked before this point are offered, so a condition can never
 * depend on a later page.
 */
import { useMemo, useState } from 'react';
import { normalizeExpression } from '@zapx/logic-engine';
import type { Option, Question, SurveyDefinition } from '@zapx/survey-schema';

/** Something a condition can test: a question, one grid row, or a URL or calculated variable. */
export interface ConditionSubject {
  /** The name used in logic: Q1, GRID.r1, SEG. */
  ref: string;
  label: string;
  kind: 'choice' | 'multi' | 'number' | 'text' | 'other';
  options?: Option[];
}

type Op = 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le' | 'any' | 'none' | 'answered' | 'unanswered';
interface Rule {
  ref: string;
  op: Op;
  values: string[];
}

const OP_LABELS: Record<Op, string> = {
  eq: 'is (=)',
  ne: 'is not (≠)',
  gt: 'is more than (>)',
  ge: 'is at least (≥)',
  lt: 'is less than (<)',
  le: 'is at most (≤)',
  any: 'is any of',
  none: 'is none of',
  answered: 'is answered',
  unanswered: 'is not answered',
};
const OP_SIGNS: Partial<Record<Op, string>> = { eq: '==', ne: '!=', gt: '>', ge: '>=', lt: '<', le: '<=' };

function opsFor(kind: ConditionSubject['kind']): Op[] {
  switch (kind) {
    case 'choice':
      return ['eq', 'ne', 'any', 'none', 'answered', 'unanswered'];
    case 'multi':
      return ['any', 'none', 'answered', 'unanswered'];
    case 'number':
      return ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'answered', 'unanswered'];
    case 'text':
      return ['eq', 'ne', 'answered', 'unanswered'];
    default:
      return ['answered', 'unanswered'];
  }
}

const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function subjectsOf(q: Question): ConditionSubject[] {
  const label = `${q.id} · ${plain(q.text).slice(0, 80)}`;
  switch (q.type) {
    case 'single':
      return [{ ref: q.id, label, kind: 'choice', options: q.options }];
    case 'multi':
      return [{ ref: q.id, label, kind: 'multi', options: q.options }];
    case 'numeric':
      return [{ ref: q.id, label, kind: 'number' }];
    case 'scale':
      return [
        {
          ref: q.id,
          label,
          kind: 'number',
          options:
            q.max - q.min <= 20
              ? Array.from({ length: q.max - q.min + 1 }, (_, i) => ({ code: q.min + i, label: String(q.min + i) }))
              : undefined,
        },
      ];
    case 'open':
    case 'barcode':
      return [{ ref: q.id, label, kind: 'text' }];
    case 'grid':
      return q.rows.map((r) => ({
        ref: `${q.id}.${r.id}`,
        label: `${q.id} · ${plain(r.label).slice(0, 60)}`,
        kind: q.multiple ? 'multi' : 'choice',
        options: q.columns,
      }));
    case 'info':
      return [];
    default:
      return [{ ref: q.id, label, kind: 'other' }];
  }
}

/**
 * What a condition at `at` may use: every question on earlier pages, plus (for a question) the
 * questions before it on its own page, then URL and calculated variables.
 */
export function subjectsBefore(def: SurveyDefinition, at: { page: number; question?: number; includeSelf?: boolean }): ConditionSubject[] {
  const out: ConditionSubject[] = [];
  def.pages.forEach((p, pi) => {
    if (pi > at.page) return;
    p.questions.forEach((q, qi) => {
      if (pi === at.page) {
        if (at.question === undefined) return;
        if (qi > at.question || (qi === at.question && !at.includeSelf)) return;
      }
      out.push(...subjectsOf(q));
    });
  });
  for (const v of def.urlVariables ?? [])
    out.push({ ref: v.id, label: `${v.id} · link value ${v.param}`, kind: v.numeric ? 'number' : 'text' });
  for (const v of def.variables ?? []) out.push({ ref: v.id, label: `${v.id} · ${v.label ?? 'calculated'}`, kind: 'number' });
  return out;
}

const literal = (v: string, kind: ConditionSubject['kind']) =>
  kind === 'text' && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'` : v;

function ruleText(r: Rule, subject: ConditionSubject | undefined): string | null {
  const kind = subject?.kind ?? 'number';
  const vals = r.values.filter((v) => v.trim() !== '');
  switch (r.op) {
    case 'answered':
      return `answered(${r.ref})`;
    case 'unanswered':
      return `not answered(${r.ref})`;
    case 'any':
    case 'none': {
      if (!vals.length) return null;
      const inner = kind === 'multi' ? `selected(${r.ref}, ${vals.join(', ')})` : `${r.ref} in [${vals.join(', ')}]`;
      return r.op === 'none' ? `not ${inner}` : inner;
    }
    default:
      if (!vals.length) return null;
      return `${r.ref} ${OP_SIGNS[r.op]} ${literal(vals[0]!, kind)}`;
  }
}

const REF = String.raw`[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)?`;
const VALUE = String.raw`-?\d+(?:\.\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"`;
const LIST = String.raw`-?\d+(?:\s*,\s*-?\d+)*`;

/** Reads one simple rule back from logic text; null when it is something the builder can't show. */
function parseRule(text: string): Rule | null {
  const t = text.trim();
  let m = new RegExp(`^(not\\s+)?answered\\(\\s*(${REF})\\s*\\)$`).exec(t);
  if (m) return { ref: m[2]!, op: m[1] ? 'unanswered' : 'answered', values: [] };
  m = new RegExp(`^(not\\s+)?selected\\(\\s*(${REF})\\s*,\\s*(${LIST})\\s*\\)$`).exec(t);
  if (m) return { ref: m[2]!, op: m[1] ? 'none' : 'any', values: m[3]!.split(',').map((s) => s.trim()) };
  m = new RegExp(`^(not\\s+)?(${REF})\\s+in\\s+\\[\\s*(${LIST})\\s*\\]$`).exec(t);
  if (m) return { ref: m[2]!, op: m[1] ? 'none' : 'any', values: m[3]!.split(',').map((s) => s.trim()) };
  m = new RegExp(`^(${REF})\\s*(==|!=|>=|<=|>|<)\\s*(${VALUE})$`).exec(normalizeExpression(t));
  if (m) {
    const op = (Object.entries(OP_SIGNS).find(([, s]) => s === m![2]) ?? [])[0] as Op | undefined;
    if (!op) return null;
    let v = m[3]!;
    if (/^['"]/.test(v)) v = v.slice(1, -1).replace(/\\(.)/g, '$1');
    return { ref: m[1]!, op, values: [v] };
  }
  return null;
}

/** Splits logic text into rules joined all by "and" or all by "or"; null when it doesn't fit. */
export function parseCondition(text: string | undefined): { join: 'and' | 'or'; rules: Rule[] } | null {
  if (!text?.trim()) return { join: 'and', rules: [] };
  // "and" or "or" inside brackets (grouping) is more than the builder shows.
  const bare0 = text.replace(/'[^']*'|"[^"]*"/g, '""');
  let depth = 0;
  for (let i = 0; i < bare0.length; i++) {
    const c = bare0[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth > 0 && /^\s(and|or)\s/i.test(bare0.slice(i, i + 5))) return null;
  }
  for (const join of ['and', 'or'] as const) {
    const other = join === 'and' ? 'or' : 'and';
    const bare = text.replace(/'[^']*'|"[^"]*"/g, '""');
    if (new RegExp(`\\s${other}\\s`, 'i').test(bare)) continue;
    const parts = text.split(new RegExp(`\\s+${join}\\s+`, 'i'));
    const rules = parts.map(parseRule);
    if (rules.every(Boolean)) return { join, rules: rules as Rule[] };
  }
  return null;
}

export function ConditionBuilder({
  value,
  onChange,
  subjects,
  label,
  emptyHint = 'Always',
}: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  subjects: ConditionSubject[];
  label: string;
  /** What an empty condition means, e.g. "Always shown". */
  emptyHint?: string;
}) {
  const parsed = useMemo(() => parseCondition(value), [value]);
  const [textMode, setTextMode] = useState(() => parsed === null);
  const [draftRules, setDraftRules] = useState<Rule[] | null>(null);
  const join = parsed?.join ?? 'and';
  // Rules still being filled in (no answer picked yet) live here until they make valid text.
  const rules = draftRules ?? parsed?.rules ?? [];
  const byRef = useMemo(() => new Map(subjects.map((s) => [s.ref, s])), [subjects]);

  const write = (next: Rule[], j: 'and' | 'or' = join) => {
    const texts = next.map((r) => ruleText(r, byRef.get(r.ref)));
    setDraftRules(texts.every(Boolean) ? null : next);
    const done = texts.filter(Boolean) as string[];
    onChange(done.length ? done.join(` ${j} `) : undefined);
  };
  const setRule = (i: number, patch: Partial<Rule>) => write(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  if (textMode || parsed === null) {
    return (
      <div className="field cond-builder" data-testid="condition-text">
        <span className="row" style={{ gap: 8 }}>
          {label}
          <span style={{ flex: 1 }} />
          {parsed !== null ? (
            <button type="button" className="link small" onClick={() => setTextMode(false)}>
              Use the builder
            </button>
          ) : (
            <span className="muted small">Too complex for the builder: edit it as text.</span>
          )}
        </span>
        <input
          className="mono"
          aria-label={label}
          value={value ?? ''}
          placeholder="e.g. Q1 = 2 and AGE >= 18"
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && normalizeExpression(v) !== v) onChange(normalizeExpression(v));
          }}
        />
        <span className="muted small">
          Write = for equals and &lt;&gt; for not equal; and, or, not combine rules. selected(Q3, 1, 2) tests a multiple choice;
          answered(Q2) tests that a question was answered.
        </span>
      </div>
    );
  }

  return (
    <div className="field cond-builder" data-testid="condition-builder">
      <span className="row" style={{ gap: 8 }}>
        {label}
        <span style={{ flex: 1 }} />
        <button type="button" className="link small" onClick={() => setTextMode(true)}>
          Edit as text
        </button>
      </span>
      {rules.length === 0 ? <span className="muted small">{emptyHint}</span> : null}
      {rules.map((r, i) => {
        const subject = byRef.get(r.ref);
        const ops = opsFor(subject?.kind ?? 'number');
        const needsValue = r.op !== 'answered' && r.op !== 'unanswered';
        const many = r.op === 'any' || r.op === 'none';
        return (
          <div key={i} className="cond-rule" data-testid="condition-rule">
            {i > 0 ? (
              <select
                className="cond-join"
                aria-label="Join rules with"
                value={join}
                onChange={(e) => write(rules, e.target.value as 'and' | 'or')}
              >
                <option value="and">and</option>
                <option value="or">or</option>
              </select>
            ) : (
              <span className="cond-join muted small">If</span>
            )}
            <select
              aria-label="Question"
              value={subject ? r.ref : ''}
              onChange={(e) => {
                const s = byRef.get(e.target.value);
                const nextOps = opsFor(s?.kind ?? 'number');
                setRule(i, { ref: e.target.value, op: nextOps.includes(r.op) ? r.op : nextOps[0]!, values: [] });
              }}
            >
              {!subject ? <option value="">{r.ref ? `${r.ref} (not an earlier question)` : 'Choose a question'}</option> : null}
              {subjects.map((s) => (
                <option key={s.ref} value={s.ref}>
                  {s.label}
                </option>
              ))}
            </select>
            <select aria-label="Operator" value={r.op} onChange={(e) => setRule(i, { op: e.target.value as Op, values: [] })}>
              {ops.map((o) => (
                <option key={o} value={o}>
                  {OP_LABELS[o]}
                </option>
              ))}
            </select>
            {needsValue && subject?.options && many ? (
              <span className="cond-values" role="group" aria-label="Answers">
                {subject.options.map((o) => {
                  const on = r.values.includes(String(o.code));
                  return (
                    <label key={o.code} className="check small" title={`${o.code} · ${o.label}`}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          setRule(i, { values: on ? r.values.filter((v) => v !== String(o.code)) : [...r.values, String(o.code)] })
                        }
                      />
                      <span className="cond-option">{o.label}</span>
                    </label>
                  );
                })}
              </span>
            ) : needsValue && subject?.options ? (
              <select aria-label="Answer" value={r.values[0] ?? ''} onChange={(e) => setRule(i, { values: [e.target.value] })}>
                <option value="">Choose an answer</option>
                {subject.options.map((o) => (
                  <option key={o.code} value={String(o.code)}>
                    {o.code} · {o.label}
                  </option>
                ))}
              </select>
            ) : needsValue ? (
              <input
                aria-label="Value"
                className="cond-value"
                value={many ? r.values.join(', ') : (r.values[0] ?? '')}
                placeholder={many ? '1, 2, 3' : subject?.kind === 'text' ? 'text' : 'number'}
                onChange={(e) => setRule(i, { values: many ? e.target.value.split(',').map((s) => s.trim()) : [e.target.value] })}
              />
            ) : null}
            <button
              type="button"
              className="icon cond-remove"
              aria-label="Remove this rule"
              title="Remove this rule"
              onClick={() => write(rules.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </div>
        );
      })}
      <div className="row" style={{ gap: 8 }}>
        <button
          type="button"
          className="small"
          disabled={!subjects.length}
          title={subjects.length ? undefined : 'There are no earlier questions to use'}
          onClick={() => {
            const s = subjects[subjects.length - 1]!;
            write([...rules, { ref: s.ref, op: opsFor(s.kind)[0]!, values: [] }]);
          }}
        >
          + Rule
        </button>
        {!subjects.length ? <span className="muted small">Only questions asked earlier can be used, and there are none yet.</span> : null}
      </div>
      {value ? (
        <span className="muted small mono cond-preview" title="The logic this builds">
          {value}
        </span>
      ) : null}
    </div>
  );
}
