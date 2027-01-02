'use client';
import { useEffect, useRef, useState } from 'react';
import { leaveSurveyEvent } from '@/lib/greetings/client';
import { FileJson, FileUp, LayoutTemplate, PenLine, Sparkles, X } from 'lucide-react';
import {
  PANEL_BRANDS,
  PANEL_IDS,
  SURVEY_FILE_MAX_BYTES,
  SURVEY_FOOTER_MAX,
  SURVEY_TOPICS,
  THEME_PRESETS,
  TOPIC_IDS,
  readSurveyFile,
  type PanelId,
  type Presentation,
  type SurveyDefinition,
  type TopicId,
} from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { checkSurveyJson } from '@/lib/surveyJson';

export type StartMode = 'blank' | 'template' | 'ai' | 'import' | 'file';

/** Client select value for a survey without a client. */
const NO_CLIENT = 'none';

/** A built-in template, or a survey the organization saved to its question bank. */
interface TemplateOption {
  /** `t:<key>` for built-in, `l:<id>` for saved. */
  value: string;
  name: string;
  category: string;
  description: string;
  features: string[];
  /** Design from the design library the survey starts with. */
  design?: string;
  /** Saved by the organization (not built in). */
  saved?: boolean;
}

export function useTemplates(active: boolean) {
  const [templates, setTemplates] = useState<TemplateOption[] | null>(null);
  useEffect(() => {
    if (!active || templates) return;
    void Promise.all([
      api<Array<{ key: string; name: string; category: string; description: string; features: string[]; design?: string }>>(
        '/library/templates',
      ),
      api<Array<{ id: string; name: string; category: string; tags: string[] }>>('/library?kind=SURVEY').catch(() => []),
    ]).then(([built, saved]) =>
      setTemplates([
        ...saved.map((s) => ({
          value: `l:${s.id}`,
          name: s.name,
          category: s.category,
          description: 'Saved by your organization',
          features: s.tags,
          saved: true,
        })),
        ...built.map((t) => ({
          value: `t:${t.key}`,
          name: t.name,
          category: t.category,
          description: t.description,
          features: t.features,
          design: t.design,
        })),
      ]),
    );
  }, [active, templates]);
  return templates;
}

/** The request body fields that start a survey from the chosen template. */
export const templateBody = (value: string) =>
  value.startsWith('t:') ? { template: value.slice(2) } : value.startsWith('l:') ? { libraryItemId: value.slice(2) } : {};

/**
 * Create a survey from anywhere on the dashboard: pick its client from the Companies list (issue #141: no
 * project folder to pick; the project behind it is made for the survey), give it a title and choose how to start. "Describe it to AI" and "Import a questionnaire" open the survey's AI & import
 * tab, where the AI architect or the file import drafts a change set for review.
 */
