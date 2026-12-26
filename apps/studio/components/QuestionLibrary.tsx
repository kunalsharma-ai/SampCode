'use client';
/**
 * Question library (client feedback 2026-11): every question type grouped by category with its
 * description, to pick the type of a new question. Library types are built from the engine's core
 * types (see QUESTION_CATALOG in @zapx/survey-schema).
 */
import { useEffect, useMemo, useState } from 'react';
import {
  CATALOG_CATEGORIES,
  QUESTION_CATALOG,
  buildCatalogQuestions,
  catalogTypeOf,
  questionSchema,
  type Question,
  type QuestionType,
  type SurveyDefinition,
} from '@zapx/survey-schema';
import { X } from 'lucide-react';
import { catalogHelp, qtypeHelp, type HelpEntry } from '@/lib/help';
import { QuestionTypeInfo } from './QuestionDemo';

/** Core types the library has no entry for, offered under "More types". */
export const MORE_TYPES: Array<{ type: QuestionType; name: string; description: string }> = [
  { type: 'info', name: 'Information text', description: 'Text, a picture or a video shown without a question' },
  { type: 'cardsort', name: 'Card sort', description: 'Sort cards into groups' },
  { type: 'barcode', name: 'Barcode / QR code', description: 'Scan or type a product code' },
  { type: 'photo', name: 'Photo', description: 'Take or choose a photo' },
  { type: 'eyetrack', name: 'Eye tracking (webcam, experimental)', description: 'Estimate where people look at a picture' },
];

/** Picker value: `lib:<catalog key>` or `core:<question type>`. */
export type NewTypeKey = `lib:${string}` | `core:${QuestionType}`;

export function newTypeHelp(key: NewTypeKey): { k?: ReturnType<typeof qtypeHelp>; entry?: HelpEntry } {
  if (key.startsWith('lib:')) {
    const t = catalogTypeOf(key.slice(4));
    if (t) {
      const base = (t.build('Q1')[0]?.type ?? 'single') as string;
      return { entry: catalogHelp(t, base) };
    }
  }
  return { k: qtypeHelp(key.slice(5)) };
}

/** The info box of an existing question: its library type if it has one, else its core type. */
export function questionHelp(q: Pick<Question, 'type' | 'catalogType'>): { k?: ReturnType<typeof qtypeHelp>; entry?: HelpEntry } {
  const t = catalogTypeOf(q.catalogType);
  return t ? { entry: catalogHelp(t, q.type) } : { k: qtypeHelp(q.type) };
}

function usedIds(def: SurveyDefinition): Set<string> {
  return new Set(
    [
      ...def.pages.flatMap((p) => p.questions.map((q) => q.id)),
      ...(def.variables ?? []).map((v) => v.id),
      ...(def.loops ?? []).map((l) => l.id),
    ].map((x) => x.toLowerCase()),
  );
}

/**
 * Build the question(s) of a library type with variable names free in the survey (Q7, or Q7a, Q7b…
 * when the type is several questions shown together). `core` builds one core question via `makeCore`.
 */
export function buildFromLibrary(
  def: SurveyDefinition,
  key: NewTypeKey,
  makeCore: (type: QuestionType, id: string) => Question,
): Question[] {
  const used = usedIds(def);
  for (let i = 1; ; i++) {
    const id = `Q${i}`;
    if (used.has(id.toLowerCase())) continue;
    const built = key.startsWith('lib:') ? buildCatalogQuestions(key.slice(4), id) : [makeCore(key.slice(5) as QuestionType, id)];
    if (built.some((q) => used.has(q.id.toLowerCase()))) continue;
    return built.map((q) => questionSchema.parse(q));
  }
}

const HOVER_KEY = 'sampcode-picker-hover-preview';

/** The picker's "Preview on hover" switch, remembered in this browser (on unless switched off). */
function useHoverPreview(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(HOVER_KEY) === 'off') setOn(false);
    } catch {
      // storage blocked: keep the default
    }
  }, []);
  const set = (v: boolean) => {
    setOn(v);
    try {
      localStorage.setItem(HOVER_KEY, v ? 'on' : 'off');
    } catch {
      // storage blocked: only this pop-up remembers it
    }
  };
  return [on, set];
}

