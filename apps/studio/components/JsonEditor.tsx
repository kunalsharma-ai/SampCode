'use client';
/**
 * JSON tab (Kunal, 2026-12-31): the survey definition in a code editor with line numbers. "Save JSON"
 * checks the text, saves it as the draft, reloads the survey and opens Build with the imported questions.
 * Problems are listed with their line numbers, at the top where they are seen, and marked in the gutter.
 * Edits that were not saved are never thrown away silently: leaving the tab asks first.
 */
import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  parsePresentation,
  parseSurveyDefinition,
  SURVEY_FILE_FORMAT,
  fromJsonString,
  type Presentation,
  type SurveyDefinition,
} from '@zapx/survey-schema';
import { CodeEditor, type LintMessage } from './CodeEditor';
import { lineOfPath, parseJsonWithLines } from '@/lib/jsonLines';
import { friendlyPath } from '@/lib/ids';

export interface JsonProblem {
  /** Left out when the problem has no place in the text (e.g. the draft changed elsewhere). */
  line?: number;
  message: string;
  /** Where in the survey, in words ("Page 2 › question 1"). */
  where?: string;
}

export type JsonCheck = { ok: true; definition: SurveyDefinition; presentation?: Presentation } | { ok: false; problems: JsonProblem[] };

/** Check the JSON tab's text: a bare survey definition, or a whole SampCode survey file (definition + design). */
export function checkSurveyJson(text: string): JsonCheck {
  if (!text.trim()) return { ok: false, problems: [{ line: 1, message: 'The editor is empty. Paste a survey definition.' }] };
  let r = parseJsonWithLines(text);
  if (!r.ok)
    return { ok: false, problems: [{ line: r.error.line, message: `Not valid JSON (column ${r.error.column}): ${r.error.message}` }] };
  // The survey pasted as a JSON string ("{\"schemaVersion\":1,…}", Kunal 2026-12-31): read the JSON inside it.
  for (let i = 0; i < 3 && typeof r.value === 'string' && /^\s*[[{"]/.test(r.value); i++) {
    const inner = parseJsonWithLines(r.value);
    if (!inner.ok)
      return {
        ok: false,
        problems: [
          { line: 1, message: `The text inside the JSON string is not valid JSON (column ${inner.error.column}): ${inner.error.message}` },
        ],
      };
    r = inner;
  }
  const top = r.value as Record<string, unknown> | null;
  // In a survey file, the definition and design may be JSON strings too.
  const o: Record<string, unknown> | null =
    top && typeof top === 'object' && !Array.isArray(top)
      ? {
          ...top,
          ...('definition' in top ? { definition: fromJsonString(top.definition) } : {}),
          ...('presentation' in top ? { presentation: fromJsonString(top.presentation) } : {}),
        }
      : top;
  if (!o || typeof o !== 'object' || Array.isArray(o)) {
    return {
      ok: false,
      problems: [{ line: 1, message: 'The JSON must be one survey object: { "schemaVersion": 1, "title": …, "pages": [ … ] }' }],
    };
  }
  // A downloaded SampCode survey file holds the definition under "definition" (and the design under "presentation").
  const wrapped = o.format === SURVEY_FILE_FORMAT || (!('pages' in o) && typeof o.definition === 'object' && o.definition !== null);
  const prefix = wrapped ? 'definition' : '';
  const parsed = parseSurveyDefinition(wrapped ? o.definition : o);
  if (!parsed.ok) {
    return {
      ok: false,
      problems: parsed.issues.map((i) => ({
        line: lineOfPath(r.lines, [prefix, i.path].filter(Boolean).join('.')),
        message: i.message,
        where: i.path ? friendlyPath(i.path) : undefined,
      })),
    };
  }
  let presentation: Presentation | undefined;
  if (wrapped && o.presentation !== undefined) {
    const p = parsePresentation(o.presentation);
    if (!p.ok)
      return {
        ok: false,
        problems: [{ line: lineOfPath(r.lines, 'presentation'), message: 'The design settings ("presentation") are not valid.' }],
      };
    presentation = p.presentation;
  }
  return { ok: true, definition: parsed.definition, presentation };
}

const pretty = (d: SurveyDefinition) => JSON.stringify(d, null, 2);

/** The server refused the save: its problems, by line where it names a place in the survey. */
function serverProblems(text: string, error: unknown): JsonProblem[] {
  const e = error as { message?: string; body?: { issues?: Array<{ path: string; message: string }> } } | null;
  const r = parseJsonWithLines(text);
  const o = r.ok ? (r.value as Record<string, unknown>) : null;
  const prefix = o && !('pages' in o) && typeof o.definition === 'object' ? 'definition' : '';
  // The API reports paths inside the saved body ({ definition: … }); the text holds the definition itself.
  const rel = (path: string) => path.replace(/^definition\.?/, '');
  const issues = e?.body?.issues ?? [];
  const out: JsonProblem[] = issues.map((i) => ({
    line: r.ok ? lineOfPath(r.lines, [prefix, rel(i.path)].filter(Boolean).join('.')) : undefined,
    message: i.message,
    where: rel(i.path) ? friendlyPath(rel(i.path)) : undefined,
  }));
  const message = e?.message ?? String(error);
  return out.length
    ? [{ message: `The server did not save the survey: ${message}` }, ...out]
    : [{ message: `The server did not save the survey: ${message}` }];
}

export function JsonEditor({
  def,
  readOnly,
  onImport,
  onDirtyChange,
  saveRef,
}: {
  def: SurveyDefinition;
  readOnly?: boolean;
  /** Save the checked definition as the draft, reload and open Build; resolves true, or the save's error. */
  onImport: (d: SurveyDefinition, presentation?: Presentation) => Promise<true | unknown>;
  /** Tells the page when the editor holds edits that are not saved yet. */
  onDirtyChange?: (dirty: boolean) => void;
  /** The page's Save button saves the JSON while this tab has unsaved edits. */
  saveRef?: MutableRefObject<(() => Promise<boolean>) | null>;
}) {
  const base = useMemo(() => pretty(def), [def]);
  const [text, setText] = useState(base);
  const [problems, setProblems] = useState<JsonProblem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = text !== base;
  // A change to the survey from elsewhere (autosave fixing a page ID, undo) refreshes the text only while the
  // user has not typed anything; typed edits are kept until they are saved or discarded.
  const lastBase = useRef(base);
  useEffect(() => {
    if (lastBase.current !== base) {
      setText((t) => (t === lastBase.current ? base : t));
      lastBase.current = base;
    }
  }, [base]);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const lint = (t: string): LintMessage[] => {
    const c = checkSurveyJson(t);
    return c.ok
      ? []
      : c.problems.map((p) => ({ line: p.line ?? 1, severity: 'error', message: p.where ? `${p.message} (${p.where})` : p.message }));
  };

  const save = async (): Promise<boolean> => {
    const c = checkSurveyJson(text);
    if (!c.ok) {
      setProblems(c.problems);
      return false;
    }
    setProblems(null);
    setBusy(true);
    try {
      const r = await onImport(c.definition, c.presentation);
      if (r === true) return true;
      setProblems(serverProblems(text, r));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveFn = useRef(save);
  saveFn.current = save;
  useEffect(() => {
    if (!saveRef) return;
    saveRef.current = () => saveFn.current();
    return () => {
      saveRef.current = null;
    };
  }, [saveRef]);

  const format = () => {
    const r = parseJsonWithLines(text);
    if (r.ok) setText(JSON.stringify(r.value, null, 2));
    else setProblems([{ line: r.error.line, message: `Not valid JSON (column ${r.error.column}): ${r.error.message}` }]);
  };

  return (
    <div className="panel stack" data-testid="json-editor">
      <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <p className="muted small" style={{ margin: 0 }}>
          The whole survey as JSON. Paste or edit it (a downloaded SampCode survey file works too), then press <strong>Save JSON</strong>:
          the survey is saved, reloaded and Build opens with the questions.
        </p>
        {!readOnly ? (
          <div className="row" style={{ gap: 8 }}>
            <span className={`small ${dirty ? 'warn-text' : 'muted'}`} data-testid="json-state" aria-live="polite">
              {dirty ? 'Edits not saved yet' : 'Same as the survey'}
            </span>
            <button type="button" onClick={format} disabled={busy}>
              Format
            </button>
            {dirty ? (
              <button
                type="button"
                onClick={() => {
                  setText(base);
                  setProblems(null);
                }}
                disabled={busy}
              >
                Discard edits
              </button>
            ) : null}
            <button type="button" className="primary" onClick={() => void save()} disabled={busy}>
              {busy ? 'Saving…' : 'Save JSON'}
            </button>
          </div>
        ) : null}
      </div>
      {problems?.length ? (
        <div className="panel" role="alert" data-testid="json-problems" style={{ borderColor: 'var(--q-danger, #e5484d)' }}>
          <p className="error-text" style={{ marginTop: 0 }}>
            Not saved: fix {problems.length === 1 ? 'this problem' : `these ${problems.length} problems`} first.
          </p>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {problems.slice(0, 50).map((p, n) => (
              <li key={n}>
                {p.line ? <strong>Line {p.line}: </strong> : null}
                {p.message}
                {p.where ? <span className="muted"> ({p.where})</span> : null}
              </li>
            ))}
          </ul>
          {problems.length > 50 ? <p className="muted small">…and {problems.length - 50} more.</p> : null}
        </div>
      ) : null}
      <CodeEditor language="json" value={text} onChange={setText} lint={lint} readOnly={readOnly} label="Survey definition JSON" />
    </div>
  );
}
