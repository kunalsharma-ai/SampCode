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

/** Section cover settings of a page (ADR 0105): cover on/off, the small line above the title, and the icon. */
export function SectionCoverEditor({
  section,
  hasTitle,
  onChange,
}: {
  section?: { cover: boolean; icon?: string; kicker?: string };
  hasTitle: boolean;
  onChange: (section: { cover: boolean; icon?: string; kicker?: string } | undefined) => void;
}) {
  const e = useContext(SurveyExperienceContext);
  const on = !!section?.cover;
  return (
    <div className="sc-cover-editor stack" data-testid="section-cover-editor">
      <label className="sc-toggle-row">
        <input
          type="checkbox"
          checked={on}
          onChange={(ev) =>
            onChange(ev.target.checked ? { ...(section ?? {}), cover: true } : section?.icon ? { ...section, cover: false } : undefined)
          }
          data-testid="section-cover-toggle"
        />
        <span>
          Open this page with a section cover
          <span className="muted small">
            Respondents first see a cover screen with the page title, description and an icon, then press Continue for the questions.
            {hasTitle ? '' : ' Add a page title first: the cover shows it.'}
          </span>
        </span>
      </label>
      {on ? (
        <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field">
            Line above the title (optional)
            <input
              value={section?.kicker ?? ''}
              maxLength={60}
              placeholder="Next section"
              onChange={(ev) => onChange({ ...section!, kicker: ev.target.value || undefined })}
              data-testid="section-cover-kicker"
            />
          </label>
          <label className="field">
            Icon
            <span className="sc-answer-icon">
              <span className="sc-answer-icon-preview" aria-hidden="true">
                {section?.icon ? <SurveyIcon id={section.icon} size={16} /> : '·'}
              </span>
              <select
                value={section?.icon ?? ''}
                onChange={(ev) => onChange({ ...section!, icon: ev.target.value || undefined })}
                aria-label="Section icon"
                data-testid="section-cover-icon"
              >
                <option value="">{e && experienceActive(e) ? 'Automatic (from the topic)' : 'Automatic'}</option>
                {NAMES.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
        </div>
      ) : null}
    </div>
  );
}
