'use client';
import { AlertTriangle, Lock, PencilLine } from 'lucide-react';
import type { Question, SurveyDefinition } from '@zapx/survey-schema';

/**
 * Live survey lock (Kunal, 2026-12-16). Once a survey has been published, its questions are shown
 * as a view-only list. Editing them takes a deliberate "Edit questions" with a confirmation, and every
 * change to a question that respondents already answer is called out until the next publish.
 */

/** Question text without HTML or piping braces, for one-line labels. */
const plainLabel = (text: string) =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\{\{\s*([A-Za-z0-9_.]+)\s*\}\}/g, '[$1]')
    .replace(/\s+/g, ' ')
    .trim();

export interface LiveQuestionChanges {
  /** IDs of live questions whose wording, options, logic or settings differ in the draft. */
  changed: string[];
  /** IDs of live questions that are no longer in the draft. */
  deleted: string[];
}

function questionsById(def: SurveyDefinition): Map<string, Question> {
  const m = new Map<string, Question>();
  for (const p of def.pages) for (const q of p.questions) m.set(q.id, q);
  return m;
}

/** Which questions of the live version the draft changes or deletes. New questions are not listed. */
export function liveQuestionChanges(live: SurveyDefinition | null, draft: SurveyDefinition): LiveQuestionChanges {
  if (!live) return { changed: [], deleted: [] };
  const now = questionsById(draft);
  const changed: string[] = [];
  const deleted: string[] = [];
  for (const [qid, q] of questionsById(live)) {
    const d = now.get(qid);
    if (!d) deleted.push(qid);
    else if (JSON.stringify(d) !== JSON.stringify(q)) changed.push(qid);
  }
  return { changed, deleted };
}

export const hasLiveChanges = (c: LiveQuestionChanges) => c.changed.length + c.deleted.length > 0;

/** Plain sentence listing the changed and deleted live questions. */
export function describeLiveChanges(c: LiveQuestionChanges): string {
  const parts: string[] = [];
  if (c.changed.length) parts.push(`changed ${c.changed.join(', ')}`);
  if (c.deleted.length) parts.push(`deleted ${c.deleted.join(', ')}`);
  return parts.join('; ');
}

/** The confirmation shown before a live survey's questions can be edited. */
export const UNLOCK_CONFIRM = {
  title: 'Edit the questions of a live survey?',
  message: (
    <>
      <p style={{ margin: 0 }}>This study is already live and collecting responses. Your edits go into a draft first.</p>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
        <li>Respondents keep getting the live version until you publish again.</li>
        <li>
          Data already collected stays as it is: people who answered before will not have answers to new questions, so their new columns
          stay empty, and their earlier answers are not shown under changed wording.
        </li>
        <li>Changing or deleting a question that respondents already answered can make the data collected so far hard to compare.</li>
        <li>Adding new questions is safe. A message lists every live question you change until you publish.</li>
      </ul>
    </>
  ),
  confirmLabel: 'Yes, edit questions',
  tone: 'danger' as const,
};

/**
 * Tabs that change the questionnaire (Kunal, 2026-12-26). Once a survey is live they are hidden from the
 * tab bar, and they come back only after the user chooses Edit questions and confirms.
 */
export const LIVE_HIDDEN_TABS = ['build', 'json', 'code', 'assist', 'design'] as const;

/** Banner above the tabs while a live survey's questions are locked. */
export function LiveLockBanner({ onUnlock, canEdit }: { onUnlock: () => void; canEdit: boolean }) {
  return (
    <div className="issue warning row live-lock-banner" role="note" data-testid="live-lock-banner">
      <Lock size={16} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>This survey is live, so its questions are locked.</strong> Build, JSON, Programmer, AI &amp; import and Design are hidden.
        {canEdit ? ' To change, update or delete a question, click Edit questions and confirm.' : null}
      </span>
      {canEdit ? (
        <button type="button" onClick={onUnlock} data-testid="unlock-questions">
          <PencilLine size={15} aria-hidden="true" /> Edit questions
        </button>
      ) : null}
    </div>
  );
}

/** View-only list of the survey's pages and questions, shown in Share & manage while a live survey is locked. */
export function LiveQuestionList({ def }: { def: SurveyDefinition }) {
  const total = def.pages.reduce((n, p) => n + p.questions.length, 0);
  return (
    <section className="panel stack live-question-list" aria-labelledby="live-questions-title" data-testid="live-question-list">
      <h2 id="live-questions-title" style={{ margin: 0 }}>
        Questions{' '}
        <span className="muted small">
          ({total} on {def.pages.length} page{def.pages.length === 1 ? '' : 's'}, view only)
        </span>
      </h2>
      {def.pages.map((p, pi) => (
        <div key={p.id} className="stack" style={{ gap: 6 }}>
          <h3 style={{ margin: 0, fontSize: '0.95rem' }}>
            Page {pi + 1}
            {p.title ? <span className="muted"> · {plainLabel(p.title)}</span> : null}
            {p.condition ? <span className="muted small"> · shown only if {p.condition}</span> : null}
          </h3>
          <ol className="live-question-items" style={{ margin: 0, paddingLeft: 0, listStyle: 'none' }}>
            {p.questions.map((q, qi) => (
              <li key={q.id} className="row" style={{ gap: 8, flexWrap: 'nowrap', alignItems: 'baseline', padding: '4px 0' }}>
                <span style={{ minWidth: 28 }} title="Question number (its position in the survey)">
                  {def.pages.slice(0, pi).reduce((n, x) => n + x.questions.length, 0) + qi + 1}.
                </span>
                <span className="mono muted" style={{ minWidth: 48 }} title="Question ID (used in answers and logic)">
                  {q.id}
                </span>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{plainLabel(q.text) || q.id}</span>
                <span className="badge">{q.type}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

/** Notice while the draft changes or deletes questions that are live. */
export function LiveChangesNotice({ changes }: { changes: LiveQuestionChanges }) {
  if (!hasLiveChanges(changes)) return null;
  return (
    <div className="issue warning row" role="alert" data-testid="live-changes-notice">
      <AlertTriangle size={16} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>You edited questions that are live:</strong> {describeLiveChanges(changes)}. Respondents keep getting the live version until
        you publish. Publishing these changes can affect the data already collected.
      </span>
    </div>
  );
}
