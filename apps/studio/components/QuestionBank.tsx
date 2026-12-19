'use client';
/**
 * Question bank in the survey editor: save the selected question (or a whole page, as a block) for
 * reuse, and insert a saved question into the current page or a block after it (renamed when a
 * variable name is already taken).
 */
import { useEffect, useState } from 'react';
import { LayoutGridPlus, LibraryBig, Star, X } from 'lucide-react';
import type { BankBlock, Page, Question, SurveyDefinition } from '@zapx/survey-schema';
import { insertBankBlock } from '@zapx/logic-engine';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';

interface SavedQuestion {
  id: string;
  name: string;
  category: string;
  tags: string[];
  content: Question;
}

/** Every name already used for a variable in the survey. */
function usedNames(def: SurveyDefinition) {
  return new Set([
    ...def.pages.flatMap((p) => p.questions.map((q) => q.id)),
    ...(def.variables ?? []).map((v) => v.id),
    ...(def.loops ?? []).map((l) => l.id),
  ]);
}

/** A copy of a saved question with a variable name that is free in this survey. */
export function withFreeId(q: Question, def: SurveyDefinition): Question {
  const used = usedNames(def);
  if (!used.has(q.id)) return q;
  let n = 2;
  while (used.has(`${q.id}_${n}`)) n++;
  return { ...q, id: `${q.id}_${n}` };
}

/**
 * Question bank star (Kunal, 2026-12-17): a star like a bookmark on the question (or page) instead of a
 * fixed button. Clicking it marks the question and opens a pop-up to save it into the question bank.
 * The star stays filled for questions saved from this survey (remembered per browser).
 */
export function SaveQuestionToBank({ q, surveyId }: { q: Question; surveyId?: string }) {
  return (
    <BankStar
      kind="QUESTION"
      content={q}
      what={q.id}
      label={`Save question ${q.id} to the question bank`}
      defaultTitle={q.text.slice(0, 80) || q.id}
      memoryKey={surveyId ? `q:${surveyId}:${q.id}` : undefined}
    />
  );
}

/** Blueprint phase 4: save a page with all its questions as a reusable block. */
export function SavePageToBank({ page, number, surveyId }: { page: Page; number: number; surveyId?: string }) {
  return (
    <BankStar
      kind="BLOCK"
      content={{ pages: [page] }}
      what={`Page ${number} (${page.questions.length} question${page.questions.length === 1 ? '' : 's'})`}
      label={`Save page ${number} to the question bank as a block`}
      defaultTitle={page.title || `Page ${number}`}
      memoryKey={surveyId ? `p:${surveyId}:${page.id}` : undefined}
    />
  );
}

const STARRED = 'sampcode-bank-starred';

