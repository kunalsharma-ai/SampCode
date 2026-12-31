'use client';
/**
 * "Change type" in the question header (Kunal, 2026-12-31): the type badge is a menu of the types this
 * question can safely become (planTypeChange in the logic engine). Before applying, a confirm lists the
 * settings that are removed and the logic elsewhere to check. A question that is in the published
 * version and already has answers keeps its type: mixing two answer formats would break the data.
 */
import { planTypeChange, typeChangeName, typeChangeTargets } from '@zapx/logic-engine';
import type { Question, QuestionType, SurveyDefinition } from '@zapx/survey-schema';
import { useConfirm } from '@/components/neon/ConfirmDialog';

/** What the published survey says about type changes. */
export interface TypeLock {
  /** Question id -> type in the live (published) version. */
  publishedTypes: Record<string, QuestionType>;
  /** Real (not test) responses collected so far. */
  responses: number;
}

export function ChangeQuestionType({
  q,
  def,
  label,
  onDefChange,
  typeLock,
  onBlocked,
}: {
  q: Question;
  def: SurveyDefinition;
  /** The badge text for the current type. */
  label: string;
  onDefChange?: (def: SurveyDefinition) => void;
  typeLock?: TypeLock;
  /** Shows (or with null clears) why the type cannot change, under the question header. */
  onBlocked: (message: string | null) => void;
}) {
  const confirm = useConfirm();
  const targets = onDefChange ? typeChangeTargets(q) : [];
  if (!targets.length || !onDefChange) {
    return (
      <span className="badge" data-testid="question-type">
        {label}
      </span>
    );
  }
  const publishedType = typeLock?.publishedTypes[q.id];
  const hasAnswers = !!publishedType && (typeLock?.responses ?? 0) > 0;

  const change = async (to: QuestionType) => {
    onBlocked(null);
    if (hasAnswers) {
      onBlocked(
        `${q.id} is in the published survey and ${typeLock!.responses} response${typeLock!.responses === 1 ? ' has' : 's have'} been collected, so its type stays ${typeChangeName(publishedType!)}. Add a new question instead, or copy the survey.`,
      );
      return;
    }
    const plan = planTypeChange(def, q.id, to);
    const ok = await confirm({
      title: `Change ${q.id} to ${typeChangeName(to)}?`,
      confirmLabel: `Change to ${typeChangeName(to)}`,
      message: (
        <div className="stack" data-testid="type-change-summary">
          <p style={{ margin: 0 }}>
            Question text, variable name, help text, media, answer options and codes and the required setting stay.
          </p>
          {plan.changes.length ? (
            <>
              <strong>What changes</strong>
              <ul style={{ margin: 0 }}>
                {plan.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          ) : (
            <p style={{ margin: 0 }}>Nothing else is removed.</p>
          )}
          {plan.review.length ? (
            <>
              <strong>Check this logic afterwards</strong>
              <ul style={{ margin: 0 }}>
                {plan.review.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </>
          ) : null}
          {publishedType ? (
            <p className="muted small" style={{ margin: 0 }}>
              The published version still asks it as {typeChangeName(publishedType)} until you publish again.
            </p>
          ) : null}
        </div>
      ),
    });
    if (ok) onDefChange(plan.def);
  };

  return (
    <select
      className="badge q-type-select"
      data-testid="question-type"
      aria-label="Change question type"
      title="Change type: only types this question can safely become are listed"
      value=""
      onChange={(e) => {
        const v = e.target.value as QuestionType;
        e.target.value = '';
        if (v) void change(v);
      }}
    >
      <option value="">{label}</option>
      {targets.map((t) => (
        <option key={t} value={t}>
          Change to {typeChangeName(t)}
        </option>
      ))}
    </select>
  );
}
