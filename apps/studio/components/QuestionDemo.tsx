'use client';
/**
 * Studio feedback V2: a live demo of a question type, in a pop-up, so people can see and try how a
 * type looks to respondents before adding it. It runs the real survey renderer and logic engine on
 * a sample question of that type; nothing is saved. The same pop-up previews a question already in
 * the survey ("Preview").
 */
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, X } from 'lucide-react';
import { catalogTypeOf, parseSurveyDefinition, type SurveyDefinition } from '@zapx/survey-schema';
import { Preview } from './Preview';
import { buildFromLibrary, MORE_TYPES, newTypeHelp, type NewTypeKey } from './QuestionLibrary';
import { InfoTip } from './neon/InfoTip';
import { newQuestion } from './newQuestion';
import { previewable } from './PreviewTab';
import { demoMediaUrl, dressDemo } from './demoMedia';

const EMPTY = (() => {
  const r = parseSurveyDefinition({
    schemaVersion: 1,
    title: 'Demo',
    pages: [{ id: 'P1', questions: [{ id: 'X', type: 'info', text: 'x' }] }],
  });
  if (!r.ok) throw new Error('demo survey');
  return r.definition;
})();

export function typeName(key: NewTypeKey): string {
  if (key.startsWith('lib:')) return catalogTypeOf(key.slice(4))?.name ?? key.slice(4);
  return MORE_TYPES.find((t) => t.type === key.slice(5))?.name ?? key.slice(5);
}

/** A one-page survey with the sample question(s) of a type, or null if the type can't be built. */
export function demoSurvey(key: NewTypeKey): SurveyDefinition | null {
  try {
    const built = buildFromLibrary({ ...EMPTY, pages: [] }, key, (t, id) => newQuestion(id, t));
    // Visual types get sample pictures, video and audio, so the demo looks like a real study.
    const questions = key.startsWith('lib:') ? dressDemo(key.slice(4), built) : built;
    const parsed = parseSurveyDefinition({ ...EMPTY, title: typeName(key), pages: [{ id: 'P1', questions }] });
    return parsed.ok ? { ...parsed.definition, settings: { ...parsed.definition.settings, showProgress: false } } : null;
  } catch {
    return null;
  }
}

/** The live preview of a survey in a pop-up. */
export function DemoDialog({
  title,
  def,
  problem,
  note,
  onClose,
}: {
  title: string;
  def: SurveyDefinition | null;
  problem?: string | null;
  note?: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal panel stack q-demo" role="dialog" aria-modal="true" aria-label={title} data-testid="question-demo">
        <div className="row">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div style={{ flex: 1 }} />
          <button type="button" className="icon" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {note ?? 'Try it as a respondent would. This is a live demo: answers are checked but nothing is saved.'}
        </p>
        {def ? (
          <Preview key={JSON.stringify(def).length} def={def} compact devices={false} restartButton={false} mediaUrl={demoMediaUrl} />
        ) : (
          <p className="error-text">{problem ?? 'No demo for this type.'}</p>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** "Demo" button for a question type (next to the type picker and in the question library). */
export function QuestionDemoButton({ typeKey, label = 'Demo' }: { typeKey: NewTypeKey; label?: string }) {
  const [open, setOpen] = useState(false);
  const def = useMemo(() => (open ? demoSurvey(typeKey) : null), [open, typeKey]);
  return (
    <>
      <button
        type="button"
        className="small q-demo-btn"
        onClick={() => setOpen(true)}
        title={`See how a ${typeName(typeKey)} question looks to respondents`}
        aria-label={`Demo of ${typeName(typeKey)}`}
      >
        <Eye size={13} aria-hidden /> {label}
      </button>
      {open ? <DemoDialog title={`Demo: ${typeName(typeKey)}`} def={def} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

/** "Preview" of a question already in the survey, in the same pop-up (no new tab needed). */
export function QuestionPreviewButton({ def, questionId }: { def: SurveyDefinition; questionId: string }) {
  const [open, setOpen] = useState(false);
  const shown = useMemo(() => (open ? previewable(def, questionId) : { def: null, problem: null }), [open, def, questionId]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Try this question as a respondent would" data-testid="question-preview">
        <Eye size={14} aria-hidden /> Preview
      </button>
      {open ? (
        <DemoDialog
          title={`Preview: ${questionId}`}
          def={shown.def}
          problem={shown.problem}
          note="This question on its own, with your unsaved changes. Its display condition is ignored here; nothing is saved."
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** The live demo inside a question type's info card: the sample question, run by the real renderer. */
function TypeDemoPeek({ typeKey }: { typeKey: NewTypeKey }) {
  const def = useMemo(() => demoSurvey(typeKey), [typeKey]);
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="type-demo-peek">
      <div className="nx-info-demo-head">
        <Eye size={14} aria-hidden="true" />
        <strong>Live demo</strong>
        <span className="muted small">How respondents see it. Try it; nothing is saved.</span>
      </div>
      {def ? (
        <Preview def={def} compact devices={false} restartButton={false} mediaUrl={demoMediaUrl} />
      ) : (
        <p className="muted small">No live demo for this type.</p>
      )}
    </div>
  );
}

/**
 * The (i) of a question type in the "add question" picker and the question library. Hover (mouse)
 * or tap (touch) shows what the type is for, how to use it, and a working demo of it.
 */
export function QuestionTypeInfo({
  typeKey,
  trigger,
  size,
}: {
  typeKey: NewTypeKey;
  trigger?: Parameters<typeof InfoTip>[0]['trigger'];
  size?: number;
}) {
  return <InfoTip {...newTypeHelp(typeKey)} trigger={trigger} size={size} demo={() => <TypeDemoPeek typeKey={typeKey} />} />;
}
