'use client';
/**
 * Structured survey editor. It edits the canonical survey definition directly; the JSON view and
 * this editor are two views of the same object.
 */
import { ConjointForm, MaxDiffForm } from './ChoiceForms';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Experience, Option, Page, Question, QuestionType, SurveyDefinition, Theme } from '@zapx/survey-schema';
import { ThankYouPageEditor, WelcomePageEditor } from './SpecialPages';
import { MediaLibraryProvider, OptionPictureCell, QuestionMediaEditor, useHasMediaLibrary, WelcomeImageEditor } from './MediaLibrary';
import {
  BlocksEditor,
  CardSortForm,
  CleaningEditor,
  DynamicListEditor,
  HotspotForm,
  EyeTrackForm,
  LoopsEditor,
  QuotaTableBuilder,
  RecodesEditor,
  UrlVariablesEditor,
  VariablesEditor,
} from './FlowEditor';
import { InsertBlockFromBank, InsertFromBank, SavePageToBank, SaveQuestionToBank } from './QuestionBank';
import { InfoTip } from '@/components/neon/InfoTip';
import { buildFromLibrary, questionHelp, QuestionPicker, type NewTypeKey } from './QuestionLibrary';
import { catalogTypeOf } from '@zapx/survey-schema';
import { sanitizeQuestionHtml, textToHtml } from '@zapx/survey-renderer';
import { openPreviewTab, syncPreviewTab } from './PreviewTab';
import { ConditionBuilder, subjectsBefore } from './ConditionBuilder';
import { QuestionPreviewButton } from './QuestionDemo';
import { FilePlus2, GitBranch, LayoutList, List, Plus, Scissors, Search, X } from 'lucide-react';
import { TYPE_ICONS } from './questionTypeIcons';
import { SkipLogicEditor } from './SkipLogic';
import { insertPageBreak, pageBreakAfterEveryQuestion, removeAllPageBreaks, removePageBreak } from '@zapx/logic-engine';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { newQuestion } from './newQuestion';
import { ChangeQuestionType, type TypeLock } from './ChangeQuestionType';
import { toPageId, toVariableName } from '@/lib/ids';
import type { HelpKey } from '@/lib/help';
import { AnswerIconCell, SectionCoverEditor, SurveyExperienceContext, useAnswerIconDesign } from './AnswerIcons';

/** Position number (1, 2, 3…) of question `qi` on page `pi` in the survey's current order. */
export function questionNumbers(def: SurveyDefinition): (pi: number, qi: number) => number {
  const start: number[] = [];
  let n = 0;
  for (const p of def.pages) {
    start.push(n);
    n += p.questions.length;
  }
  return (pi, qi) => (start[pi] ?? 0) + qi + 1;
}

/** Question text without HTML or piping braces, for one-line labels. */
const plainLabel = (text: string) =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g, '[$1]')
    .replace(/\s+/g, ' ')
    .trim();

type Selection =
  | { kind: 'survey' }
  | { kind: 'welcome' }
  | { kind: 'thanks' }
  | { kind: 'page'; page: number }
  | { kind: 'question'; page: number; q: number };

const TYPE_LABELS: Record<QuestionType, string> = {
  single: 'Single choice',
  multi: 'Multiple choice',
  open: 'Open text',
  numeric: 'Numeric',
  grid: 'Grid',
  scale: 'Rating scale / NPS',
  ranking: 'Ranking',
  sum: 'Constant sum',
  cardsort: 'Card sort',
  hotspot: 'Image hot-spot',
  photo: 'Photo',
  signature: 'Signature',
  barcode: 'Barcode / QR code',
  maxdiff: 'MaxDiff (best-worst)',
  conjoint: 'Conjoint (choice-based)',
  eyetrack: 'Eye tracking (webcam, experimental)',
  info: 'Information',
};

function move<T>(arr: T[], from: number, to: number): T[] {
  if (to < 0 || to >= arr.length) return arr;
  const copy = [...arr];
  const [x] = copy.splice(from, 1);
  copy.splice(to, 0, x!);
  return copy;
}

export function VisualEditor({
  def,
  onChange,
  readOnly,
  surveyId,
  typeLock,
  openAll,
  startAt,
  theme,
  experience,
}: {
  def: SurveyDefinition;
  onChange: (d: SurveyDefinition) => void;
  readOnly?: boolean;
  /** The survey design, for the Welcome and Thank you page previews. */
  theme?: Theme;
  /** Brand & topic design (ADR 0102): answer icon pickers when it shows answer icons. */
  experience?: Experience;
  /** Enables media uploads and pickers. */
  surveyId?: string;
  /** Published question types and responses: a question with collected answers keeps its type. */
  typeLock?: TypeLock;
  /** After a JSON / XML import: every outline page opens, so all the questions are listed at once. */
  openAll?: boolean;
  /** After an import: the question (by ID) to select first, normally the first new one. */
  startAt?: string;
}) {
  useEffect(() => {
    if (!surveyId) return;
    const t = setTimeout(() => syncPreviewTab(surveyId, def), 250);
    return () => clearTimeout(t);
  }, [surveyId, def]);
  const editor = (
    <Editor
      def={def}
      onChange={onChange}
      readOnly={readOnly}
      surveyId={surveyId}
      typeLock={typeLock}
      openAll={openAll}
      startAt={startAt}
      theme={theme}
    />
  );
  return (
    <SurveyExperienceContext.Provider value={experience ?? null}>
      {surveyId ? (
        <MediaLibraryProvider surveyId={surveyId} readOnly={!!readOnly}>
          {editor}
        </MediaLibraryProvider>
      ) : (
        editor
      )}
    </SurveyExperienceContext.Provider>
  );
}

/** Per-question switch for answer icons (only shown when the survey's brand design has them on). */
function AnswerIconSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  if (!useAnswerIconDesign()) return null;
  return (
    <label className="sc-toggle-row" style={{ margin: '4px 0 8px' }}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} data-testid="question-answer-icons" />
      <span>
        Show answer icons
        <span className="muted small">
          Icons that match the answers, from Design → Brand &amp; topic. Pick your own in the Icon column.
        </span>
      </span>
    </label>
  );
}

/** The builder's opening selection: the remembered one if it still exists, else the first question. */
function initialSelection(def: SurveyDefinition, surveyId?: string): Selection {
  const first: Selection = def.pages[0]?.questions.length ? { kind: 'question', page: 0, q: 0 } : { kind: 'survey' };
  if (!surveyId || typeof window === 'undefined') return first;
  try {
    const saved = JSON.parse(window.localStorage.getItem(`sampcode-builder-sel:${surveyId}`) ?? 'null') as Selection | null;
    if (!saved) return first;
    if (saved.kind === 'survey' || saved.kind === 'welcome' || saved.kind === 'thanks') return saved;
    const page = def.pages[saved.page];
    if (!page) return first;
    if (saved.kind === 'page') return saved;
    return page.questions[saved.q] ? saved : first;
  } catch {
    return first;
  }
}

