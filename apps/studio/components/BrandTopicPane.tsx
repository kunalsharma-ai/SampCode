'use client';
/**
 * Design > Brand & topic (ADR 0102): pick the research panel, its audience and the survey topic. The panel's
 * logo and colours, the audience's look, topic pictures, section visuals and answer icons then follow on every
 * respondent screen. Choosing a panel or audience also applies its colours and font (Customize can still change
 * them). Presentation only: questions, codes and logic are never touched.
 */
import { Check } from 'lucide-react';
import { SurveyIcon } from '@zapx/survey-renderer';
import { SYSTEM_MESSAGES } from '@zapx/logic-engine';
import {
  AUTO_ADVANCE_DELAYS,
  END_PAGE_VARIANTS,
  panelEndCopy,
  PANEL_BRANDS,
  PANEL_IDS,
  SURVEY_TOPICS,
  TOPIC_IDS,
  WELCOME_LAYOUTS,
  WELCOME_LAYOUT_NAMES,
  defaultPrivacyNote,
  experienceSchema,
  experienceTheme,
  panelAudience,
  welcomeLayoutOf,
  type Experience,
  type Presentation,
} from '@zapx/survey-schema';
import { InfoTip } from '@/components/neon/InfoTip';

export function BrandTopicPane({
  presentation,
  readOnly,
  onChange,
}: {
  presentation: Presentation;
  readOnly: boolean;
  onChange: (p: Presentation) => void;
}) {
  const e = experienceSchema.parse(presentation.experience ?? {});
  const set = (patch: Partial<Experience>, restyle = false) => {
    const next = { ...e, ...patch };
    onChange({ ...presentation, experience: next, theme: restyle ? experienceTheme(presentation.theme, next) : presentation.theme });
  };
  const audience = panelAudience(e.panel, e.audience);
  const brand = e.panel === 'none' ? null : PANEL_BRANDS[e.panel];

  return (
    <section className="panel stack sc-brand-pane" style={{ margin: 0 }} aria-label="Brand and topic" data-testid="brand-topic-pane">
      <h2 style={{ margin: 0 }}>
        Brand and topic
        <InfoTip k="section.brandTopic" />
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        Choose who the survey goes to and what it is about. The panel&apos;s logo and colours, a look for its audience, topic pictures and
        answer icons then appear on the welcome page, every question, section and the thank you page.
      </p>

      <fieldset className="sc-brand-group" disabled={readOnly}>
        <legend>1. Panel</legend>
        <div className="sc-panel-grid" role="radiogroup" aria-label="Panel">
          <button
            type="button"
            role="radio"
            aria-checked={e.panel === 'none'}
            className="sc-panel-card"
            data-panel="none"
            onClick={() => set({ panel: 'none', audience: undefined })}
          >
            <span className="sc-panel-own">Own design</span>
            <span className="muted small">No panel branding</span>
          </button>
          {PANEL_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={e.panel === id}
              className="sc-panel-card"
              data-panel={id}
              onClick={() => set({ panel: id, audience: PANEL_BRANDS[id].audiences[0]!.id }, true)}
            >
              <img src={PANEL_BRANDS[id].logo} alt={PANEL_BRANDS[id].name} />
              <span className="muted small">
                {PANEL_BRANDS[id].short} · {PANEL_BRANDS[id].audiences.length} audience{PANEL_BRANDS[id].audiences.length === 1 ? '' : 's'}
              </span>
              {e.panel === id ? <Check className="sc-panel-tick" size={16} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
      </fieldset>

      {brand ? (
        <fieldset className="sc-brand-group" disabled={readOnly}>
          <legend>2. Audience</legend>
          <div className="sc-audience-list" role="radiogroup" aria-label="Audience">
            {brand.audiences.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={audience?.id === a.id}
                className="sc-audience"
                data-audience={a.id}
                onClick={() => set({ audience: a.id }, true)}
              >
                <span className="sc-audience-swatch" style={{ background: `linear-gradient(135deg, ${a.accent}, ${a.accent2})` }} />
                <span>
                  <strong>{a.name}</strong>
                  <span className="muted small">{a.description}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Choosing a panel or audience applies its colours and font. You can still fine-tune them in Customize. Only {brand.name}&apos;s
            logo is shown; panels are never mixed.
          </p>
        </fieldset>
      ) : null}

      <fieldset className="sc-brand-group" disabled={readOnly}>
        <legend>{brand ? '3' : '2'}. Topic</legend>
        <div className="sc-topic-grid" role="radiogroup" aria-label="Topic">
          {TOPIC_IDS.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={e.topic === t}
              className="sc-topic"
              data-topic={t}
              onClick={() => set({ topic: t })}
            >
              <SurveyIcon id={SURVEY_TOPICS[t].icon} size={20} />
              <span>{SURVEY_TOPICS[t].name}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="sc-brand-group" disabled={readOnly}>
        <legend>{brand ? '4' : '3'}. Look and feel</legend>
        <label className="field">
          Welcome and thank you page design
          <select
            value={e.welcomeLayout}
            onChange={(ev) => set({ welcomeLayout: ev.target.value as Experience['welcomeLayout'] })}
            data-testid="welcome-layout"
          >
            <option value="auto">Automatic ({WELCOME_LAYOUT_NAMES[welcomeLayoutOf({ ...e, welcomeLayout: 'auto' })]})</option>
            {WELCOME_LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {WELCOME_LAYOUT_NAMES[l]}
              </option>
            ))}
          </select>
        </label>
        <div className="sc-brand-toggles">
          {(
            [
              ['hero', 'Topic picture on the welcome page', 'Replaced by your own welcome picture when you add one.'],
              ['answerIcons', 'Icons next to answers', 'Only icons that match what an answer says; set your own per answer in Build.'],
              ['sectionVisuals', 'Section visuals', 'Pages with a title open with a coloured band and picture.'],
              ['topicPattern', 'Faint topic pattern behind the survey', ''],
            ] as const
          ).map(([k, label, hint]) => (
            <label key={k} className="sc-toggle-row">
              <input type="checkbox" checked={e[k]} onChange={(ev) => set({ [k]: ev.target.checked })} />
              <span>
                {label}
                {hint ? <span className="muted small">{hint}</span> : null}
              </span>
            </label>
          ))}
        </div>
        <div className="row" style={{ gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <label className="field" style={{ width: 170 }}>
            Time needed (minutes)
            <input
              type="number"
              min={1}
              max={240}
              value={e.minutes ?? ''}
              placeholder="Not shown"
              onChange={(ev) =>
                set({ minutes: ev.target.value ? Math.min(240, Math.max(1, Math.round(Number(ev.target.value)))) : undefined })
              }
              data-testid="experience-minutes"
            />
          </label>
        </div>
        <label className="field">
          Privacy line
          <textarea
            rows={2}
            maxLength={600}
            value={e.privacyNote ?? ''}
            placeholder={defaultPrivacyNote(e)}
            onChange={(ev) => set({ privacyNote: ev.target.value || undefined })}
          />
        </label>
      </fieldset>
      <fieldset className="sc-brand-group" disabled={readOnly}>
        <legend>{brand ? '5' : '4'}. Moving on without Next</legend>
        <label className="sc-toggle-row">
          <input
            type="checkbox"
            checked={e.autoAdvance.enabled}
            onChange={(ev) => set({ autoAdvance: { ...e.autoAdvance, enabled: ev.target.checked } })}
            data-testid="auto-advance-toggle"
          />
          <span>
            Go to the next question as soon as an answer is picked
            <span className="muted small">
              Only for single choice, rating and NPS questions, and only when the answer is complete. Multiple choice, grids, ranking and
              text questions always keep the Next button. Answers are saved before moving on.
            </span>
          </span>
        </label>
        {e.autoAdvance.enabled ? (
          <label className="field" style={{ width: 220 }}>
            Pause before moving on
            <select
              value={e.autoAdvance.delayMs}
              onChange={(ev) => set({ autoAdvance: { ...e.autoAdvance, delayMs: Number(ev.target.value) } })}
              data-testid="auto-advance-delay"
            >
              {AUTO_ADVANCE_DELAYS.map((ms) => (
                <option key={ms} value={ms}>
                  {ms / 1000} {ms === 1000 ? 'second' : 'seconds'}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </fieldset>
      <fieldset className="sc-brand-group" disabled={readOnly} data-testid="end-page-variants">
        <legend>{brand ? '6' : '5'}. End page for each outcome</legend>
        <p className="muted small" style={{ margin: 0 }}>
          What respondents read when they finish, are screened out, hit a full quota or time out. Leave a box empty to use the wording shown
          in grey{brand ? ` (${brand.name}'s wording)` : ''}. Shown in the survey&apos;s own language; translations keep their translated
          messages. A Thank you page designed in Build still replaces the completed message.
        </p>
        {END_PAGE_VARIANTS.map((v) => {
          const fallback = panelEndCopy(e, v.status) ?? {
            title: SYSTEM_MESSAGES[END_TITLE_KEY[v.status]],
            message: SYSTEM_MESSAGES[END_MESSAGE_KEY[v.status]],
          };
          const cur = e.endPages?.[v.status] ?? {};
          const put = (patch: { title?: string; message?: string }) => {
            const next = { ...cur, ...patch };
            const clean = { ...(next.title ? { title: next.title } : {}), ...(next.message ? { message: next.message } : {}) };
            const endPages = { ...(e.endPages ?? {}) };
            if (clean.title || clean.message) endPages[v.status] = clean;
            else delete endPages[v.status];
            set({ endPages: Object.keys(endPages).length ? endPages : undefined });
          };
          return (
            <div key={v.status} className="sc-end-variant" data-variant={v.status}>
              <strong className="small">{v.name}</strong>
              <input
                aria-label={`${v.name} title`}
                maxLength={120}
                value={cur.title ?? ''}
                placeholder={fallback.title}
                onChange={(ev) => put({ title: ev.target.value || undefined })}
              />
              <textarea
                aria-label={`${v.name} message`}
                rows={2}
                maxLength={600}
                value={cur.message ?? ''}
                placeholder={fallback.message}
                onChange={(ev) => put({ message: ev.target.value || undefined })}
              />
            </div>
          );
        })}
      </fieldset>
    </section>
  );
}

const END_TITLE_KEY = {
  complete: 'endTitleComplete',
  terminate: 'endTitleTerminate',
  quota_full: 'endTitleQuotaFull',
  partial: 'endTitlePartial',
} as const;
const END_MESSAGE_KEY = {
  complete: 'outcomeComplete',
  terminate: 'outcomeTerminate',
  quota_full: 'outcomeQuotaFull',
  partial: 'outcomePartial',
} as const;