export function CreateSurveyDialog({
  open,
  mode: initialMode,
  template: initialTemplate,
  onClose,
}: {
  open: boolean;
  mode: StartMode;
  /**
   * Template already chosen elsewhere (`t:<key>` or `l:<id>`), e.g. "Use this template" in the question bank.
   * The choice is final: the dialog shows that template only, with no way to pick another start or template.
   */
  template?: string;
  onClose: () => void;
}) {
  // The survey's client (issue #141) and category (issue #133).
  const [clientId, setClientId] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [clients, setClients] = useState<Array<{ id: string; name: string }> | null>(null);
  const [title, setTitle] = useState('');
  // Name and description are asked here, at creation (Kunal, 2026-12-28); later they are edited at the top of Build.
  const [description, setDescription] = useState('');
  // Title and footer respondents see: set here for each survey (issue #143), not taken from the client.
  const [shownTitle, setShownTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [footer, setFooter] = useState('');
  // Brand & topic (ADR 0102): the panel, its audience and the topic; the survey's design follows them.
  const [panel, setPanel] = useState<'none' | PanelId>('none');
  const [audience, setAudience] = useState('');
  const [topic, setTopic] = useState<TopicId>('general');
  const [mode, setMode] = useState<StartMode>(initialMode);
  const [prompt, setPrompt] = useState('');
  const [template, setTemplate] = useState('');
  const templates = useTemplates(open && mode === 'template');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [file, setFile] = useState<{ name: string; definition: SurveyDefinition; presentation?: Presentation; notes: string[] } | null>(
    null,
  );
  const [fileError, setFileError] = useState<string | null>(null);
  const first = useRef<HTMLSelectElement>(null);
  const locked = Boolean(initialTemplate);

  useEffect(() => {
    if (!open) return;
    setMode(initialTemplate ? 'template' : initialMode);
    setTemplate(initialTemplate ?? '');
    setError(null);
    setTitleEdited(false);
    setShownTitle('');
    setFooter('');
    setDescription('');
    void api<Array<{ id: string; name: string }>>('/companies?kind=CLIENT').then(
      (list) => {
        setClients(list);
        // Without any client yet there is nothing to choose: the survey starts without one.
        setClientId((cur) => cur || (list.length ? '' : NO_CLIENT));
      },
      () => {
        setClients([]);
        setClientId((cur) => cur || NO_CLIENT);
      },
    );
    setTimeout(() => first.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, initialMode, initialTemplate, onClose]);

  if (!open) return null;

  // Until it is typed, the title respondents see follows the survey name.
  const respondentTitle = titleEdited ? shownTitle : title;

  const chosen = locked ? (templates ?? []).find((t) => t.value === template) : undefined;

  const categories = ['All', ...new Set((templates ?? []).map((t) => (t.saved ? 'Your organization' : t.category)))];
  const shownTemplates = (templates ?? []).filter((t) => {
    if (category !== 'All' && (t.saved ? 'Your organization' : t.category) !== category) return false;
    const f = search.trim().toLowerCase();
    return !f || `${t.name} ${t.category} ${t.description} ${t.features.join(' ')}`.toLowerCase().includes(f);
  });

  const onFile = async (f: File | undefined) => {
    setFile(null);
    setFileError(null);
    if (!f) return;
    const text = await f.text();
    const r = readSurveyFile(text);
    if (!r.ok) {
      // Say where the problem is, by line, as the JSON tab does (Kunal, 2026-12-31).
      const c = text.length <= SURVEY_FILE_MAX_BYTES ? checkSurveyJson(text) : null;
      const lines =
        c && !c.ok
          ? c.problems
              .slice(0, 5)
              .map((p) => `${p.line ? `Line ${p.line}: ` : ''}${p.message}${p.where ? ` (${p.where})` : ''}`)
              .join('\n')
          : '';
      return setFileError(lines ? `This file can't be used yet. Fix it and choose it again:\n${lines}` : r.error);
    }
    setFile(r);
    setTitle((t) => t || r.name);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api<{ id: string }>('/surveys', {
        body: {
          name: title.trim(),
          description: description.trim() || undefined,
          clientId: clientId && clientId !== NO_CLIENT ? clientId : undefined,
          category: newCategory || undefined,
          title: respondentTitle.trim(),
          footer: footer.trim(),
          ...(panel !== 'none' || topic !== 'general'
            ? { experience: { panel, topic, ...(panel !== 'none' && audience ? { audience } : {}) } }
            : {}),
          ...(mode === 'template' ? templateBody(template) : {}),
          ...(mode === 'file' && file ? { definition: file.definition, presentation: file.presentation } : {}),
        },
      });
      const params = new URLSearchParams();
      if (mode === 'ai' || mode === 'import') params.set('tab', 'assist');
      if (mode === 'ai' && prompt.trim()) params.set('prompt', prompt.trim());
      if (mode === 'import') params.set('focus', 'import');
      // Greetings (ADR 0095): the survey page shows a short "ready to build" strip.
      leaveSurveyEvent({ kind: 'survey_created', surveyId: s.id, name: title.trim() });
      window.location.href = `/surveys/${s.id}${params.size ? `?${params}` : ''}`;
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const options: Array<[StartMode, string, string, typeof PenLine]> = [
    ['blank', 'Start blank', 'Build it in the visual editor', PenLine],
    ['template', 'Use a template', 'Ready-made, tested surveys', LayoutTemplate],
    ['ai', 'Describe it to AI', 'The AI architect drafts it for your review', Sparkles],
    ['import', 'Import a questionnaire', 'Word, PDF, Excel or text file', FileUp],
    ['file', 'Open a SampCode file', 'A survey file (.json) exported from SampCode', FileJson],
  ];

  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="nx-modal panel stack" role="dialog" aria-modal="true" aria-labelledby="create-survey-title" onSubmit={submit}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 id="create-survey-title" style={{ margin: 0 }}>
            Create a survey
          </h2>
          <button type="button" className="nx-icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="sc-two">
          <label className="field">
            Client
            <select
              ref={first}
              required
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              disabled={clients === null}
              data-testid="create-survey-client"
            >
              <option value="" disabled>
                Choose a client…
              </option>
              {(clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value={NO_CLIENT}>No client</option>
            </select>
            {clients && !clients.length ? (
              <span className="muted small">
                No clients yet. Add them on the <a href="/companies">Companies</a> page.
              </span>
            ) : null}
          </label>
          <label className="field">
            Category (optional)
            <select value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
              <option value="">No category</option>
              <option value="B2B">B2B</option>
              <option value="B2C">B2C</option>
              <option value="HEALTHCARE">Healthcare</option>
            </select>
          </label>
        </div>
        <label className="field">
          Survey title
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Brand satisfaction survey" />
        </label>
        <label className="field">
          Description (optional)
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="What the study is for. Only your team sees it."
            data-testid="create-survey-description"
          />
        </label>
        <div className="sc-three" data-testid="create-survey-brand">
          <label className="field">
            Panel
            <select
              value={panel}
              onChange={(e) => {
                const v = e.target.value as 'none' | PanelId;
                setPanel(v);
                setAudience(v === 'none' ? '' : PANEL_BRANDS[v].audiences[0]!.id);
                if (v === 'mho' && topic === 'general') setTopic('healthcare');
              }}
              data-testid="create-survey-panel"
            >
              <option value="none">Own design (no panel)</option>
              {PANEL_IDS.map((id) => (
                <option key={id} value={id}>
                  {PANEL_BRANDS[id].name} ({PANEL_BRANDS[id].short})
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Audience
            <select
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              disabled={panel === 'none'}
              data-testid="create-survey-audience"
            >
              {panel === 'none' ? <option value="">Choose a panel first</option> : null}
              {panel !== 'none'
                ? PANEL_BRANDS[panel].audiences.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))
                : null}
            </select>
          </label>
          <label className="field">
            Topic
            <select value={topic} onChange={(e) => setTopic(e.target.value as TopicId)} data-testid="create-survey-topic">
              {TOPIC_IDS.map((t) => (
                <option key={t} value={t}>
                  {SURVEY_TOPICS[t].name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted small" style={{ marginTop: -6 }}>
          The panel&apos;s logo and colours, a look for its audience and topic pictures and icons are used on every respondent screen.
          Change them later in Design → Brand &amp; topic.
        </p>
        <div className="sc-two" data-testid="respondent-title-footer">
          <label className="field">
            <span>
              Title shown to respondents
              <span className="sc-required" aria-hidden="true">
                {' '}
                *
              </span>
            </span>
            <input
              required
              maxLength={200}
              value={respondentTitle}
              onChange={(e) => {
                setTitleEdited(true);
                setShownTitle(e.target.value);
              }}
              placeholder="e.g. Acme customer panel"
            />
          </label>
          <label className="field">
            Footer shown to respondents
            <input
              maxLength={SURVEY_FOOTER_MAX}
              value={footer}
              onChange={(e) => setFooter(e.target.value)}
              placeholder={'Optional, e.g. Your answers are confidential. <a href="https://acme.com/privacy">Privacy</a>'}
            />
          </label>
        </div>
        <p className="muted small" style={{ marginTop: -6 }}>
          Each survey has its own title and footer. The footer can be plain text or HTML with links (they open in a new tab). Change them
          later in the survey&apos;s Design tab; change the survey title and description at the top of Build.
        </p>
        {locked ? (
          <section className="stack" style={{ gap: 6 }} aria-labelledby="chosen-template-title" data-testid="chosen-template">
            <span id="chosen-template-title" className="muted small">
              Template
            </span>
            <div className="nx-template nx-template-chosen">
              {chosen ? (
                <TemplateCardBody t={chosen} />
              ) : templates === null ? (
                <span className="muted small">Loading template…</span>
              ) : (
                <span className="error-text small">This template is no longer available.</span>
              )}
            </div>
          </section>
        ) : null}
        {locked ? null : (
          <div role="radiogroup" aria-label="How to start" className="nx-start-options">
            {options.map(([k, label, hint, Icon]) => (
              <button type="button" key={k} role="radio" aria-checked={mode === k} className="nx-start-option" onClick={() => setMode(k)}>
                <Icon size={18} aria-hidden="true" />
                <strong>{label}</strong>
                <span className="muted small">{hint}</span>
              </button>
            ))}
          </div>
        )}
        {mode === 'template' && !locked ? (
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search templates"
              aria-label="Search templates"
              style={{ flex: '1 1 180px' }}
            />
            <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Template category">
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
        ) : null}
        {mode === 'template' && !locked ? (
          <div role="radiogroup" aria-label="Template" className="nx-template-list">
            {templates === null ? <p className="muted small">Loading templates…</p> : null}
            {templates && !shownTemplates.length ? <p className="muted small">No template matches.</p> : null}
            {shownTemplates.map((t) => (
              <button
                type="button"
                key={t.value}
                role="radio"
                aria-checked={template === t.value}
                className="nx-template"
                onClick={() => setTemplate(t.value)}
              >
                <TemplateCardBody t={t} />
              </button>
            ))}
          </div>
        ) : null}
        {mode === 'file' ? (
          <div className="stack" style={{ gap: 6 }}>
            <label className="field">
              SampCode survey file
              <input type="file" accept=".json,application/json" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            {fileError ? (
              <p className="error-text small" role="alert" data-testid="survey-file-error" style={{ whiteSpace: 'pre-line' }}>
                {fileError}
              </p>
            ) : null}
            {file ? (
              <p className="ok-text small" role="status">
                {file.name}: {file.definition.pages.length} page{file.definition.pages.length === 1 ? '' : 's'},{' '}
                {file.definition.pages.reduce((n, p) => n + p.questions.length, 0)} questions
                {file.presentation ? ', with its design' : ''}.
              </p>
            ) : null}
            {file && file.notes.length ? (
              <div className="muted small" data-testid="survey-file-notes">
                Written for another tool, so SampCode converted it (questions, answers and logic are kept):
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {file.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
        {mode === 'ai' ? (
          <label className="field">
            What should the survey cover?
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. A 15-minute brand satisfaction survey for UK grocery shoppers, with screening, awareness, usage and NPS."
            />
          </label>
        ) : null}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary"
            disabled={busy || (mode === 'template' && !template) || (locked && !chosen) || (mode === 'file' && !file)}
          >
            {busy ? 'Creating…' : 'Create survey'}
          </button>
        </div>
      </form>
    </div>
  );
}

/** The category line, name, description and feature tags of one template card. */
function TemplateCardBody({ t }: { t: TemplateOption }) {
  return (
    <>
      <span className="muted small sc-template-cat">
        {t.design && THEME_PRESETS[t.design] ? (
          <span
            className="sc-swatch"
            aria-hidden="true"
            style={{
              background: `linear-gradient(135deg, ${THEME_PRESETS[t.design]!.theme.background ?? '#fff'} 50%, ${THEME_PRESETS[t.design]!.theme.accent ?? '#2f5bea'} 50%)`,
            }}
          />
        ) : null}
        {t.saved ? 'Your organization · ' : ''}
        {t.category}
        {t.design && THEME_PRESETS[t.design] ? ` · ${THEME_PRESETS[t.design]!.name} design` : ''}
      </span>
      <strong>{t.name}</strong>
      {t.description ? <span className="small">{t.description}</span> : null}
      {t.features.length ? (
        <span className="nx-template-tags">
          {t.features.map((f) => (
            <span key={f} className="badge">
              {f}
            </span>
          ))}
        </span>
      ) : null}
    </>
  );
}