function Editor({
  def,
  onChange,
  readOnly,
  surveyId,
  typeLock,
  openAll,
  startAt,
  theme,
}: {
  def: SurveyDefinition;
  onChange: (d: SurveyDefinition) => void;
  readOnly?: boolean;
  surveyId?: string;
  typeLock?: TypeLock;
  openAll?: boolean;
  startAt?: string;
  theme?: Theme;
}) {
  // Opens on the question the user worked on last in this survey (remembered per browser), else the first
  // question, so opening a draft from the dashboard lands in the question list (Kunal, 2026-12-16).
  // After an import it opens on the first imported question instead (Kunal, 2026-12-31).
  const [sel, setSel] = useState<Selection>(() => {
    if (startAt) {
      for (let pi = 0; pi < def.pages.length; pi++) {
        const qi = def.pages[pi]!.questions.findIndex((q) => q.id === startAt);
        if (qi >= 0) return { kind: 'question', page: pi, q: qi };
      }
    }
    return openAll && def.pages[0]?.questions.length ? { kind: 'question', page: 0, q: 0 } : initialSelection(def, surveyId);
  });
  useEffect(() => {
    if (!surveyId) return;
    try {
      window.localStorage.setItem(`sampcode-builder-sel:${surveyId}`, JSON.stringify(sel));
    } catch {
      // Private mode or storage full: the builder still works, it just opens on the first question.
    }
  }, [sel, surveyId]);
  // The question type picker (Kunal, 2026-12-16): for a new question on a page, or the first question of a new page.
  // A new question goes right after the question chosen under "Next to" (`at`, an index into `slots`).
  const [picker, setPicker] = useState<{ mode: 'question'; at: number } | { mode: 'page' } | null>(null);
  // Outline pages are compact (page name + question labels) until "+" opens one to show IDs, types and its links.
  const [open, setOpen] = useState<ReadonlySet<number>>(() =>
    openAll ? new Set(def.pages.map((_, i) => i)) : new Set('page' in sel ? [sel.page] : []),
  );
  const toggleOpen = (pi: number) =>
    setOpen((cur) => {
      const next = new Set(cur);
      if (next.has(pi)) next.delete(pi);
      else next.add(pi);
      return next;
    });
  const allOpen = def.pages.length > 0 && def.pages.every((_, i) => open.has(i));
  const build = (key: NewTypeKey) => buildFromLibrary(def, key, (t, id) => newQuestion(id, t));

  const setPages = (pages: Page[]) => onChange({ ...def, pages });
  const setPage = (pi: number, page: Page) => setPages(def.pages.map((p, i) => (i === pi ? page : p)));
  const setQuestion = (pi: number, qi: number, q: Question) =>
    setPage(pi, { ...def.pages[pi]!, questions: def.pages[pi]!.questions.map((x, i) => (i === qi ? q : x)) });

  const addPage = (key: NewTypeKey) => {
    const ids = new Set(def.pages.map((p) => p.id));
    let n = def.pages.length + 1;
    while (ids.has(`P${n}`)) n++;
    setPages([...def.pages, { id: `P${n}`, questions: build(key) }]);
    setSel({ kind: 'question', page: def.pages.length, q: 0 });
    setOpen((cur) => new Set(cur).add(def.pages.length));
  };
  /** Adds the question(s) of a type right after question `qi` of page `pi` (at the end of the page by default). */
  const addQuestion = (pi: number, key: NewTypeKey, qi = def.pages[pi]!.questions.length - 1) => {
    const page = def.pages[pi]!;
    const questions = [...page.questions];
    questions.splice(qi + 1, 0, ...build(key));
    setPage(pi, { ...page, questions });
    setSel({ kind: 'question', page: pi, q: qi + 1 });
  };
  /**
   * Question numbers (Kunal, 2026-12-16): the position of each question in the current order, 1, 2, 3…
   * It is not the question ID: IDs (Q1, AGE…) never change by themselves, because answers and logic use them.
   */
  const numberOf = questionNumbers(def);
  /** Every question in order: where a new question can go ("Next to", Kunal 2026-12-16). */
  const slots = def.pages.flatMap((p, pi) =>
    p.questions.map((q, qi) => ({
      page: pi,
      q: qi,
      label: `${numberOf(pi, qi)}. ${plainLabel(q.text).slice(0, 60) || q.id} (ID ${q.id}, Page ${pi + 1})`,
    })),
  );
  /** The slot of the last question of a page (the last question of the survey when left out). */
  const lastSlot = (pi?: number) => {
    if (pi === undefined) return Math.max(0, slots.length - 1);
    let i = slots.length - 1;
    while (i > 0 && slots[i]!.page !== pi) i--;
    return Math.max(0, i);
  };

  const selected = sel.kind === 'question' ? def.pages[sel.page]?.questions[sel.q] : sel.kind === 'page' ? def.pages[sel.page] : undefined;

  // Page breaks (Kunal, 2026-12-17): split a page after a question, or join a page to the one before it.
  const [breakNote, setBreakNote] = useState<string | null>(null);
  const addBreak = (pi: number, qi: number) => {
    onChange(insertPageBreak(def, pi, qi));
    setBreakNote(null);
    setSel({ kind: 'question', page: pi + 1, q: 0 });
    setOpen((cur) => new Set([...cur].map((x) => (x > pi ? x + 1 : x))).add(pi).add(pi + 1));
  };
  const joinPage = (pi: number) => {
    const r = removePageBreak(def, pi);
    if (r.blocked) {
      setBreakNote(`The page break cannot be removed: ${r.blocked}`);
      return;
    }
    onChange(r.def);
    setBreakNote(
      r.removedBlocks.length ? `Randomized block ${r.removedBlocks.join(', ')} had fewer than 2 pages left and was removed.` : null,
    );
    setSel({ kind: 'page', page: pi - 1 });
    setOpen((cur) => new Set([...cur].filter((x) => x !== pi).map((x) => (x > pi ? x - 1 : x))).add(pi - 1));
  };

  // Issue #262: every question on its own page in one click, and the way back.
  const confirm = useConfirm();
  const questionCount = def.pages.reduce((n, p) => n + p.questions.length, 0);
  const canBreakAll = def.pages.some((p) => p.questions.length > 1);
  const breakEveryQuestion = async () => {
    const ok = await confirm({
      title: 'Put every question on its own page?',
      message: `A page break goes after each of the ${questionCount} questions, so respondents see one question per screen. Question order, numbering and logic stay the same. Existing page breaks are kept, and you can undo this.`,
      confirmLabel: 'Add page breaks',
    });
    if (!ok) return;
    const r = pageBreakAfterEveryQuestion(def);
    onChange(r.def);
    setBreakNote(`Added ${r.added} page break${r.added === 1 ? '' : 's'}: every question now has its own page.`);
    setOpen(new Set());
  };
  const removeAllBreaks = async () => {
    const ok = await confirm({
      title: 'Remove all page breaks?',
      message:
        'All pages are joined into one, in the same order. A page’s display condition moves onto its questions, so the same people still see them. Page breaks around loops and randomized blocks are kept. You can undo this.',
      confirmLabel: 'Remove page breaks',
      tone: 'danger',
    });
    if (!ok) return;
    const r = removeAllPageBreaks(def);
    onChange(r.def);
    const notes = [`Removed ${r.removed} page break${r.removed === 1 ? '' : 's'}.`];
    if (r.kept.length) notes.push(`Kept ${r.kept.length}: ${r.kept.join(' ')}`);
    if (r.removedBlocks.length) notes.push(`Randomized block ${r.removedBlocks.join(', ')} had fewer than 2 pages left and was removed.`);
    setBreakNote(notes.join(' '));
    setSel({ kind: 'page', page: 0 });
    setOpen(new Set([0]));
  };

  // Compact list (Kunal, 2027-01-02): every question on one line (number, type icon, short text), without the
  // page cards, page break tools and add buttons, so any question is a short scroll away. Remembered per browser.
  const [view, setView] = useState<'list' | 'pages'>(() => {
    if (typeof window === 'undefined') return 'list';
    try {
      return window.localStorage.getItem('sampcode.builder.outline-view') === 'pages' ? 'pages' : 'list';
    } catch {
      return 'list';
    }
  });
  const chooseView = (v: 'list' | 'pages') => {
    setView(v);
    try {
      window.localStorage.setItem('sampcode.builder.outline-view', v);
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
  };
  const [find, setFind] = useState('');
  const findText = find.trim().toLowerCase();
  const matches = (q: Question, n: number) =>
    !findText || String(n) === findText || q.id.toLowerCase().includes(findText) || plainLabel(q.text).toLowerCase().includes(findText);
  // The outline keeps the item being edited in sight: it scrolls inside itself to the selection. When the finder is cleared
  // and the whole list comes back, the page follows too, because the outline can reach below the window; never further than
  // the outline's own top, so the finder stays in sight.
  const finding = findText !== '';
  const wasFinding = useRef(false);
  const navRef = useRef<HTMLElement>(null);
  const selKey = sel.kind === 'question' ? `q${sel.page}.${sel.q}` : sel.kind === 'page' ? `p${sel.page}` : sel.kind;
  useEffect(() => {
    const cleared = wasFinding.current && !finding;
    wasFinding.current = finding;
    const nav = navRef.current;
    const el = nav?.querySelector<HTMLElement>('[data-sel="true"]');
    if (!nav || !el) return;
    const top = el.getBoundingClientRect().top - nav.getBoundingClientRect().top + nav.scrollTop;
    if (top < nav.scrollTop + 8 || top + el.offsetHeight > nav.scrollTop + nav.clientHeight - 8) {
      nav.scrollTop = Math.max(0, top - nav.clientHeight / 3);
    }
    if (!cleared) return;
    const below = el.getBoundingClientRect().bottom + 8 - window.innerHeight;
    const room = nav.getBoundingClientRect().top - 72;
    if (below > 0 && room > 0) window.scrollBy({ top: Math.min(below, room) });
  }, [selKey, view, finding]);
  // Picking another item shows its editor from the top, even when the page was scrolled down a long question.
  const formRef = useRef<HTMLElement>(null);
  const firstSel = useRef(true);
  useEffect(() => {
    if (firstSel.current) {
      firstSel.current = false;
      return;
    }
    const top = formRef.current?.getBoundingClientRect().top;
    if (top !== undefined && top < 0) window.scrollBy({ top: top - 80 });
  }, [selKey]);

  // Drag and drop in the outline: pages reorder; questions move within or across pages.
  const [drag, setDrag] = useState<{ page: number; q?: number } | null>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const dropQuestion = (toPage: number, toIndex: number) => {
    if (!drag || drag.q === undefined) return;
    const q = def.pages[drag.page]!.questions[drag.q]!;
    if (drag.page === toPage && def.pages[drag.page]!.questions.length === 1) return;
    let pages = def.pages.map((p, i) => (i === drag.page ? { ...p, questions: p.questions.filter((_, j) => j !== drag.q) } : p));
    const target = drag.page === toPage && drag.q < toIndex ? toIndex - 1 : toIndex;
    pages = pages.map((p, i) =>
      i === toPage ? { ...p, questions: [...p.questions.slice(0, target), q, ...p.questions.slice(target)] } : p,
    );
    // A page left empty by the move is removed.
    const emptied = pages.findIndex((p) => p.questions.length === 0);
    if (emptied >= 0) pages = pages.filter((_, i) => i !== emptied);
    setPages(pages);
    const newPage = emptied >= 0 && emptied < toPage ? toPage - 1 : toPage;
    setSel({ kind: 'question', page: newPage, q: target });
  };
  const dndProps = (key: string, start: { page: number; q?: number }, onDrop: () => void) =>
    readOnly
      ? {}
      : {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', key);
            setDrag(start);
          },
          onDragEnd: () => {
            setDrag(null);
            setDropAt(null);
          },
          onDragOver: (e: React.DragEvent) => {
            if (!drag) return;
            e.preventDefault();
            setDropAt(key);
          },
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            onDrop();
            setDrag(null);
            setDropAt(null);
          },
        };

  return (
    <div className="editor" style={{ gridTemplateColumns: '260px minmax(0,1fr)' }}>
      <nav className={`panel outline outline-view-${view}`} aria-label="Survey outline" ref={navRef} data-testid="builder-outline">
        <button
          className={`item ${sel.kind === 'survey' ? 'selected' : ''}`}
          onClick={() => setSel({ kind: 'survey' })}
          title="Survey settings: texts, terminations, quotas, link variables, calculated variables, recodes, cleaning, loops and blocks"
        >
          <span className="outline-label">Survey settings</span>
        </button>
        {!readOnly ? (
          <div className="outline-pane outline-new-question" data-testid="new-question-pane">
            <button
              type="button"
              className="primary outline-add-btn"
              onClick={() => setPicker({ mode: 'question', at: lastSlot() })}
              data-testid="new-question"
            >
              <Plus size={16} aria-hidden="true" /> New question
            </button>
            <span className="muted small">
              Opens the list of question types. The new question goes after the last question; you can choose another place.
            </span>
          </div>
        ) : null}
        <div className="row outline-view-switch" role="group" aria-label="Outline view">
          <button
            type="button"
            className="small"
            aria-pressed={view === 'list'}
            onClick={() => chooseView('list')}
            title="Every question on one line: number, type and short text"
            data-testid="outline-view-list"
          >
            <List size={14} aria-hidden="true" /> List
          </button>
          <button
            type="button"
            className="small"
            aria-pressed={view === 'pages'}
            onClick={() => chooseView('pages')}
            title="Questions grouped in page cards, with page breaks and add buttons"
            data-testid="outline-view-pages"
          >
            <LayoutList size={14} aria-hidden="true" /> Pages
          </button>
        </div>
        {view === 'list' && questionCount > 6 ? (
          <label className="outline-find">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find a question (number, ID or text)"
              aria-label="Find a question"
              data-testid="outline-find"
            />
          </label>
        ) : null}
        {view === 'pages' ? (
          <div className="row outline-hint">
            <span className="muted small">{readOnly ? '+ shows details' : 'Drag to reorder'}</span>
            {def.pages.length ? (
              <button
                className="link small outline-all"
                aria-expanded={allOpen}
                onClick={() => setOpen(allOpen ? new Set() : new Set(def.pages.map((_, i) => i)))}
              >
                {allOpen ? 'Collapse all' : 'Expand all'}
              </button>
            ) : null}
          </div>
        ) : null}
        {!readOnly && questionCount > 1 && view === 'pages' ? (
          <div className="row outline-break-tools" data-testid="page-break-tools">
            <button
              type="button"
              className="small"
              onClick={() => void breakEveryQuestion()}
              disabled={!canBreakAll}
              title={canBreakAll ? 'Puts each question on a separate page in one click' : 'Every question already has its own page'}
            >
              <Scissors size={14} aria-hidden="true" /> Page break after every question
            </button>
            {def.pages.length > 1 ? (
              <button type="button" className="link small" onClick={() => void removeAllBreaks()}>
                Remove all page breaks
              </button>
            ) : null}
          </div>
        ) : null}
        {breakNote ? (
          <p className="small nx-note" role="status" data-testid="page-break-note">
            {breakNote}
          </p>
        ) : null}
        <button
          type="button"
          className={`item outline-special ${sel.kind === 'welcome' ? 'selected' : ''}`}
          onClick={() => setSel({ kind: 'welcome' })}
          data-sel={sel.kind === 'welcome' || undefined}
          data-testid="outline-welcome-page"
        >
          <span className="outline-label">Welcome page</span>
          <span className={`outline-special-state small ${def.intro?.enabled ? 'on' : ''}`}>{def.intro?.enabled ? 'On' : 'Off'}</span>
        </button>
        {view === 'list' ? (
          <ol className="outline-list" data-testid="outline-list">
            {def.pages.map((p, pi) => {
              const rows = p.questions.map((q, qi) => ({ q, qi, n: numberOf(pi, qi) })).filter((r) => matches(r.q, r.n));
              if (findText && !rows.length) return null;
              return [
                pi > 0 || p.title || p.condition ? (
                  <li key={`p${pi}`} className="outline-list-page">
                    <button
                      type="button"
                      className={`outline-list-break${sel.kind === 'page' && sel.page === pi ? ' selected' : ''}${dropAt === `p${pi}` ? ' drop-target' : ''}`}
                      data-sel={(sel.kind === 'page' && sel.page === pi) || undefined}
                      onClick={() => setSel({ kind: 'page', page: pi })}
                      title={`Page ${pi + 1}${p.title ? ` · ${plainLabel(p.title)}` : ''}${p.condition ? ` · shown only if ${p.condition}` : ''}: open the page settings`}
                      {...dndProps(`p${pi}`, { page: pi }, () => {
                        // Dropped on the page divider: the question becomes the first of that page.
                        if (drag?.q !== undefined) dropQuestion(pi, 0);
                      })}
                      draggable={false}
                    >
                      <span className="outline-break-line" aria-hidden="true" />
                      <span>
                        Page {pi + 1}
                        {p.condition ? ' · if' : ''}
                      </span>
                      <span className="outline-break-line" aria-hidden="true" />
                    </button>
                  </li>
                ) : null,
                ...rows.map(({ q, qi, n }) => {
                  const Icon = TYPE_ICONS[q.type];
                  const on = sel.kind === 'question' && sel.page === pi && sel.q === qi;
                  return (
                    <li key={`q${pi}.${qi}`}>
                      <button
                        type="button"
                        className={`item q-row${on ? ' selected' : ''}${dropAt === `q${pi}.${qi}` ? ' drop-target' : ''}`}
                        data-sel={on || undefined}
                        aria-current={on ? 'true' : undefined}
                        onClick={() => setSel({ kind: 'question', page: pi, q: qi })}
                        title={`Question ${n} · ID ${q.id} · ${plainLabel(q.text)} (${TYPE_LABELS[q.type]})${q.condition ? ` · shown only if ${q.condition}` : ''}`}
                        aria-label={`${n}. ${q.id} ${plainLabel(q.text)}`}
                        data-testid="outline-list-question"
                        {...dndProps(`q${pi}.${qi}`, { page: pi, q: qi }, () => {
                          if (drag?.q !== undefined) dropQuestion(pi, qi);
                        })}
                      >
                        <span className="outline-num" aria-hidden="true">
                          {n}.
                        </span>
                        <Icon size={14} aria-hidden="true" className="outline-type-icon" />
                        <span className="outline-label outline-qtext">{plainLabel(q.text) || q.id}</span>
                        {q.condition ? (
                          <span className="outline-if" aria-hidden="true">
                            if
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                }),
              ];
            })}
            {findText && !def.pages.some((p, pi) => p.questions.some((q, qi) => matches(q, numberOf(pi, qi)))) ? (
              <li className="muted small outline-list-none">No question matches “{find.trim()}”.</li>
            ) : null}
          </ol>
        ) : null}
        {view === 'pages' &&
          def.pages.map((p, pi) => (
            <div key={pi} className="outline-page-wrap">
              {pi > 0 ? (
                <div className="outline-break" data-testid="outline-page-break">
                  <span className="outline-break-line" aria-hidden="true" />
                  <span className="small muted">Page break</span>
                  {!readOnly ? (
                    <button
                      type="button"
                      className="link small"
                      title={`Remove this page break: the questions of page ${pi + 1} join page ${pi}`}
                      aria-label={`Remove page break before page ${pi + 1}`}
                      onClick={() => joinPage(pi)}
                    >
                      Remove
                    </button>
                  ) : null}
                  <span className="outline-break-line" aria-hidden="true" />
                </div>
              ) : null}
              <div
                className={`outline-page${'page' in sel && sel.page === pi ? ' current' : ''}${open.has(pi) ? ' open' : ''}`}
                data-testid="outline-page"
              >
                <div className="outline-page-head">
                  <button
                    title={`Page ${pi + 1}${p.title ? ` · ${plainLabel(p.title)}` : ''} (ID ${p.id})${p.condition ? ` · shown only if ${p.condition}` : ''}`}
                    className={`item page ${sel.kind === 'page' && sel.page === pi ? 'selected' : ''}${dropAt === `p${pi}` ? ' drop-target' : ''}`}
                    data-sel={(sel.kind === 'page' && sel.page === pi) || undefined}
                    onClick={() => setSel({ kind: 'page', page: pi })}
                    {...dndProps(`p${pi}`, { page: pi }, () => {
                      if (!drag) return;
                      if (drag.q === undefined) {
                        setPages(move(def.pages, drag.page, pi));
                        setSel({ kind: 'page', page: pi });
                      } else dropQuestion(pi, def.pages[pi]!.questions.length);
                    })}
                  >
                    <span className="outline-label">
                      Page {pi + 1}
                      {p.title ? <span className="outline-sub"> · {plainLabel(p.title)}</span> : null}
                    </span>
                    {p.condition ? (
                      <span className="type" title={`Shown only if ${p.condition}`}>
                        if
                      </span>
                    ) : null}
                  </button>
                  <button
                    className="outline-toggle"
                    aria-expanded={open.has(pi)}
                    aria-label={`${open.has(pi) ? 'Collapse' : 'Expand'} Page ${pi + 1}`}
                    title={open.has(pi) ? 'Hide question IDs, types and page links' : 'Show question IDs, types and page links'}
                    onClick={() => toggleOpen(pi)}
                  >
                    {open.has(pi) ? '−' : '+'}
                  </button>
                </div>
                {p.questions
                  .map((q, qi) => (
                    <button
                      key={qi}
                      className={`item q ${sel.kind === 'question' && sel.page === pi && sel.q === qi ? 'selected' : ''}${dropAt === `q${pi}.${qi}` ? ' drop-target' : ''}`}
                      data-sel={(sel.kind === 'question' && sel.page === pi && sel.q === qi) || undefined}
                      aria-current={sel.kind === 'question' && sel.page === pi && sel.q === qi ? 'true' : undefined}
                      onClick={() => setSel({ kind: 'question', page: pi, q: qi })}
                      title={`Question ${numberOf(pi, qi)} · ID ${q.id} · ${plainLabel(q.text)} (${TYPE_LABELS[q.type]})${q.condition ? ` · shown only if ${q.condition}` : ''}`}
                      aria-label={`${q.id} ${plainLabel(q.text)}`}
                      {...dndProps(`q${pi}.${qi}`, { page: pi, q: qi }, () => {
                        if (drag?.q !== undefined) dropQuestion(pi, qi);
                      })}
                    >
                      <span className="outline-num" aria-hidden="true">
                        {numberOf(pi, qi)}.
                      </span>
                      <span className="mono outline-id">{q.id}</span>
                      <span className="outline-label outline-qtext">{plainLabel(q.text) || q.id}</span>
                      <span className="type outline-type">{q.type}</span>
                    </button>
                  ))
                  .flatMap((el, qi) =>
                    !readOnly && open.has(pi) && qi < p.questions.length - 1
                      ? [
                          el,
                          <button
                            key={`brk${qi}`}
                            type="button"
                            className="link small outline-add-break"
                            aria-label={`Insert page break after question ${numberOf(pi, qi)}`}
                            title="Questions after this point move to a new page"
                            onClick={() => addBreak(pi, qi)}
                          >
                            <Scissors size={12} aria-hidden="true" /> page break here
                          </button>,
                        ]
                      : [el],
                  )}
                {!readOnly ? (
                  <div className="outline-actions">
                    <button
                      type="button"
                      className="outline-add-btn sc-add-btn sc-add-btn-main"
                      aria-label="Add question"
                      onClick={() => setPicker({ mode: 'question', at: lastSlot(pi) })}
                    >
                      <Plus size={15} aria-hidden="true" /> Question
                    </button>
                    <InsertFromBank
                      def={def}
                      onInsert={(q) => {
                        setPage(pi, { ...p, questions: [...p.questions, q] });
                        setSel({ kind: 'question', page: pi, q: p.questions.length });
                      }}
                    />
                    <InsertBlockFromBank
                      def={def}
                      after={pi}
                      onInsert={(d) => {
                        onChange(d);
                        setSel({ kind: 'page', page: pi + 1 });
                      }}
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        <button
          type="button"
          className={`item outline-special ${sel.kind === 'thanks' ? 'selected' : ''}`}
          onClick={() => setSel({ kind: 'thanks' })}
          data-sel={sel.kind === 'thanks' || undefined}
          data-testid="outline-thank-you-page"
        >
          <span className="outline-label">Thank you page</span>
          <span className={`outline-special-state small ${def.outro?.enabled ? 'on' : ''}`}>{def.outro?.enabled ? 'On' : 'Off'}</span>
        </button>
        {!readOnly ? (
          <div className="outline-pane outline-new-page" data-testid="new-page-pane">
            <span className="outline-pane-title">Pages</span>
            <button type="button" className="outline-add-btn" onClick={() => setPicker({ mode: 'page' })} data-testid="new-page">
              <FilePlus2 size={16} aria-hidden="true" /> New page
            </button>
            <span className="muted small">A page is one screen. Respondents see its questions together, then click Next.</span>
          </div>
        ) : null}
        {picker ? (
          <QuestionPicker
            forNewPage={picker.mode === 'page'}
            pages={picker.mode === 'question' ? slots.map((x) => x.label) : undefined}
            page={picker.mode === 'question' ? picker.at : undefined}
            onPage={(i) => setPicker({ mode: 'question', at: i })}
            onPick={(k) => {
              const slot = picker.mode === 'question' ? slots[picker.at] : undefined;
              if (picker.mode === 'page' || !slot) addPage(k);
              else addQuestion(slot.page, k, slot.q);
              setPicker(null);
            }}
            onClose={() => setPicker(null)}
          />
        ) : null}
      </nav>

      <section className="panel stack" ref={formRef}>
        <fieldset disabled={readOnly} style={{ border: 0, padding: 0, margin: 0 }} className="stack">
          {sel.kind === 'survey' ? <SurveySettings def={def} onChange={onChange} /> : null}
          {sel.kind === 'welcome' ? <WelcomePageEditor def={def} onChange={onChange} theme={theme} /> : null}
          {sel.kind === 'thanks' ? <ThankYouPageEditor def={def} onChange={onChange} theme={theme} /> : null}
          {sel.kind === 'page' && selected ? (
            <PageForm
              key={`page-${sel.page}`}
              def={def}
              index={sel.page}
              page={selected as Page}
              onChange={(p) => setPage(sel.page, p)}
              onJoin={sel.page > 0 && !readOnly ? () => joinPage(sel.page) : undefined}
              bankStar={!readOnly ? <SavePageToBank page={selected as Page} number={sel.page + 1} surveyId={surveyId} /> : null}
              onMove={(d) => {
                setPages(move(def.pages, sel.page, sel.page + d));
                setSel({ kind: 'page', page: Math.max(0, Math.min(def.pages.length - 1, sel.page + d)) });
              }}
              onDelete={
                def.pages.length > 1
                  ? () => {
                      setPages(def.pages.filter((_, i) => i !== sel.page));
                      setSel({ kind: 'survey' });
                    }
                  : undefined
              }
            />
          ) : null}
          {sel.kind === 'question' && selected ? (
            <QuestionForm
              key={`q-${sel.page}-${sel.q}`}
              q={selected as Question}
              def={def}
              at={{ page: sel.page, question: sel.q }}
              number={numberOf(sel.page, sel.q)}
              canSave={!readOnly}
              surveyId={surveyId}
              onChange={(q) => setQuestion(sel.page, sel.q, q)}
              onDefChange={readOnly ? undefined : onChange}
              typeLock={typeLock}
              theme={theme}
              onPageBreak={!readOnly && sel.q < def.pages[sel.page]!.questions.length - 1 ? () => addBreak(sel.page, sel.q) : undefined}
              onAddFollowUp={(q, follow) => {
                const page = def.pages[sel.page]!;
                const questions = page.questions.map((x, i) => (i === sel.q ? q : x));
                questions.splice(sel.q + 1, 0, follow);
                setPage(sel.page, { ...page, questions });
              }}
              onMove={(d) => {
                const page = def.pages[sel.page]!;
                setPage(sel.page, { ...page, questions: move(page.questions, sel.q, sel.q + d) });
                setSel({ ...sel, q: Math.max(0, Math.min(page.questions.length - 1, sel.q + d)) });
              }}
              onDelete={
                def.pages[sel.page]!.questions.length > 1
                  ? () => {
                      const page = def.pages[sel.page]!;
                      setPage(sel.page, { ...page, questions: page.questions.filter((_, i) => i !== sel.q) });
                      setSel({ kind: 'page', page: sel.page });
                    }
                  : undefined
              }
            />
          ) : null}
        </fieldset>
      </section>
    </div>
  );
}

function Text({
  label,
  value,
  onChange,
  mono,
  placeholder,
  area,
  rows = 3,
}: {
  label: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  mono?: boolean;
  placeholder?: string;
  area?: boolean;
  rows?: number;
}) {
  return (
    <label className="field">
      {label}
      {area ? (
        <textarea
          rows={rows}
          value={value ?? ''}
          placeholder={placeholder}
          style={mono ? undefined : { fontFamily: 'inherit', fontSize: 14 }}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        />
      ) : (
        <input
          className={mono ? 'mono' : undefined}
          value={value ?? ''}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
        />
      )}
    </label>
  );
}

function Num({ label, value, onChange }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void }) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        style={{ width: 120 }}
      />
    </label>
  );
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}

/**
 * Studio feedback V2: an optional setting stays out of the way as a small "+ Add ..." button until it
 * is used. Once set it shows with a × to remove it.
 */
function Optional({
  label,
  present,
  onRemove,
  children,
}: {
  label: string;
  present: boolean;
  onRemove: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(present);
  if (!open && !present)
    return (
      <button type="button" className="link small optional-add" onClick={() => setOpen(true)}>
        + Add {label.toLowerCase()}
      </button>
    );
  return (
    <div className="optional-field">
      {children}
      <button
        type="button"
        className="icon optional-remove"
        aria-label={`Remove ${label.toLowerCase()}`}
        title={`Remove ${label.toLowerCase()}`}
        onClick={() => {
          onRemove();
          setOpen(false);
        }}
      >
        ×
      </button>
    </div>
  );
}

/** An ID box that fixes what is typed (spaces become _, other characters are dropped) and says so. */
function IdField({
  label,
  value,
  toSafe,
  onChange,
}: {
  label: string;
  value: string;
  toSafe: (text: string) => string;
  onChange: (v: string) => void;
}) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <label className="field">
      {label}
      <input
        className="mono"
        value={value}
        maxLength={64}
        onChange={(e) => {
          const typed = e.target.value;
          const safe = toSafe(typed);
          setNote(safe !== typed ? 'Spaces become _ and other symbols are left out.' : null);
          onChange(safe);
        }}
      />
      {note ? <span className="muted small">{note}</span> : null}
      {!value ? <span className="error-text small">An ID is needed.</span> : null}
    </label>
  );
}

const CONDITION_HELP = 'Logic, e.g. Q1 = 2 and AGE >= 18 · selected(Q3, 1, 2) · Q5.r1 >= 4 · RANK.2 == 1 · answered(Q2)';

/**
 * The optional survey settings (terminations, quotas, variables…) as one row of tabs with a + sign
 * each (Kunal, 2026-12-16): press a tab to open that setting alone, press it again to close it. The
 * explanation lives in the (i) card, so the settings themselves stay short.
 */
function MoreOptions({ items }: { items: Array<{ title: string; help: HelpKey; count: number; body: ReactNode }> }) {
  const [open, setOpen] = useState<string | null>(null);
  const current = items.find((i) => i.title === open) ?? null;
  const slug = (t: string) => t.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className="nx-more-options" data-testid="more-options">
      <div className="nx-more-tabs" role="group" aria-label="More options">
        {items.map((i) => {
          const on = i.title === open;
          return (
            <span key={i.title} data-testid={`more-${slug(i.title)}`}>
              <button
                type="button"
                className={`nx-more-tab${on ? ' on' : ''}`}
                aria-expanded={on}
                onClick={() => setOpen(on ? null : i.title)}
              >
                <span className="nx-more-sign" aria-hidden="true">
                  {on ? '−' : '+'}
                </span>
                {i.title}
                {i.count ? <span className="badge small">{i.count}</span> : null}
              </button>
            </span>
          );
        })}
      </div>
      {current ? (
        <section className="nx-more-body stack" aria-label={current.title} data-testid="more-option-body">
          <h3 className="nx-more-title">
            {current.title}
            <InfoTip k={current.help} />
          </h3>
          {current.body}
        </section>
      ) : null}
    </div>
  );
}

function SurveySettings({ def, onChange }: { def: SurveyDefinition; onChange: (d: SurveyDefinition) => void }) {
  return (
    <>
      <h2>
        Survey settings
        <InfoTip k="section.surveySettings" />
      </h2>
      <Text label="Title" value={def.title} onChange={(v) => onChange({ ...def, title: v ?? '' })} />
      <Text
        label={def.intro?.enabled ? 'Welcome text (welcome page)' : 'Welcome text (first page)'}
        area
        value={def.welcome}
        onChange={(v) => onChange({ ...def, welcome: v })}
      />
      <WelcomeImageEditor image={def.welcomeImage} onChange={(welcomeImage) => onChange({ ...def, welcomeImage })} />
      <p className="muted small" style={{ margin: 0 }} data-testid="special-pages-note">
        The Welcome page and the Thank you page are the first and last items of the outline.
      </p>
      <Text
        label={def.outro?.enabled ? 'Thank-you text (when the Thank you page has no content)' : 'Thank-you text (completes)'}
        area
        value={def.thankYou}
        onChange={(v) => onChange({ ...def, thankYou: v })}
      />
      <div className="row">
        <Check
          label="Allow respondents to go back"
          value={def.settings.allowBack}
          onChange={(v) => onChange({ ...def, settings: { ...def.settings, allowBack: v } })}
        />
        <Check
          label="Show progress bar"
          value={def.settings.showProgress}
          onChange={(v) => onChange({ ...def, settings: { ...def.settings, showProgress: v } })}
        />
      </div>
      <h2 style={{ marginTop: 12 }}>
        More options
        <InfoTip k="section.moreOptions" />
      </h2>
      <MoreOptions
        items={[
          {
            title: 'Terminations',
            help: 'section.terminations',
            count: def.terminations.length,
            body: (
              <>
                <p className="muted small">Checked after every page. The first matching rule ends the interview. {CONDITION_HELP}</p>
                <table className="data list-editor">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Condition</th>
                      <th>Status</th>
                      <th>Label</th>
                      <th title="Shown on the end page when this rule ends the interview. Empty: the standard message.">
                        Message to respondent
                      </th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {def.terminations.map((t, i) => (
                      <tr key={i}>
                        <td>
                          <input
                            className="mono"
                            value={t.id}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                terminations: def.terminations.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="mono"
                            value={t.condition}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                terminations: def.terminations.map((x, j) => (j === i ? { ...x, condition: e.target.value } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <select
                            value={t.status}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                terminations: def.terminations.map((x, j) =>
                                  j === i ? { ...x, status: e.target.value as 'terminate' } : x,
                                ),
                              })
                            }
                          >
                            <option value="terminate">terminate</option>
                            <option value="quality_fail">quality fail</option>
                          </select>
                        </td>
                        <td>
                          <input
                            value={t.label ?? ''}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                terminations: def.terminations.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            value={t.message ?? ''}
                            placeholder="Standard message"
                            aria-label={`Message to respondent for ${t.id}`}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                terminations: def.terminations.map((x, j) =>
                                  j === i ? { ...x, message: e.target.value || undefined } : x,
                                ),
                              })
                            }
                          />
                        </td>
                        <td>
                          <button
                            className="link danger"
                            onClick={() => onChange({ ...def, terminations: def.terminations.filter((_, j) => j !== i) })}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div>
                  <button
                    onClick={() =>
                      onChange({
                        ...def,
                        terminations: [
                          ...def.terminations,
                          { id: `T${def.terminations.length + 1}`, condition: 'Q1 == 1', status: 'terminate' },
                        ],
                      })
                    }
                  >
                    + Termination
                  </button>
                </div>
              </>
            ),
          },
          {
            title: 'Quotas',
            help: 'section.quotas',
            count: def.quotas.length,
            body: (
              <>
                <p className="muted small">
                  Respondents matching the condition count toward the target when they complete. Over-target respondents get the quota-full
                  redirect. Quotas with the same least-fill group are alternatives: someone who matches several (aware of three brands, say)
                  counts toward only the least filled one, and is over quota only when all of them are full.
                </p>
                <table className="data list-editor">
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>Label</th>
                      <th>Condition</th>
                      <th>Target</th>
                      <th>Least-fill group</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {def.quotas.map((q, i) => (
                      <tr key={i}>
                        <td>
                          <input
                            className="mono"
                            value={q.id}
                            onChange={(e) =>
                              onChange({ ...def, quotas: def.quotas.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)) })
                            }
                          />
                        </td>
                        <td>
                          <input
                            value={q.label ?? ''}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                quotas: def.quotas.map((x, j) => (j === i ? { ...x, label: e.target.value || undefined } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="mono"
                            value={q.condition}
                            onChange={(e) =>
                              onChange({ ...def, quotas: def.quotas.map((x, j) => (j === i ? { ...x, condition: e.target.value } : x)) })
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            min={0}
                            value={q.target}
                            style={{ width: 90 }}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                quotas: def.quotas.map((x, j) => (j === i ? { ...x, target: Number(e.target.value) } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="mono"
                            aria-label={`Least-fill group of ${q.id}`}
                            value={q.group ?? ''}
                            placeholder="none"
                            style={{ width: 110 }}
                            onChange={(e) =>
                              onChange({
                                ...def,
                                quotas: def.quotas.map((x, j) => (j === i ? { ...x, group: e.target.value || undefined } : x)),
                              })
                            }
                          />
                        </td>
                        <td>
                          <button
                            className="link danger"
                            onClick={() => onChange({ ...def, quotas: def.quotas.filter((_, j) => j !== i) })}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div>
                  <button
                    onClick={() =>
                      onChange({ ...def, quotas: [...def.quotas, { id: `QT${def.quotas.length + 1}`, condition: 'Q1 == 1', target: 100 }] })
                    }
                  >
                    + Quota
                  </button>
                </div>
                <QuotaTableBuilder def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'URL variables',
            help: 'section.urlVariables',
            count: def.urlVariables?.length ?? 0,
            body: (
              <>
                <UrlVariablesEditor def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'Calculated variables',
            help: 'section.variables',
            count: def.variables?.length ?? 0,
            body: (
              <>
                <VariablesEditor def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'Recodes',
            help: 'section.recodes',
            count: def.recodes?.length ?? 0,
            body: (
              <>
                <RecodesEditor def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'Cleaning rules',
            help: 'section.cleaning',
            count: def.cleaning?.length ?? 0,
            body: (
              <>
                <CleaningEditor def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'Loops',
            help: 'section.loops',
            count: def.loops?.length ?? 0,
            body: (
              <>
                <LoopsEditor def={def} onChange={onChange} />
              </>
            ),
          },
          {
            title: 'Randomized blocks',
            help: 'section.blocks',
            count: def.blocks?.length ?? 0,
            body: (
              <>
                <BlocksEditor def={def} onChange={onChange} />
              </>
            ),
          },
        ]}
      />
    </>
  );
}

function PageForm({
  def,
  index,
  page,
  onChange,
  onMove,
  onDelete,
  onJoin,
  bankStar,
}: {
  def: SurveyDefinition;
  index: number;
  page: Page;
  onChange: (p: Page) => void;
  onMove: (d: number) => void;
  onDelete?: () => void;
  /** Remove the page break before this page (join it to the page before). */
  onJoin?: () => void;
  bankStar?: ReactNode;
}) {
  return (
    <>
      <div className="row">
        <h2 style={{ margin: 0 }}>
          Page {index + 1}
          <InfoTip k="section.page" />
        </h2>
        {bankStar}
        <div style={{ flex: 1 }} />
        {onJoin ? (
          <button type="button" onClick={onJoin} title={`Remove the page break: these questions join page ${index}`}>
            Join with page {index}
          </button>
        ) : null}
        <button onClick={() => onMove(-1)} aria-label="Move page up">
          ↑
        </button>
        <button onClick={() => onMove(1)} aria-label="Move page down">
          ↓
        </button>
        {onDelete ? (
          <button className="danger" onClick={onDelete}>
            Delete page
          </button>
        ) : null}
      </div>
      <IdField label="Page ID" value={page.id} toSafe={toPageId} onChange={(id) => onChange({ ...page, id })} />
      <section className="page-intro-editor stack" aria-label="Page title section" data-testid="page-title-section">
        <h3 style={{ margin: 0 }}>Page title section</h3>
        <p className="muted small" style={{ margin: 0 }}>
          Shown at the top of this page, above all its questions. Everything here is optional.
        </p>
        <Text label="Page title" value={page.title} onChange={(v) => onChange({ ...page, title: v })} />
        <Text label="Page description" area value={page.description} onChange={(v) => onChange({ ...page, description: v })} />
        <WelcomeImageEditor
          image={page.image}
          onChange={(image) => onChange({ ...page, image })}
          heading="Image (optional)"
          name="Page image"
          hint="Optional: a company logo, a product picture or any image, shown above the page title."
          testId="page-image"
        />
        <SectionCoverEditor section={page.section} hasTitle={!!page.title?.trim()} onChange={(section) => onChange({ ...page, section })} />
      </section>
      <Optional
        label="Display condition"
        present={page.condition !== undefined}
        onRemove={() => onChange({ ...page, condition: undefined })}
      >
        <ConditionBuilder
          label="Show this page only if"
          value={page.condition}
          subjects={subjectsBefore(def, { page: index })}
          emptyHint="Add a rule. Only questions from earlier pages can be used."
          onChange={(v) => onChange({ ...page, condition: v })}
        />
      </Optional>
    </>
  );
}

/** Parse pasted answers: one per line, either "label" or "code<tab, ; = or .>label" (e.g. from Excel or Word). */
export function parsePastedOptions(text: string, existing: Option[] = []): Option[] {
  const out: Option[] = [];
  const used = new Set(existing.map((o) => o.code));
  let next = Math.max(0, ...existing.filter((o) => o.code < 90).map((o) => o.code)) + 1;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\s*[-*•]\s*/, '').trim();
    if (!line) continue;
    const m = /^(-?\d{1,6})\s*(?:\t|[;=.)]|\s{2,}|\s-\s)\s*(.+)$/.exec(line);
    let code: number;
    let label: string;
    if (m && !used.has(Number(m[1]))) {
      code = Number(m[1]);
      label = m[2]!.trim();
    } else {
      while (used.has(next)) next++;
      code = next;
      label = line;
    }
    used.add(code);
    out.push({ code, label });
  }
  return out;
}

function PasteOptions({ options, onChange }: { options: Option[]; onChange: (o: Option[]) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Paste answer list
      </button>
    );
  const parsed = parsePastedOptions(text);
  return (
    <div className="panel stack paste-options">
      <label className="field">
        Paste one answer per line. Codes are optional: &quot;1&lt;tab&gt;Yes&quot;, &quot;1; Yes&quot; or &quot;1. Yes&quot;.
        <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} aria-label="Pasted answers" autoFocus />
      </label>
      <span className="muted small">{parsed.length} answer(s) found.</span>
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!parsed.length}
          onClick={() => {
            onChange(parsed);
            setOpen(false);
            setText('');
          }}
        >
          Replace the answers
        </button>
        <button
          type="button"
          disabled={!parsed.length}
          onClick={() => {
            onChange([...options, ...parsePastedOptions(text, options)]);
            setOpen(false);
            setText('');
          }}
        >
          Add to the answers
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** "Other (please specify)" and "None of these" style answers with the label the programmer chooses. */
function SpecialOptions({
  options,
  onChange,
  multi,
  onAddOpenEnd,
}: {
  options: Option[];
  onChange: (o: Option[]) => void;
  multi?: boolean;
  /** Add an open-end answer: the editor adds the follow-up text question. */
  onAddOpenEnd?: (option: Option) => void;
}) {
  const [oeLabel, setOeLabel] = useState('Other (please specify)');
  const [exLabel, setExLabel] = useState(multi ? 'None of these' : "Don't know");
  const freeCode = (preferred: number[]) => {
    const used = new Set(options.map((o) => o.code));
    return preferred.find((c) => !used.has(c)) ?? Math.max(0, ...options.map((o) => o.code)) + 1;
  };
  return (
    <div className="row special-options" style={{ alignItems: 'flex-end' }}>
      {onAddOpenEnd ? (
        <span className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
          <label className="field">
            Open-end answer label
            <input value={oeLabel} onChange={(e) => setOeLabel(e.target.value)} aria-label="Open-end answer label" />
          </label>
          <button
            type="button"
            disabled={!oeLabel.trim()}
            onClick={() => {
              const opt: Option = { code: freeCode([97, 96, 95]), label: oeLabel.trim(), anchor: true };
              onAddOpenEnd(opt);
            }}
          >
            + Open-end answer
          </button>
        </span>
      ) : null}
      <span className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
        <label className="field">
          Exclusive answer label
          <input value={exLabel} onChange={(e) => setExLabel(e.target.value)} aria-label="Exclusive answer label" />
        </label>
        <button
          type="button"
          disabled={!exLabel.trim()}
          onClick={() =>
            onChange([
              ...options,
              { code: freeCode([99, 98, 96]), label: exLabel.trim(), anchor: true, ...(multi ? { exclusive: true } : {}) },
            ])
          }
        >
          + Exclusive answer
        </button>
      </span>
    </div>
  );
}

function OptionsEditor({
  options,
  onChange,
  multi,
  images,
  anchors = true,
  onAddOpenEnd,
  icons,
}: {
  options: Option[];
  onChange: (o: Option[]) => void;
  multi?: boolean;
  /** Offer a picture per option (image choice). */
  images?: boolean;
  anchors?: boolean;
  onAddOpenEnd?: (option: Option) => void;
  /** Offer an icon per answer when the survey's brand design shows answer icons (ADR 0102). */
  icons?: boolean;
}) {
  const set = (i: number, o: Option) => onChange(options.map((x, j) => (j === i ? o : x)));
  const withImages = useHasMediaLibrary() && images;
  const withIcons = !!useAnswerIconDesign() && !!icons;
  return (
    // Kunal (2026-12-16): tidy columns that never wrap letter by letter, "−" to remove, "+" for an optional picture.
    <div className="scroll-x">
      <table className="data list-editor options-editor">
        <thead>
          <tr>
            <th className="opt-code">Code</th>
            <th className="opt-label">Label</th>
            {withImages ? (
              <th className="opt-narrow" title="Optional picture shown with the answer">
                Picture
              </th>
            ) : null}
            {withIcons ? (
              <th className="opt-icon-col" title="Icon shown with the answer (Design → Brand & topic)">
                Icon
              </th>
            ) : null}
            {anchors ? (
              <th className="opt-narrow" title="Anchor: keep this answer in place when the answers are shown in random order">
                Anchor
              </th>
            ) : null}
            {multi ? (
              <th className="opt-narrow" title="Exclusive: choosing it clears the other answers (e.g. None of these)">
                Exclusive
              </th>
            ) : null}
            <th className="opt-narrow" aria-label="Remove" />
          </tr>
        </thead>
        <tbody>
          {options.map((o, i) => (
            <tr key={i}>
              <td>
                <input
                  type="number"
                  value={o.code}
                  onChange={(e) => set(i, { ...o, code: Number(e.target.value) })}
                  aria-label="Answer code"
                />
              </td>
              <td className="opt-label">
                <input value={o.label} onChange={(e) => set(i, { ...o, label: e.target.value })} aria-label="Answer label" />
              </td>
              {withImages ? (
                <td className="opt-narrow">
                  <OptionPictureCell image={o.image} label={o.label || `answer ${o.code}`} onChange={(image) => set(i, { ...o, image })} />
                </td>
              ) : null}
              {withIcons ? (
                <td className="opt-icon-col">
                  <AnswerIconCell label={o.label} icon={o.icon} onChange={(icon) => set(i, { ...o, icon })} />
                </td>
              ) : null}
              {anchors ? (
                <td className="opt-narrow">
                  <input
                    type="checkbox"
                    checked={!!o.anchor}
                    onChange={(e) => set(i, { ...o, anchor: e.target.checked || undefined })}
                    aria-label="Keep in place when randomizing"
                  />
                </td>
              ) : null}
              {multi ? (
                <td className="opt-narrow">
                  <input
                    type="checkbox"
                    checked={!!o.exclusive}
                    onChange={(e) => set(i, { ...o, exclusive: e.target.checked || undefined })}
                    aria-label="Exclusive"
                  />
                </td>
              ) : null}
              <td className="opt-narrow">
                <button
                  type="button"
                  className="icon opt-icon-btn danger"
                  aria-label={`Remove answer ${o.label || o.code}`}
                  title="Remove this answer"
                  onClick={() => onChange(options.filter((_, j) => j !== i))}
                  disabled={options.length <= 1}
                >
                  −
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td colSpan={7}>
              <div className="row">
                <button
                  type="button"
                  onClick={() => {
                    const code = Math.max(0, ...options.filter((o) => o.code < 90).map((o) => o.code)) + 1;
                    onChange([...options, { code, label: `Option ${code}` }]);
                  }}
                >
                  + Option
                </button>
                <PasteOptions options={options} onChange={onChange} />
              </div>
            </td>
          </tr>
          <tr>
            <td colSpan={7}>
              <SpecialOptions options={options} onChange={onChange} multi={multi} onAddOpenEnd={onAddOpenEnd} />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function QuestionForm({
  q,
  def,
  at,
  number,
  onChange,
  onMove,
  onDelete,
  canSave,
  surveyId,
  onAddFollowUp,
  onPageBreak,
  onDefChange,
  typeLock,
  theme,
}: {
  q: Question;
  def: SurveyDefinition;
  /** The survey design, for the survey preview. */
  theme?: Theme;
  /** Where the question is: conditions may only use questions before it. */
  at: { page: number; question: number };
  /** Position of the question in the survey (1, 2, 3…), not its ID. */
  number?: number;
  /** Offer "Save to question bank". */
  canSave?: boolean;
  surveyId?: string;
  onChange: (q: Question) => void;
  onMove: (d: number) => void;
  onDelete?: () => void;
  /** Change this question and put a follow-up question right after it (open-end answers). */
  onAddFollowUp?: (q: Question, follow: Question) => void;
  /** Put a page break after this question (the questions after it move to a new page). */
  onPageBreak?: () => void;
  /** Change the whole survey (skip logic writes display conditions on later questions and pages). */
  onDefChange?: (def: SurveyDefinition) => void;
  typeLock?: TypeLock;
}) {
  const libType = catalogTypeOf(q.catalogType);
  const [typeBlocked, setTypeBlocked] = useState<string | null>(null);
  const addOpenEnd =
    onAddFollowUp && (q.type === 'single' || q.type === 'multi' || q.type === 'ranking')
      ? (opt: Option) => {
          const used = new Set(def.pages.flatMap((p) => p.questions.map((x) => x.id.toLowerCase())));
          let id = `${q.id}_OE`;
          for (let n = 2; used.has(id.toLowerCase()); n++) id = `${q.id}_OE${n}`;
          const follow: Question = {
            id,
            type: 'open',
            text: `${opt.label.replace(/\s*\(?please specify\)?\s*$/i, '') || 'Other'}: please specify`,
            condition: q.type === 'single' ? `${q.id} == ${opt.code}` : `selected(${q.id}, ${opt.code})`,
            required: true,
            validations: [],
            multiline: false,
            maxLength: 500,
          };
          onAddFollowUp({ ...q, options: [...q.options, opt] } as Question, follow);
        }
      : undefined;
  return (
    <>
      <div className="row q-head">
        <h2 style={{ margin: 0 }}>
          {number ? <span data-testid="question-number">Question {number}</span> : null} <span className="mono muted">ID {q.id}</span>{' '}
          <ChangeQuestionType
            q={q}
            def={def}
            label={libType ? libType.name : TYPE_LABELS[q.type]}
            onDefChange={onDefChange}
            typeLock={typeLock}
            onBlocked={setTypeBlocked}
          />
          <InfoTip key={`${q.type}-${q.catalogType}`} {...questionHelp(q)} />
        </h2>
        {canSave ? <SaveQuestionToBank q={q} surveyId={surveyId} /> : null}
        <div style={{ flex: 1 }} />
        {onPageBreak ? (
          <button type="button" onClick={onPageBreak} title="The questions after this one move to a new page">
            <Scissors size={14} aria-hidden="true" /> Page break after this question
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => document.getElementById(`logic-${q.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          title="Display condition, skip logic, carry forward and validation for this question"
        >
          <GitBranch size={14} aria-hidden="true" /> Logic &amp; validation
        </button>
        <QuestionPreviewButton def={def} questionId={q.id} theme={theme} />
        {surveyId ? (
          <button
            type="button"
            onClick={() => openPreviewTab(surveyId, def, q.id, 'survey')}
            title="Open the whole survey so far, full page, in a new tab"
            data-testid="question-full-page"
          >
            Full page
          </button>
        ) : null}
        <button onClick={() => onMove(-1)} aria-label="Move question up">
          ↑
        </button>
        <button onClick={() => onMove(1)} aria-label="Move question down">
          ↓
        </button>
        {onDelete ? (
          <button className="danger" onClick={onDelete}>
            Delete
          </button>
        ) : null}
      </div>
      {typeBlocked ? (
        <p className="error-text small" role="alert" data-testid="type-change-blocked" style={{ margin: 0 }}>
          {typeBlocked}
        </p>
      ) : null}
      {libType?.note ? <p className="muted small">{libType.note}</p> : null}
      <IdField label="Variable name" value={q.id} toSafe={toVariableName} onChange={(id) => onChange({ ...q, id })} />
      <Text
        label="Question text (use {{VAR}} to pipe an earlier answer)"
        area
        value={q.text}
        onChange={(v) => onChange({ ...q, text: v ?? '' })}
      />
      <HtmlEditor q={q} onChange={onChange} />
      {q.type !== 'info' ? (
        <>
          <Optional label="Help text" present={q.help !== undefined} onRemove={() => onChange({ ...q, help: undefined })}>
            <Text label="Help text" value={q.help} onChange={(v) => onChange({ ...q, help: v })} />
          </Optional>
          <Check label="Answer required" value={q.required} onChange={(v) => onChange({ ...q, required: v })} />
          {q.required ? (
            <Text
              label="Message when left empty (optional)"
              value={q.requiredMessage}
              onChange={(v) => onChange({ ...q, requiredMessage: v || undefined })}
            />
          ) : null}
        </>
      ) : null}
      <QuestionMediaEditor media={q.media} onChange={(media) => onChange({ ...q, media })} />
      {q.type === 'single' || q.type === 'multi' ? (
        <>
          <h3>Answer options</h3>
          <OptionsEditor
            options={q.options}
            multi={q.type === 'multi'}
            images
            icons={q.answerIcons !== false}
            onChange={(options) => onChange({ ...q, options })}
            onAddOpenEnd={addOpenEnd}
          />
          <AnswerIconSwitch value={q.answerIcons !== false} onChange={(v) => onChange({ ...q, answerIcons: v ? undefined : false })} />
          <label className="field" style={{ maxWidth: 320 }}>
            Shown as
            <select
              value={q.display ?? 'list'}
              onChange={(e) => {
                const v = e.target.value;
                if (q.type === 'single') onChange({ ...q, display: v === 'dropdown' || v === 'search' || v === 'cards' ? v : undefined });
                else onChange({ ...q, display: v === 'dropdown' || v === 'cards' ? v : undefined });
              }}
            >
              <option value="list">{q.type === 'multi' ? 'Checkboxes' : 'Radio buttons'}</option>
              <option value="dropdown">{q.type === 'multi' ? 'Multi-select dropdown' : 'Dropdown'}</option>
              {q.type === 'single' ? <option value="search">Searchable dropdown (type to find)</option> : null}
              <option value="cards">Large cards (with pictures if uploaded)</option>
            </select>
          </label>
          <Check
            label="Randomize order (anchored options stay in place)"
            value={q.randomize}
            onChange={(v) => onChange({ ...q, randomize: v })}
          />
        </>
      ) : null}
      {q.type === 'maxdiff' ? <MaxDiffForm q={q} onChange={onChange} OptionsEditor={OptionsEditor} /> : null}
      {q.type === 'conjoint' ? <ConjointForm q={q} onChange={onChange} /> : null}
      {q.type === 'cardsort' ? <CardSortForm q={q} onChange={onChange} OptionsEditor={OptionsEditor} /> : null}
      {q.type === 'hotspot' ? <HotspotForm q={q} onChange={onChange} /> : null}
      {q.type === 'eyetrack' ? <EyeTrackForm q={q} onChange={onChange} /> : null}
      {q.type === 'multi' ? (
        <div className="row">
          <Num label="Minimum selections" value={q.minSelected} onChange={(v) => onChange({ ...q, minSelected: v })} />
          <Num label="Maximum selections" value={q.maxSelected} onChange={(v) => onChange({ ...q, maxSelected: v })} />
        </div>
      ) : null}
      {q.type === 'numeric' ? (
        <>
          <div className="row">
            <Num label="Minimum" value={q.min} onChange={(v) => onChange({ ...q, min: v })} />
            <Num label="Maximum" value={q.max} onChange={(v) => onChange({ ...q, max: v })} />
            <Text label="Unit" value={q.unit} onChange={(v) => onChange({ ...q, unit: v })} />
            <Check label="Whole numbers only" value={q.integer} onChange={(v) => onChange({ ...q, integer: v })} />
          </div>
          <div className="row">
            <Text label="Hint in the box" value={q.placeholder} onChange={(v) => onChange({ ...q, placeholder: v || undefined })} />
            <label className="field">
              Shown as
              <select value={q.display} onChange={(e) => onChange({ ...q, display: e.target.value as 'input' | 'slider' })}>
                <option value="input">Number box</option>
                <option value="slider">Slider (needs a minimum and maximum)</option>
              </select>
            </label>
            {q.display === 'slider' ? (
              <>
                <Num label="Step" value={q.step} onChange={(v) => onChange({ ...q, step: v && v > 0 ? v : undefined })} />
                <Text label="Low end label" value={q.minLabel} onChange={(v) => onChange({ ...q, minLabel: v })} />
                <Text label="High end label" value={q.maxLabel} onChange={(v) => onChange({ ...q, maxLabel: v })} />
              </>
            ) : null}
          </div>
          <DontKnowEditor value={q.dontKnow} defaultCode={-99} onChange={(dontKnow) => onChange({ ...q, dontKnow })} />
        </>
      ) : null}
      {q.type === 'scale' ? (
        <>
          <div className="row">
            <Check
              label="Net Promoter Score (0 to 10; analysis reports the NPS)"
              value={q.nps}
              onChange={(v) => onChange(v ? { ...q, nps: true, min: 0, max: 10 } : { ...q, nps: false })}
            />
          </div>
          <div className="row">
            <Num label="From" value={q.min} onChange={(v) => onChange({ ...q, min: v ?? 0 })} />
            <Num label="To" value={q.max} onChange={(v) => onChange({ ...q, max: v ?? 10 })} />
            <Text label="Low end label" value={q.minLabel} onChange={(v) => onChange({ ...q, minLabel: v })} />
            <Text label="High end label" value={q.maxLabel} onChange={(v) => onChange({ ...q, maxLabel: v })} />
            <label className="field">
              Shown as
              <select
                value={q.display ?? 'buttons'}
                onChange={(e) =>
                  onChange({ ...q, display: e.target.value === 'stars' || e.target.value === 'emoji' ? e.target.value : undefined })
                }
              >
                <option value="buttons">Numbered buttons</option>
                <option value="stars">Stars</option>
                <option value="emoji">Emoji faces</option>
              </select>
            </label>
          </div>
          <div className="row">
            <Check
              label="Exclusive answer outside the scale (e.g. Don't know)"
              value={!!q.dontKnow}
              onChange={(v) => onChange({ ...q, dontKnow: v ? { code: 99, label: "Don't know" } : undefined })}
            />
            {q.dontKnow ? (
              <>
                <Num
                  label="Its code"
                  value={q.dontKnow.code}
                  onChange={(v) => onChange({ ...q, dontKnow: { ...q.dontKnow!, code: v ?? 99 } })}
                />
                <Text
                  label="Its label"
                  value={q.dontKnow.label}
                  onChange={(v) => onChange({ ...q, dontKnow: { ...q.dontKnow!, label: v ?? '' } })}
                />
              </>
            ) : null}
          </div>
        </>
      ) : null}
      {q.type === 'ranking' ? (
        <>
          <h3>Items to rank</h3>
          <p className="muted small">Stored as the codes in rank order. In logic, {q.id}.2 is the rank given to item 2 (1 = first).</p>
          <OptionsEditor options={q.options} images onChange={(options) => onChange({ ...q, options })} onAddOpenEnd={addOpenEnd} />
          <div className="row">
            <Check
              label="Randomize order (anchored items stay in place)"
              value={q.randomize}
              onChange={(v) => onChange({ ...q, randomize: v })}
            />
            <Num
              label="Rank only the top (empty: all)"
              value={q.rankCount}
              onChange={(v) => onChange({ ...q, rankCount: v && v > 0 ? v : undefined })}
            />
          </div>
        </>
      ) : null}
      {q.type === 'sum' ? (
        <>
          <h3>Items</h3>
          <p className="muted small">Respondents share the total across the items. In logic, {q.id}.1 is the amount given to item 1.</p>
          <OptionsEditor options={q.options} onChange={(options) => onChange({ ...q, options })} />
          <div className="row">
            <Num label="Total" value={q.total} onChange={(v) => onChange({ ...q, total: v ?? 100 })} />
            <Text label="Unit" value={q.unit} onChange={(v) => onChange({ ...q, unit: v })} />
            <Check label="Whole numbers only" value={q.integer} onChange={(v) => onChange({ ...q, integer: v })} />
            <Check label="Randomize order" value={q.randomize} onChange={(v) => onChange({ ...q, randomize: v })} />
          </div>
        </>
      ) : null}
      {q.type === 'photo' ? (
        <p className="muted small">
          Respondents take a photo with their camera or choose one; interviewers take it with the device. Photos are shrunk and their
          location metadata removed on the device, and they are private: only your team can open them, from the review queue. In logic, use{' '}
          {q.id} != null to check one was given.
        </p>
      ) : null}
      {q.type === 'signature' ? (
        <p className="muted small">
          The respondent signs on screen; the drawing is kept with the answers and shown in exports as &quot;signed&quot;. It shows that
          someone signed on the device, not who they are: it is not a qualified electronic signature.
        </p>
      ) : null}
      {q.type === 'barcode' ? (
        <>
          <div className="row">
            <Text
              label="Code format (regular expression)"
              value={q.pattern}
              onChange={(v) => onChange({ ...q, pattern: v || undefined })}
            />
            <Num label="Max characters" value={q.maxLength} onChange={(v) => onChange({ ...q, maxLength: v ?? 200 })} />
          </div>
          <p className="muted small">
            Scanning uses the camera where the browser can read codes (Chrome on Android, for example); everywhere else the code is typed.
            Example format for a 13-digit EAN: ^\d{'{'}13{'}'}$
          </p>
        </>
      ) : null}
      {q.type === 'open' ? (
        <>
          <div className="row">
            <label className="field">
              Answer format
              <select
                value={q.format ?? 'text'}
                onChange={(e) => onChange({ ...q, format: e.target.value === 'text' ? undefined : (e.target.value as typeof q.format) })}
              >
                <option value="text">Free text</option>
                <option value="email">Email address</option>
                <option value="phone">Phone number</option>
                <option value="date">Date</option>
                <option value="time">Time</option>
                <option value="datetime">Date and time</option>
                <option value="location">Location (GPS)</option>
              </select>
            </label>
            {!q.format || q.format === 'text' ? (
              <Check label="Multi-line" value={q.multiline} onChange={(v) => onChange({ ...q, multiline: v })} />
            ) : null}
            <Num label="Max characters" value={q.maxLength} onChange={(v) => onChange({ ...q, maxLength: v ?? 2000 })} />
            {!q.format || q.format === 'text' ? (
              <Num label="Min characters" value={q.minLength} onChange={(v) => onChange({ ...q, minLength: v && v > 0 ? v : undefined })} />
            ) : null}
          </div>
          <div className="row">
            <Text label="Hint in the box" value={q.placeholder} onChange={(v) => onChange({ ...q, placeholder: v || undefined })} />
            {q.format === 'date' || q.format === 'datetime' ? (
              <>
                <label className="field">
                  Earliest date
                  <input type="date" value={q.minDate ?? ''} onChange={(e) => onChange({ ...q, minDate: e.target.value || undefined })} />
                </label>
                <label className="field">
                  Latest date
                  <input type="date" value={q.maxDate ?? ''} onChange={(e) => onChange({ ...q, maxDate: e.target.value || undefined })} />
                </label>
              </>
            ) : null}
          </div>
          {!q.format || q.format === 'text' ? (
            <div className="row">
              <Text
                label="Format check (regular expression, optional)"
                value={q.pattern}
                onChange={(v) => onChange({ ...q, pattern: v || undefined })}
              />
              {q.pattern ? (
                <Text
                  label="Message when the format is wrong"
                  value={q.patternMessage}
                  onChange={(v) => onChange({ ...q, patternMessage: v || undefined })}
                />
              ) : null}
              {q.pattern &&
              (() => {
                try {
                  new RegExp(q.pattern);
                  return false;
                } catch {
                  return true;
                }
              })() ? (
                <span className="error-text small">This pattern is not a valid regular expression.</span>
              ) : null}
            </div>
          ) : null}
          <DontKnowEditor value={q.dontKnow} defaultCode={99} onChange={(dontKnow) => onChange({ ...q, dontKnow })} />
        </>
      ) : null}
      {q.type === 'grid' ? (
        <>
          <h3>Rows (variables are {q.id}_rowid)</h3>
          <table className="data list-editor">
            <tbody>
              {q.rows.map((r, i) => (
                <tr key={i}>
                  <td style={{ width: 100 }}>
                    <input
                      className="mono"
                      value={r.id}
                      aria-label="Row id"
                      onChange={(e) => onChange({ ...q, rows: q.rows.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)) })}
                    />
                  </td>
                  <td>
                    <input
                      value={r.label}
                      aria-label="Row label"
                      onChange={(e) => onChange({ ...q, rows: q.rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })}
                    />
                  </td>
                  <td>
                    <button
                      className="link danger"
                      disabled={q.rows.length <= 1}
                      onClick={() => onChange({ ...q, rows: q.rows.filter((_, j) => j !== i) })}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div>
            <button
              onClick={() => onChange({ ...q, rows: [...q.rows, { id: `r${q.rows.length + 1}`, label: `Item ${q.rows.length + 1}` }] })}
            >
              + Row
            </button>{' '}
            <PasteOptions
              options={q.rows.map((r, i) => ({ code: i + 1, label: r.label }))}
              onChange={(opts) => onChange({ ...q, rows: opts.map((o, i) => ({ id: `r${i + 1}`, label: o.label })) })}
            />
          </div>
          <Check label="Randomize rows" value={q.randomizeRows} onChange={(v) => onChange({ ...q, randomizeRows: v })} />
          <Check
            label="Several answers per row (multiple answer grid, checkboxes)"
            value={!!q.multiple}
            onChange={(v) =>
              onChange({
                ...q,
                multiple: v || undefined,
                // "Only this answer" columns only mean something with checkboxes.
                columns: v ? q.columns : q.columns.map(({ exclusive: _e, ...c }) => c),
              })
            }
          />
          <h3>{q.multiple ? 'Columns (tick any in each row)' : 'Columns (one per row)'}</h3>
          <OptionsEditor options={q.columns} multi={!!q.multiple} onChange={(columns) => onChange({ ...q, columns })} />
        </>
      ) : null}
      <section className="panel stack q-logic" id={`logic-${q.id}`} data-testid="question-logic" aria-label="Logic and validation">
        <h3 style={{ margin: 0 }}>
          <GitBranch size={16} aria-hidden="true" /> Logic &amp; validation
          <InfoTip k="section.questionLogic" />
        </h3>
        <div className="stack">
          <h4 style={{ margin: 0 }}>
            Display condition
            <InfoTip k="section.displayCondition" />
          </h4>
          <Optional label="Display condition" present={q.condition !== undefined} onRemove={() => onChange({ ...q, condition: undefined })}>
            <ConditionBuilder
              label="Show this question only if"
              value={q.condition}
              subjects={subjectsBefore(def, at)}
              emptyHint="Add a rule. Only questions asked before this one can be used."
              onChange={(v) => onChange({ ...q, condition: v })}
            />
          </Optional>
        </div>
        {(q.type === 'single' || q.type === 'multi') && onDefChange ? <SkipLogicEditor q={q} def={def} onDefChange={onDefChange} /> : null}
        {q.type === 'single' || q.type === 'multi' || q.type === 'ranking' ? (
          <div className="stack">
            <h4 style={{ margin: 0 }}>
              Carry forward answer options
              <InfoTip k="section.carryForward" />
            </h4>
            <Optional
              label="Carry forward"
              present={q.optionsFrom !== undefined}
              onRemove={() => onChange({ ...q, optionsFrom: undefined })}
            >
              <DynamicListEditor q={q} def={def} onChange={onChange} />
            </Optional>
          </div>
        ) : null}
        {q.type !== 'info' ? (
          <ValidationEditor q={q} subjects={subjectsBefore(def, { ...at, includeSelf: true })} onChange={onChange} />
        ) : null}
      </section>
    </>
  );
}

/**
 * The Validation section of Logic & validation. Folded to its heading and "+ Add validation" until the
 * question has a rule (Kunal, 2026-12-30). Saved rules show as one-line summaries; a rule's editor opens
 * only when it is added or "Edit" is pressed, so the panel stays compact.
 */
function ValidationEditor({
  q,
  subjects,
  onChange,
}: {
  q: Exclude<Question, { type: 'info' }>;
  subjects: ReturnType<typeof subjectsBefore>;
  onChange: (q: Question) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const add = () => {
    onChange({ ...q, validations: [...q.validations, { expr: `answered(${q.id})`, message: 'Please check your answer.' }] });
    setEditing(q.validations.length);
  };
  const update = (i: number, patch: Partial<(typeof q.validations)[number]>) =>
    onChange({ ...q, validations: q.validations.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const heading = (
    <h4 style={{ margin: 0 }}>
      Validation
      <InfoTip k="section.validation" />
    </h4>
  );
  if (q.validations.length === 0)
    return (
      <div className="stack">
        {heading}
        <button type="button" className="link small optional-add" onClick={add}>
          + Add validation
        </button>
      </div>
    );
  return (
    <div className="stack validations" data-testid="validations">
      {heading}
      {q.validations.map((v, i) =>
        editing === i ? (
          <div key={i} className="panel stack validation-rule">
            <ConditionBuilder
              key={`${q.id}-${i}`}
              label={`Rule ${i + 1}: accept the answer only if`}
              value={v.expr}
              subjects={subjects}
              onChange={(expr) => update(i, { expr: expr ?? '' })}
            />
            <label className="field">
              Message when it fails
              <input value={v.message} onChange={(e) => update(i, { message: e.target.value })} />
            </label>
            <div className="row" style={{ gap: 16 }}>
              <button type="button" className="link small" onClick={() => setEditing(null)}>
                Done
              </button>
              <button
                type="button"
                className="link danger small"
                onClick={() => {
                  onChange({ ...q, validations: q.validations.filter((_, j) => j !== i) });
                  setEditing(null);
                }}
              >
                Remove this validation
              </button>
            </div>
          </div>
        ) : (
          <div key={i} className="row validation-summary" data-testid="validation-summary">
            <span>
              Rule {i + 1}: <code>{v.expr || '(empty)'}</code>
              {v.message ? <span className="muted small"> · &ldquo;{v.message}&rdquo;</span> : null}
            </span>
            <button type="button" className="link small" onClick={() => setEditing(i)}>
              Edit
            </button>
            <button
              type="button"
              className="link danger small"
              onClick={() => {
                onChange({ ...q, validations: q.validations.filter((_, j) => j !== i) });
                if (editing !== null && editing > i) setEditing(editing - 1);
              }}
            >
              Remove
            </button>
          </div>
        ),
      )}
      <div>
        <button type="button" className="link small optional-add" onClick={add}>
          + Add validation
        </button>
      </div>
    </div>
  );
}

/** Exclusive "Don't know" answer for text and number questions, with its own code and label. */
function DontKnowEditor({
  value,
  defaultCode,
  onChange,
}: {
  value: { code: number; label: string } | undefined;
  defaultCode: number;
  onChange: (v: { code: number; label: string } | undefined) => void;
}) {
  return (
    <div className="row">
      <Check
        label="Exclusive answer instead of typing (e.g. Don't know)"
        value={!!value}
        onChange={(v) => onChange(v ? { code: defaultCode, label: "Don't know" } : undefined)}
      />
      {value ? (
        <>
          <Num label="Its code" value={value.code} onChange={(v) => onChange({ ...value, code: v ?? defaultCode })} />
          <Text label="Its label" value={value.label} onChange={(v) => onChange({ ...value, label: v ?? '' })} />
        </>
      ) : null}
    </div>
  );
}

/**
 * Client feedback 2026-11: show the question as HTML and let the programmer change it. Saved HTML is
 * shown to respondents through the renderer's allow-list (no scripts, links, forms or outside images).
 */
function HtmlEditor({ q, onChange }: { q: Question; onChange: (q: Question) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const preview = open ? sanitizeQuestionHtml(draft) : null;
  if (!open)
    return (
      <div className="row">
        <button
          type="button"
          onClick={() => {
            setDraft(q.html ?? textToHtml(q.text));
            setOpen(true);
          }}
        >
          {'</>'} {q.html ? 'Edit HTML' : 'Show HTML code'}
        </button>
        {q.html ? (
          <>
            <span className="badge">custom HTML</span>
            <button type="button" className="link danger small" onClick={() => onChange({ ...q, html: undefined })}>
              Remove HTML (use plain text)
            </button>
          </>
        ) : null}
      </div>
    );
  return (
    <div
      className="panel stack html-editor"
      data-testid="html-editor"
      onKeyDown={(e) => {
        // Escape closes the HTML view without applying, like Cancel.
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <div className="html-editor-head">
        <strong>Question HTML</strong>
        <button type="button" className="icon" aria-label="Close HTML code" title="Close HTML code (Esc)" onClick={() => setOpen(false)}>
          <X size={16} />
        </button>
      </div>
      <label className="field">
        <textarea
          className="mono"
          rows={8}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          aria-label="Question HTML"
        />
      </label>
      <p className="muted small">
        Formatting, lists, tables and line breaks are allowed; scripts, links, forms, frames and outside pictures are removed. Use{' '}
        {'{{VAR}}'} to pipe an answer. The plain question text above stays the text for screen readers and translations.
      </p>
      {preview !== null ? (
        <div className="html-preview">
          <span className="muted small">Shown to respondents as:</span>
          <div className="zx-html" dangerouslySetInnerHTML={{ __html: preview }} />
        </div>
      ) : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          onClick={() => {
            const html = draft.trim();
            onChange({ ...q, html: html && html !== textToHtml(q.text) ? html : undefined });
            setOpen(false);
          }}
        >
          Apply HTML
        </button>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
