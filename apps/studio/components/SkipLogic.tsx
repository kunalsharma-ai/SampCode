'use client';
/**
 * Skip logic editor (Kunal 2026-12-26): "if this answer is chosen, skip to …". The rule is written as
 * display conditions on everything it jumps over (see @zapx/logic-engine skip-logic.ts), so the
 * engine, the live survey and the offline CAPI app run it with no new code.
 *
 * "Terminate" (Kunal 2026-12-28) is a choice in the same "Skip to" list: it adds a normal survey
 * termination `selected(Q, codes)`, listed here and in Survey settings > Terminations.
 */
import { useMemo, useState } from 'react';
import {
  addSkipRule,
  addTerminateRule,
  removeSkipRule,
  removeTerminateRule,
  skippedBy,
  skipRulesFrom,
  terminateRulesFrom,
  type SkipSourceQuestion,
  type SkipTarget,
} from '@zapx/logic-engine';
import type { SurveyDefinition } from '@zapx/survey-schema';

const plain = (s: string) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** "Page 3" / "Page 3 · Car usage" by position, as the outline shows pages. */
function pageName(def: SurveyDefinition, id: string): string {
  const i = def.pages.findIndex((p) => p.id === id);
  const p = def.pages[i];
  if (!p) return id;
  return `Page ${i + 1}${p.title ? ` · ${plain(p.title).slice(0, 40)}` : ''}`;
}

export function describeSkipped(def: SurveyDefinition, hit: { pages: string[]; questions: string[] }): string {
  const parts = [...hit.questions, ...hit.pages.map((id) => `${pageName(def, id)} (whole page)`)];
  return parts.length ? parts.join(', ') : 'nothing';
}