/** A select with the library's categories (and the remaining core types) as groups. */
export function TypeSelect({ value, onChange }: { value: NewTypeKey; onChange: (k: NewTypeKey) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as NewTypeKey)} aria-label="New question type">
      {CATALOG_CATEGORIES.map((c) => (
        <optgroup key={c.key} label={c.name}>
          {QUESTION_CATALOG.filter((t) => t.category === c.key).map((t) => (
            <option key={t.key} value={`lib:${t.key}`}>
              {t.no}. {t.name}
            </option>
          ))}
        </optgroup>
      ))}
      <optgroup label="More types">
        {MORE_TYPES.map((t) => (
          <option key={t.type} value={`core:${t.type}`}>
            {t.name}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

/**
 * The question type picker (Kunal, 2026-12-16): a dialog in the middle of the screen with every type as a
 * card, grouped by category, with search. Clicking a card adds that question to the chosen page. The same
 * dialog picks the first question of a new page (`forNewPage`).
 */
export function QuestionPicker({
  pages,
  page,
  onPage,
  forNewPage,
  onPick,
  onClose,
}: {
  /**
   * Every question of the survey in order ("Q3 · How old are you? (Page 2)"), for the "Next to" choice: the
   * new question goes right after the chosen one (Kunal, 2026-12-16: the last question unless changed).
   * Left out for a new page.
   */
  pages?: string[];
  page?: number;
  onPage?: (i: number) => void;
  /** Choosing the first question of a new page. */
  forNewPage?: boolean;
  onPick: (k: NewTypeKey) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? QUESTION_CATALOG.filter((t) => `${t.name} ${t.description}`.toLowerCase().includes(f)) : QUESTION_CATALOG;
  }, [filter]);
  const more = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? MORE_TYPES.filter((t) => `${t.name} ${t.description}`.toLowerCase().includes(f)) : MORE_TYPES;
  }, [filter]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A help card or demo open above the picker closes first (they handle Escape themselves).
      if (e.key === 'Escape' && document.querySelectorAll('[role="dialog"]').length <= 1) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const title = forNewPage ? 'New page: choose its first question' : 'New question';
  const [hoverPreview, setHoverPreview] = useHoverPreview();
  // One card per type: clicking it adds the question. Resting the mouse on a card shows what the type is for
  // with a live demo, unless "Preview on hover" is off (Kunal, 2026-12-26); the small (i) in the corner of
  // each card always shows it, on hover or click.
  const card = (key: NewTypeKey, name: string, description: string, note?: string, no?: number) => (
    <div key={key} className="q-pick-card" data-testid="question-type-card">
      <span className="q-pick-info">
        <QuestionTypeInfo typeKey={key} size={14} />
      </span>
      <QuestionTypeInfo
        typeKey={key}
        trigger={{
          className: 'q-pick-main',
          ariaLabel: `Add ${name}`,
          hover: hoverPreview,
          onClick: () => onPick(key),
          children: (
            <>
              <span className="q-pick-name">
                {no ? <span className="muted">{no}. </span> : null}
                {name}
              </span>
              <span className="q-pick-desc muted small">{description}</span>
              {note ? <span className="q-pick-desc muted small">{note}</span> : null}
            </>
          ),
        }}
      />
    </div>
  );
  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal panel stack q-library q-picker" role="dialog" aria-modal="true" aria-labelledby="q-picker-title">
        <div className="row">
          <h2 id="q-picker-title" style={{ margin: 0 }}>
            {title}
          </h2>
          <div style={{ flex: 1 }} />
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="row q-picker-tools" style={{ gap: 8, alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: '2 1 240px', margin: 0 }}>
            Search
            <input
              autoFocus
              placeholder="Search question types, e.g. rating, grid, NPS"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Search question types"
            />
          </label>
          {pages && pages.length && onPage && page !== undefined ? (
            <label className="field" style={{ flex: '1 1 260px', minWidth: 0, margin: 0 }}>
              Next to
              <select
                value={page}
                onChange={(e) => onPage(Number(e.target.value))}
                aria-label="Add the new question next to"
                data-testid="picker-next-to"
                style={{ maxWidth: '100%' }}
              >
                {pages.map((label, i) => (
                  <option key={i} value={i}>
                    After {label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <div className="row q-picker-hint" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <p className="muted small" style={{ margin: 0, flex: '1 1 320px' }}>
            Click a question type to add it{forNewPage ? ' as the first question of the new page' : ''}.{' '}
            {hoverPreview
              ? 'Rest the mouse on a type to see what it is, with a live demo.'
              : 'Rest the mouse on the (i) of a type to see what it is, with a live demo.'}
          </p>
          <label className="q-hover-switch small" title="Show what each type is, with a live demo, when the mouse rests on its card">
            <input
              type="checkbox"
              role="switch"
              checked={hoverPreview}
              onChange={(e) => setHoverPreview(e.target.checked)}
              data-testid="picker-hover-preview"
            />{' '}
            Preview on hover
          </label>
        </div>
        <div className="q-library-scroll">
          {CATALOG_CATEGORIES.map((c) => {
            const types = shown.filter((t) => t.category === c.key);
            if (!types.length) return null;
            return (
              <section key={c.key}>
                <h3>{c.name}</h3>
                <div className="q-pick-grid">{types.map((t) => card(`lib:${t.key}`, t.name, t.description, t.note, t.no))}</div>
              </section>
            );
          })}
          {more.length ? (
            <section>
              <h3>More types</h3>
              <div className="q-pick-grid">{more.map((t) => card(`core:${t.type}`, t.name, t.description))}</div>
            </section>
          ) : null}
          {!shown.length && !more.length ? <p className="muted">No question type matches “{filter}”.</p> : null}
        </div>
      </div>
    </div>
  );
}
