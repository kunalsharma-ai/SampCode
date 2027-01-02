'use client';
/**
 * Answer icons in Build (ADR 0102): the icon column of the answer editor and the per-question switch. Shown
 * only when the survey's Brand & topic design has answer icons on.
 */
import { createContext, useContext } from 'react';
import { SURVEY_ICON_SET, SurveyIcon } from '@zapx/survey-renderer';
import { experienceActive, iconForAnswer, type Experience } from '@zapx/survey-schema';

export const SurveyExperienceContext = createContext<Experience | null>(null);

/** The survey's brand design when it shows answer icons, else null. */
export function useAnswerIconDesign(): Experience | null {
  const e = useContext(SurveyExperienceContext);
  return e && experienceActive(e) && e.answerIcons ? e : null;
}

const NAMES = SURVEY_ICON_SET.map((id) => ({ id, name: id.replace(/-/g, ' ') })).sort((a, b) => a.name.localeCompare(b.name));

/** Icon picker for one answer: automatic (the icon matching its text), none, or any icon of the set. */
export function AnswerIconCell({ label, icon, onChange }: { label: string; icon?: string; onChange: (icon: string | undefined) => void }) {
  const e = useAnswerIconDesign();
  if (!e) return null;
  const auto = iconForAnswer(label, e.topic);
  const shown = icon === 'none' ? null : icon || auto;
  return (
    <span className="sc-answer-icon">
      <span className="sc-answer-icon-preview" aria-hidden="true">
        {shown ? <SurveyIcon id={shown} size={16} /> : '–'}
      </span>
      <select
        value={icon ?? ''}
        onChange={(ev) => onChange(ev.target.value || undefined)}
        aria-label={`Icon for ${label || 'this answer'}`}
      >
        <option value="">Automatic{auto ? ` (${auto.replace(/-/g, ' ')})` : ' (letter)'}</option>
        <option value="none">No icon</option>
        {NAMES.map((n) => (
          <option key={n.id} value={n.id}>
            {n.name}
          </option>
        ))}
      </select>
    </span>
  );
}