export function SkipLogicEditor({
  q,
  def,
  onDefChange,
}: {
  q: SkipSourceQuestion;
  def: SurveyDefinition;
  onDefChange: (def: SurveyDefinition) => void;
}) {
  const rules = useMemo(() => skipRulesFrom(def, q.id), [def, q.id]);
  const terminates = useMemo(() => terminateRulesFrom(def, q.id), [def, q.id]);
  const [adding, setAdding] = useState(false);
  const [codes, setCodes] = useState<number[]>([]);
  const [target, setTarget] = useState('');

  const pi = def.pages.findIndex((p) => p.questions.some((x) => x.id === q.id));
  const qi = pi < 0 ? -1 : def.pages[pi]!.questions.findIndex((x) => x.id === q.id);
  const samePage = pi < 0 ? [] : def.pages[pi]!.questions.slice(qi + 1);
  const laterPages = pi < 0 ? [] : def.pages.slice(pi + 1).map((p, i) => ({ page: p, number: pi + 2 + i }));

  const terminating = target === 'terminate' || target === 'quality_fail';
  const parsed: SkipTarget | null =
    target === 'end'
      ? { kind: 'end' }
      : target.startsWith('q:')
        ? { kind: 'question', id: target.slice(2) }
        : target.startsWith('p:')
          ? { kind: 'page', id: target.slice(2) }
          : null;
  const preview = parsed ? skippedBy(def, q.id, parsed) : null;
  const laterOnPage = samePage.length;
  const label = (code: number) => q.options.find((o) => o.code === code)?.label ?? String(code);

  return (
    <div className="stack skip-logic" data-testid="skip-logic">
      <h4 style={{ margin: 0 }}>Skip logic</h4>
      <p className="muted small" style={{ margin: 0 }}>
        Jump ahead when an answer is chosen. The questions and pages in between are hidden for that respondent (each one gets a display
        condition, so you can still see and change it there). Choose <strong>Terminate</strong> to screen the respondent out when they pick
        one of the answers.
      </p>
      {rules.map((r) => (
        <div key={r.clause} className="row skip-rule" data-testid="skip-rule">
          <span>
            If the answer is <strong>{r.codes.map(label).join(' or ')}</strong>, skip {describeSkipped(def, r)}
          </span>
          <button type="button" className="link danger small" onClick={() => onDefChange(removeSkipRule(def, r.clause))}>
            Remove skip
          </button>
        </div>
      ))}
      {terminates.map((t) => (
        <div key={t.id} className="row skip-rule terminate-rule" data-testid="terminate-rule">
          <span>
            If the answer is <strong>{t.codes.map(label).join(' or ')}</strong>,{' '}
            <strong className="danger">{t.status === 'quality_fail' ? 'end as quality fail' : 'terminate'}</strong>{' '}
            <span className="muted small">({t.id})</span>
          </span>
          <button type="button" className="link danger small" onClick={() => onDefChange(removeTerminateRule(def, t.id))}>
            Remove terminate
          </button>
        </div>
      ))}
      {!adding ? (
        <div className="row" style={{ gap: 16 }}>
          <button type="button" className="link small optional-add" onClick={() => setAdding(true)}>
            + Add skip logic
          </button>
          <button
            type="button"
            className="link small optional-add"
            data-testid="add-terminate"
            onClick={() => {
              setTarget('terminate');
              setAdding(true);
            }}
          >
            + Terminate if selected
          </button>
        </div>
      ) : (
        <div className="panel stack" data-testid="skip-form">
          <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="small">If the answer is any of</legend>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {q.options.map((o) => (
                <label key={o.code} className="check">
                  <input
                    type="checkbox"
                    checked={codes.includes(o.code)}
                    onChange={(e) => setCodes(e.target.checked ? [...codes, o.code] : codes.filter((c) => c !== o.code))}
                  />{' '}
                  {plain(o.label)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="field">
            Then
            <select aria-label="Skip to" value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="">— choose where to go</option>
              <optgroup label="End the interview">
                <option value="terminate">Terminate (screen out)</option>
                <option value="quality_fail">End as quality fail</option>
              </optgroup>
              {samePage.length ? (
                <optgroup label="Later on this page">
                  {samePage.map((x) => (
                    <option key={x.id} value={`q:${x.id}`}>
                      {x.id} · {plain(x.text).slice(0, 60)}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {laterPages.map(({ page, number }) => (
                <optgroup key={page.id} label={`Page ${number}${page.title ? ` · ${plain(page.title).slice(0, 40)}` : ''}`}>
                  <option value={`p:${page.id}`}>Start of page {number}</option>
                  {page.questions.slice(1).map((x) => (
                    <option key={x.id} value={`q:${x.id}`}>
                      {x.id} · {plain(x.text).slice(0, 60)}
                    </option>
                  ))}
                </optgroup>
              ))}
              <option value="end">Skip to end of survey (finish now)</option>
            </select>
          </label>
          {terminating ? (
            <p className="muted small" style={{ margin: 0 }} data-testid="terminate-preview">
              The respondent ends as <strong>{target === 'quality_fail' ? 'quality fail' : 'terminate'}</strong> and sees the terminate end
              page (or goes back to the vendor&apos;s terminate link) when they press Next on this page.
              {laterOnPage
                ? ' Questions after this one on the same page are still asked first, so put a page break after it to end right away.'
                : ''}
            </p>
          ) : null}
          {preview ? (
            <p className="muted small" style={{ margin: 0 }} data-testid="skip-preview">
              Will hide: {describeSkipped(def, preview)}
            </p>
          ) : null}
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={
                codes.length === 0 || (!terminating && (!parsed || !preview || preview.pages.length + preview.questions.length === 0))
              }
              onClick={() => {
                if (terminating) onDefChange(addTerminateRule(def, q.id, codes, target === 'quality_fail' ? 'quality_fail' : 'terminate'));
                else if (parsed) onDefChange(addSkipRule(def, q.id, codes, parsed));
                else return;
                setAdding(false);
                setCodes([]);
                setTarget('');
              }}
            >
              {terminating ? 'Add terminate' : 'Add skip'}
            </button>
            <button
              type="button"
              onClick={() => {
                setAdding(false);
                setTarget('');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