function readStarred(): Set<string> {
  try {
    const raw = window.localStorage.getItem(STARRED);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function remember(key: string) {
  try {
    const all = [...readStarred(), key].slice(-500);
    window.localStorage.setItem(STARRED, JSON.stringify([...new Set(all)]));
  } catch {
    // Private mode or storage full: the star just is not remembered after a reload.
  }
}

function BankStar({
  kind,
  content,
  what,
  label,
  defaultTitle,
  memoryKey,
}: {
  kind: 'QUESTION' | 'BLOCK';
  content: unknown;
  what: string;
  label: string;
  defaultTitle: string;
  memoryKey?: string;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setSaved(!!memoryKey && readStarred().has(memoryKey));
  }, [memoryKey]);
  const on = open || saved;
  return (
    <>
      <button
        type="button"
        className={`icon bank-star${on ? ' on' : ''}`}
        aria-label={label}
        aria-pressed={on}
        title={saved ? 'Saved in the question bank. Click to save it again.' : 'Star to save in the question bank'}
        data-testid="bank-star"
        onClick={() => setOpen(true)}
      >
        <Star size={18} aria-hidden="true" fill={on ? 'currentColor' : 'none'} />
      </button>
      {open ? (
        <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="nx-modal panel stack bank-save" role="dialog" aria-modal="true" aria-label={`Save ${what} to the question bank`}>
            <SaveToBankForm
              kind={kind}
              content={content}
              what={what}
              defaultTitle={defaultTitle}
              onSaved={() => {
                setSaved(true);
                if (memoryKey) remember(memoryKey);
              }}
              onClose={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </>
  );
}

function SaveToBankForm({
  kind,
  content,
  what,
  defaultTitle,
  onSaved,
  onClose,
}: {
  kind: 'QUESTION' | 'BLOCK';
  content: unknown;
  what: string;
  defaultTitle: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [category, setCategory] = useState('General');
  const [tags, setTags] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = useState<unknown>(null);

  const save = async () => {
    setState('saving');
    setError(null);
    try {
      await api('/library', {
        body: {
          kind,
          name: title.trim() || defaultTitle,
          category: category.trim() || 'General',
          tags: tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          content,
        },
      });
      setState('saved');
      onSaved();
    } catch (e) {
      setError(e);
      setState('idle');
    }
  };

  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (state === 'idle') void save();
      }}
    >
      <div className="row">
        <h2 style={{ margin: 0 }}>
          <Star size={18} aria-hidden="true" fill="currentColor" className="bank-star-title" /> Save {what} to the question bank
        </h2>
        <div style={{ flex: 1 }} />
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {state === 'saved' ? (
        <p className="small">Saved. Anyone in your organization can now insert it from the question bank.</p>
      ) : (
        <>
          <label className="field">
            Title in the bank
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
          </label>
          <label className="field">
            Category
            <input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="e.g. Demographics" />
          </label>
          <label className="field">
            Tags (comma separated)
            <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="e.g. age, screener" />
          </label>
        </>
      )}
      <ErrorNote error={error} />
      <div className="row" style={{ gap: 8 }}>
        {state !== 'saved' ? (
          <button type="submit" className="primary" disabled={state === 'saving'}>
            {state === 'saving' ? 'Saving…' : 'Save'}
          </button>
        ) : null}
        <button type="button" onClick={onClose}>
          {state === 'saved' ? 'Close' : 'Cancel'}
        </button>
      </div>
    </form>
  );
}

export function InsertFromBank({ def, onInsert }: { def: SurveyDefinition; onInsert: (q: Question) => void }) {
  const [items, setItems] = useState<SavedQuestion[] | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<unknown>(null);

  const show = async () => {
    setOpen(true);
    setError(null);
    try {
      setItems(await api<SavedQuestion[]>('/library?kind=QUESTION'));
    } catch (e) {
      setError(e);
    }
  };

  if (!open)
    return (
      <button
        type="button"
        className="outline-add-btn sc-add-btn sc-add-btn-secondary"
        aria-label="Add question from bank"
        title="Add a question from the question bank"
        onClick={() => void show()}
      >
        <LibraryBig size={15} aria-hidden="true" /> From bank
      </button>
    );

  const f = filter.trim().toLowerCase();
  const shown = (items ?? []).filter(
    (i) =>
      !f || i.name.toLowerCase().includes(f) || i.category.toLowerCase().includes(f) || i.tags.some((t) => t.toLowerCase().includes(f)),
  );
  return (
    <div className="flow-card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Insert from question bank</strong>
        <button type="button" className="link small" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter saved questions" />
      <ErrorNote error={error} />
      {items === null ? <p className="muted small">Loading…</p> : null}
      {items && shown.length === 0 ? <p className="muted small">{items.length ? 'Nothing matches.' : 'No saved questions yet.'}</p> : null}
      <div className="bank-picker">
        {shown.map((i) => (
          <button
            type="button"
            key={i.id}
            onClick={() => {
              onInsert(withFreeId(i.content, def));
              setOpen(false);
            }}
          >
            <strong className="small">{i.name}</strong>
            <span className="muted small">
              {i.category} · {i.content.type} · {i.content.id}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

interface SavedBlock {
  id: string;
  name: string;
  category: string;
  tags: string[];
  content: BankBlock;
}

/** Blueprint phase 4: insert a saved block of pages after a page, with clashing names renamed. */
export function InsertBlockFromBank({
  def,
  after,
  onInsert,
}: {
  def: SurveyDefinition;
  after: number;
  onInsert: (d: SurveyDefinition, renamed: Record<string, string>) => void;
}) {
  const [items, setItems] = useState<SavedBlock[] | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const show = async () => {
    setOpen(true);
    setError(null);
    try {
      setItems(await api<SavedBlock[]>('/library?kind=BLOCK'));
    } catch (e) {
      setError(e);
    }
  };
  if (!open)
    return (
      <button
        type="button"
        className="outline-add-btn sc-add-btn sc-add-btn-secondary"
        aria-label="Add block from bank"
        title="Add a block of pages from the question bank"
        onClick={() => void show()}
      >
        <LayoutGridPlus size={15} aria-hidden="true" /> Block
      </button>
    );
  return (
    <div className="flow-card stack" data-testid="insert-block">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Insert a block after {def.pages[after]?.id}</strong>
        <button type="button" className="link small" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <ErrorNote error={error} />
      {items === null ? <p className="muted small">Loading…</p> : null}
      {items && !items.length ? (
        <p className="muted small">No saved blocks yet. Select a page and save it to the bank as a block.</p>
      ) : null}
      <div className="bank-picker">
        {(items ?? []).map((i) => {
          const questions = i.content.pages.reduce((n, p) => n + p.questions.length, 0);
          return (
            <button
              type="button"
              key={i.id}
              onClick={() => {
                const r = insertBankBlock(def, i.content, after);
                onInsert(r.def, r.renamed);
                setOpen(false);
              }}
            >
              <strong className="small">{i.name}</strong>
              <span className="muted small">
                {i.category} · {i.content.pages.length} page{i.content.pages.length === 1 ? '' : 's'}, {questions} question
                {questions === 1 ? '' : 's'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
