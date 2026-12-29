'use client';
/**
 * Translation workspace (Languages tab, reworked 2026-12-16 from Kunal's brief):
 * - left: the survey's languages, and any of the ~130 languages Google Translate supports can be added;
 * - middle: every question and answer already programmed, question by question, with the translation
 *   next to each text. Translate automatically (Google Translate or Claude) for one question, one
 *   language or every language at once, then correct by hand; or type every translation by hand;
 * - right: the selected question as the respondent sees it in the language being translated, live.
 *
 * A language is offered to respondents only when it is enabled, and publishing requires every enabled
 * language to be complete and reviewed by a person: machine translations start as "to review".
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  applyTranslationSheet,
  textKeys,
  translationQa,
  translationSheetCsv,
  translationStatus,
  type TextKey,
  type TranslationIssue,
} from '@zapx/logic-engine';
import { LANGUAGE_TAG, textDirection, type Language, type Presentation, type SurveyDefinition } from '@zapx/survey-schema';
import { Eye, Languages as LanguagesIcon, Sparkles, Wand2 } from 'lucide-react';
import { api } from '@/lib/api';
import { ALL_LANGUAGES, groupOfKey, languageLabel, partLabel } from '@/lib/languages';
import { ErrorNote } from './Shell';
import { GlossaryEditor, useGlossary } from './Glossary';
import { Preview } from './Preview';
import { previewable } from './PreviewTab';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';

type RowState = 'missing' | 'outdated' | 'machine' | 'reviewed';
type Engine = 'google' | 'ai';
const ENGINE_NAME: Record<Engine, string> = { google: 'Google Translate', ai: 'AI (Claude)' };

interface Engines {
  ai: boolean;
  google: boolean;
  googleBlocked?: boolean;
}

interface Group {
  /** 'survey', 'ui', 'page:P1' or the question id. */
  id: string;
  kind: 'survey' | 'page' | 'question' | 'ui';
  title: string;
  /** Question number in the questionnaire (1, 2, 3…). */
  number?: number;
  type?: string;
  keys: TextKey[];
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Every text grouped the way the questionnaire reads: survey texts, then page by page, question by question. */
function groupKeys(def: SurveyDefinition, keys: TextKey[]): Group[] {
  const byId = new Map<string, Group>();
  const survey: Group = { id: 'survey', kind: 'survey', title: 'Survey texts', keys: [] };
  const ui: Group = { id: 'ui', kind: 'ui', title: 'Buttons and messages on the respondent screens', keys: [] };
  const ordered: Group[] = [survey];
  let n = 0;
  for (const p of def.pages) {
    const pg: Group = { id: `page:${p.id}`, kind: 'page', title: `Page ${p.id} title`, keys: [] };
    byId.set(pg.id, pg);
    ordered.push(pg);
    for (const q of p.questions) {
      n++;
      const g: Group = { id: q.id, kind: 'question', title: q.text, number: n, type: q.type, keys: [] };
      byId.set(q.id, g);
      ordered.push(g);
    }
  }
  ordered.push(ui);
  for (const k of keys) {
    const at = groupOfKey(k.key);
    const g = at.kind === 'question' ? byId.get(at.id) : at.kind === 'page' ? byId.get(`page:${at.id}`) : at.kind === 'ui' ? ui : survey;
    (g ?? survey).keys.push(k);
  }
  return ordered.filter((g) => g.keys.length);
}

export function Languages({
  surveyId,
  def,
  presentation,
  readOnly,
  dirty,
  aiConfigured,
  onChange,
  onServerUpdate,
  onSaveFirst,
}: {
  surveyId: string;
  def: SurveyDefinition;
  presentation: Presentation;
  readOnly: boolean;
  /** Unsaved edits exist (automatic translation runs on the saved draft, so they are saved first). */
  dirty: boolean;
  aiConfigured: boolean;
  onChange: (p: Presentation) => void;
  /** Called with the server's saved draft after automatic translation. */
  onServerUpdate: (version: { updatedAt: string; presentation: unknown }) => void;
  /** Saves the draft; automatic translation calls it first when there are unsaved edits. */
  onSaveFirst?: () => Promise<void>;
}) {
  const confirm = useConfirm();
  const [selected, setSelected] = useState<string | null>(presentation.languages[0]?.tag ?? null);
  const [newTag, setNewTag] = useState('');
  const [newName, setNewName] = useState('');
  const [filter, setFilter] = useState<'all' | 'attention'>('all');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [engines, setEngines] = useState<Engines>({ ai: aiConfigured, google: false });
  const [engine, setEngine] = useState<Engine>('google');
  /** The question (or 'survey') shown in the right-hand preview. */
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    void api<Engines>(`/surveys/${surveyId}/translate/engines`).then(
      (e) => {
        setEngines(e);
        if (!e.google && e.ai) setEngine('ai');
      },
      () => setEngines((x) => ({ ...x, ai: aiConfigured })),
    );
  }, [surveyId, aiConfigured]);

  const keys = useMemo(() => textKeys(def, presentation), [def, presentation]);
  const groups = useMemo(() => groupKeys(def, keys), [def, keys]);
  const statuses = useMemo(() => translationStatus(def, presentation), [def, presentation]);
  const lang = presentation.languages.find((l) => l.tag === selected);
  const glossary = useGlossary(lang?.tag);
  // Per-language QA warnings (glossary, length, unchanged); blockers are shown by the status column.
  const warnings = useMemo(() => {
    const by = new Map<string, TranslationIssue[]>();
    if (!lang) return by;
    for (const i of translationQa(def, presentation, lang.tag, glossary.terms))
      if (i.severity === 'warning') by.set(i.key, [...(by.get(i.key) ?? []), i]);
    return by;
  }, [def, presentation, lang, glossary.terms]);

  const firstQuestion = groups.find((g) => g.kind === 'question')?.id ?? null;
  const shownQuestion = focus && groups.some((g) => g.id === focus && g.kind === 'question') ? focus : firstQuestion;

  const updateLang = (tag: string, fn: (l: Language) => Language) =>
    onChange({ ...presentation, languages: presentation.languages.map((l) => (l.tag === tag ? fn(l) : l)) });

  const addLanguage = (tagIn: string, nameIn: string) => {
    const tag = tagIn.trim();
    if (!LANGUAGE_TAG.test(tag)) return setError(new Error('Use a language tag such as fr, es-MX or zh-Hans.'));
    if (tag === def.language || presentation.languages.some((l) => l.tag === tag))
      return setError(new Error('That language is already in the survey.'));
    setError(null);
    onChange({ ...presentation, languages: [...presentation.languages, { tag, name: nameIn.trim() || tag, enabled: false, texts: {} }] });
    setSelected(tag);
    setNewTag('');
    setNewName('');
  };

  const rowState = (l: Language, key: string, source: string): RowState => {
    const e = l.texts[key];
    if (!e || !e.text.trim()) return 'missing';
    if (e.source !== source) return 'outdated';
    return e.status;
  };
  const needsWork = (l: Language, k: TextKey) => rowState(l, k.key, k.source) === 'missing' || rowState(l, k.key, k.source) === 'outdated';

  const engineReady = engine === 'google' ? engines.google : engines.ai;

  /**
   * Automatic translation of the missing and outdated texts (optionally only `onlyKeys`) into each
   * language in `tags`, one language after another. Unsaved edits are saved first.
   */
  const autoTranslate = async (tags: string[], label: string, onlyKeys?: (l: Language) => string[]) => {
    if (!tags.length) return;
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      if (dirty && onSaveFirst) await onSaveFirst();
      const done: string[] = [];
      for (const tag of tags) {
        const l = presentation.languages.find((x) => x.tag === tag);
        if (!l) continue;
        const only = onlyKeys?.(l);
        if (only && !only.length) continue;
        const r = await api<{
          translated: number;
          requested: number;
          model: string;
          version: { updatedAt: string; presentation: unknown };
        }>(`/surveys/${surveyId}/translate`, { method: 'POST', body: { language: tag, engine, ...(only ? { keys: only } : {}) } });
        onServerUpdate(r.version);
        done.push(`${l.name}: ${r.translated} of ${r.requested}`);
      }
      setNotice(
        done.length
          ? `Translated with ${ENGINE_NAME[engine]} (${done.join(' · ')}). Check each text and correct it by hand where needed, then approve it.`
          : 'Nothing to translate: every text already has a current translation.',
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  const fillFromMemory = async () => {
    if (!lang) return;
    setBusy('memory');
    setError(null);
    setNotice(null);
    try {
      if (dirty && onSaveFirst) await onSaveFirst();
      const r = await api<{ reused: number; memorySize: number; version: { updatedAt: string; presentation: unknown } }>(
        `/surveys/${surveyId}/translation-memory`,
        { method: 'POST', body: { language: lang.tag } },
      );
      onServerUpdate(r.version);
      setNotice(
        r.reused
          ? `${r.reused} texts filled from translations your team already approved in other surveys.`
          : `No matches in the translation memory (${r.memorySize} approved ${lang.name} texts in your other surveys).`,
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  const status = statuses.find((s) => s.tag === selected);
  const term = search.trim().toLowerCase();
  const visible = (g: Group) =>
    lang
      ? g.keys.filter(
          (k) =>
            (filter === 'all' ||
              rowState(lang, k.key, k.source) !== 'reviewed' ||
              status?.placeholderMismatch.includes(k.key) ||
              warnings.has(k.key)) &&
            (!term ||
              k.source.toLowerCase().includes(term) ||
              (lang.texts[k.key]?.text ?? '').toLowerCase().includes(term) ||
              g.id.toLowerCase() === term),
        )
      : [];
  const shownGroups = groups.map((g) => ({ g, rows: visible(g) })).filter((x) => x.rows.length);
  const missingEverywhere = presentation.languages.filter((l) => keys.some((k) => needsWork(l, k)));

  const sourceName = presentation.sourceLanguageName ?? def.language;
  const previewDef = useMemo(() => (shownQuestion ? previewable(def, shownQuestion) : previewable(def, null)), [def, shownQuestion]);

  return (
    <div className="lang-ws" data-testid="language-workspace">
      <aside className="panel stack lang-ws-side">
        <h2>
          Languages
          <InfoTip k="section.languages" />
        </h2>
        <label className="field">
          Source language ({def.language})
          <input
            value={presentation.sourceLanguageName ?? ''}
            placeholder="e.g. English"
            disabled={readOnly}
            onChange={(e) => onChange({ ...presentation, sourceLanguageName: e.target.value || undefined })}
          />
        </label>
        <div className="stack" style={{ gap: 6 }} data-testid="language-list">
          {statuses.map((s) => (
            <button
              key={s.tag}
              onClick={() => setSelected(s.tag)}
              aria-current={selected === s.tag}
              style={{ textAlign: 'left', fontWeight: 400 }}
            >
              <strong>{s.name}</strong> <span className="mono small">{s.tag}</span>{' '}
              <span className={`badge ${s.complete ? 'good' : 'warn'}`}>{s.complete ? 'ready' : `${s.reviewed}/${s.total} reviewed`}</span>
              <div className="muted small">{s.enabled ? 'Offered to respondents' : 'Not offered yet'}</div>
            </button>
          ))}
          {!statuses.length ? <p className="muted small">No languages yet. Add the languages this survey needs below.</p> : null}
        </div>
        {!readOnly && presentation.languages.length ? (
          <div className="stack lang-ws-all" style={{ gap: 6 }}>
            <h3 style={{ margin: '4px 0 0' }}>All languages</h3>
            <button
              className="primary"
              data-testid="translate-all-languages"
              disabled={!!busy || !engineReady || !missingEverywhere.length}
              onClick={() =>
                void autoTranslate(
                  missingEverywhere.map((l) => l.tag),
                  'all',
                )
              }
              title={missingEverywhere.length ? '' : 'Every language already has a current translation for every text'}
            >
              <Wand2 size={14} aria-hidden /> {busy === 'all' ? 'Translating…' : `Translate all ${presentation.languages.length} languages`}
            </button>
            <span className="muted small">
              Fills the missing and outdated texts of every language with {ENGINE_NAME[engine]}. Nothing already translated is overwritten.
            </span>
          </div>
        ) : null}
        {!readOnly ? (
          <div className="stack" style={{ gap: 6 }}>
            <h3 style={{ margin: '8px 0 0' }}>Add a language</h3>
            <select
              aria-label="Choose a language"
              value=""
              onChange={(e) => {
                const hit = ALL_LANGUAGES.find(([t]) => t === e.target.value);
                if (hit) addLanguage(hit[0], hit[2]);
              }}
            >
              <option value="">Choose from {ALL_LANGUAGES.length} languages…</option>
              {ALL_LANGUAGES.filter(([t]) => t !== def.language && !presentation.languages.some((l) => l.tag === t)).map((l) => (
                <option key={l[0]} value={l[0]}>
                  {languageLabel(l)}
                </option>
              ))}
            </select>
            <span className="muted small">or type a language code and name:</span>
            <div className="row" style={{ gap: 6 }}>
              <input
                aria-label="Language tag"
                placeholder="fr"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                style={{ width: 70 }}
              />
              <input
                aria-label="Language name"
                placeholder="Français"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                style={{ flex: 1 }}
              />
            </div>
            <button onClick={() => addLanguage(newTag, newName)} disabled={!newTag.trim()}>
              Add language
            </button>
          </div>
        ) : null}
      </aside>

      <div className="panel stack lang-ws-main" data-testid="language-panel">
        <ErrorNote error={error} />
        {notice ? (
          <p className="ok-text" data-testid="translate-notice">
            {notice}
          </p>
        ) : null}
        {!lang || !status ? (
          <p className="muted">
            Add a language to start translating. Every question and answer of the survey is then listed here with its translation next to
            it. Translations never change question ids, answer codes or logic. The survey view on the right shows the survey as respondents
            see it.
          </p>
        ) : (
          <>
            <div className="row">
              <h2 style={{ margin: 0 }}>
                {lang.name} <span className="mono small muted">{lang.tag}</span>
                <InfoTip k="section.language" />
              </h2>
              <div style={{ flex: 1 }} />
              {!readOnly ? (
                <>
                  <label
                    className="check"
                    title={status.complete ? '' : 'Publishing is blocked until this language is complete and reviewed'}
                  >
                    <input
                      type="checkbox"
                      checked={lang.enabled}
                      onChange={(e) => updateLang(lang.tag, (l) => ({ ...l, enabled: e.target.checked }))}
                    />
                    Offer to respondents
                  </label>
                  <button
                    className="danger"
                    onClick={async () => {
                      if (
                        !(await confirm({
                          title: `Remove ${lang.name}?`,
                          message: 'All its translations are removed with it.',
                          confirmLabel: 'Remove',
                          tone: 'danger',
                        }))
                      )
                        return;
                      onChange({ ...presentation, languages: presentation.languages.filter((l) => l.tag !== lang.tag) });
                      setSelected(presentation.languages.find((l) => l.tag !== lang.tag)?.tag ?? null);
                    }}
                  >
                    Remove
                  </button>
                </>
              ) : null}
            </div>
            <p className="small" data-testid="language-summary">
              {status.translated} of {status.total} translated · {status.reviewed} reviewed
              {status.missing.length ? ` · ${status.missing.length} missing` : ''}
              {status.outdated.length ? ` · ${status.outdated.length} outdated (source changed)` : ''}
              {status.unreviewed.length ? ` · ${status.unreviewed.length} machine translations to review` : ''}
              {status.placeholderMismatch.length ? ` · ${status.placeholderMismatch.length} with broken {{piping}}` : ''}
              {warnings.size ? ` · ${warnings.size} with checks to look at` : ''}
              {textDirection(lang.tag) === 'rtl' ? ' · written right to left' : ''}
            </p>
            {lang.enabled && !status.complete ? (
              <p className="error-text small">
                This language is offered to respondents, so publishing is blocked until every text is translated and reviewed.
              </p>
            ) : null}

            {!readOnly ? (
              <div className="lang-ws-toolbar stack" data-testid="auto-translate">
                <div className="row">
                  <strong className="small">Translate automatically with</strong>
                  <span className="nx-seg" role="radiogroup" aria-label="Translation engine">
                    {(['google', 'ai'] as Engine[]).map((e) => (
                      <button
                        key={e}
                        type="button"
                        role="radio"
                        aria-checked={engine === e}
                        aria-pressed={engine === e}
                        onClick={() => setEngine(e)}
                      >
                        {e === 'google' ? <LanguagesIcon size={14} aria-hidden /> : <Sparkles size={14} aria-hidden />} {ENGINE_NAME[e]}
                      </button>
                    ))}
                  </span>
                  <button
                    className="primary"
                    data-testid="translate-language"
                    onClick={() => void autoTranslate([lang.tag], 'language')}
                    disabled={!!busy || !engineReady || !(status.missing.length + status.outdated.length)}
                    title={status.missing.length + status.outdated.length ? '' : 'Every text already has a current translation'}
                  >
                    {busy === 'language' ? 'Translating…' : `Translate missing into ${lang.name}`}
                  </button>
                </div>
                {!engineReady ? (
                  <p className="muted small" style={{ margin: 0 }} data-testid="engine-not-ready">
                    {engine === 'google' ? (
                      engines.googleBlocked ? (
                        'Your organization blocks services outside this deployment (Settings › Data governance), so Google Translate is off.'
                      ) : (
                        <>
                          Google Translate is not connected yet: an administrator adds the Google Cloud API key in{' '}
                          <Link href="/settings/integrations">Settings › Integrations › Google Translate</Link>. Meanwhile translate by hand
                          below or with the translation sheet.
                        </>
                      )
                    ) : (
                      <>
                        AI translation needs Claude, which is not connected yet (
                        <Link href="/settings/integrations">Settings › Integrations › Claude</Link>).
                      </>
                    )}
                  </p>
                ) : (
                  <p className="muted small" style={{ margin: 0 }}>
                    Machine translations are marked “to review”. Correct any text by typing over it; a text you type or approve counts as
                    reviewed. {dirty ? 'Your unsaved edits are saved first.' : ''}
                  </p>
                )}
                <div className="row">
                  <button
                    onClick={() => void fillFromMemory()}
                    disabled={!!busy}
                    title="Reuse translations your team approved in other surveys"
                  >
                    {busy === 'memory' ? 'Working…' : 'Fill from translation memory'}
                  </button>
                  <button
                    onClick={() =>
                      updateLang(lang.tag, (l) => ({
                        ...l,
                        texts: Object.fromEntries(
                          Object.entries(l.texts).map(([k, e]) => [
                            k,
                            e.source === keys.find((x) => x.key === k)?.source && e.text.trim() ? { ...e, status: 'reviewed' as const } : e,
                          ]),
                        ),
                      }))
                    }
                    disabled={!status.unreviewed.length}
                  >
                    Approve all machine translations
                  </button>
                </div>
              </div>
            ) : null}

            <GlossaryEditor
              language={lang.tag}
              name={lang.name}
              terms={glossary.terms}
              onChanged={() => void glossary.reload()}
              readOnly={readOnly}
            />
            <div className="row translation-sheet" data-testid="translation-sheet">
              <button
                type="button"
                onClick={() =>
                  download(
                    `${def.title.replace(/[^\w-]+/g, '-').slice(0, 40) || 'survey'}-${lang.tag}-translation.csv`,
                    translationSheetCsv(def, presentation, lang.tag),
                  )
                }
              >
                Download translation sheet
              </button>
              {!readOnly ? (
                <label className="btn">
                  Upload translated sheet
                  <input
                    type="file"
                    accept=".csv,text/csv,text/plain"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setError(null);
                      try {
                        const r = applyTranslationSheet(def, presentation, lang.tag, await file.text());
                        onChange(r.presentation);
                        setNotice(
                          `${r.applied} text(s) updated from ${file.name}.${r.empty ? ` ${r.empty} left empty.` : ''}${
                            r.unknown.length ? ` ${r.unknown.length} row(s) not in this survey any more were skipped.` : ''
                          }`,
                        );
                      } catch (err) {
                        setError(err);
                      }
                    }}
                  />
                </label>
              ) : null}
              <span className="muted small">
                For an outside translator: a CSV (opens in Excel) with each text and an empty Translation column.
              </span>
            </div>

            <div className="row">
              <label className="check">
                <input type="radio" name="lang-filter" checked={filter === 'all'} onChange={() => setFilter('all')} /> All questions and
                answers
              </label>
              <label className="check">
                <input type="radio" name="lang-filter" checked={filter === 'attention'} onChange={() => setFilter('attention')} /> Needs
                attention
              </label>
              <input
                type="search"
                aria-label="Search texts"
                placeholder="Search questions and answers…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ flex: 1, minWidth: 160 }}
              />
            </div>

            <table className="data small lang-ws-grid" data-testid="translation-grid">
              <thead>
                <tr>
                  <th style={{ width: '40%' }}>{sourceName} (as programmed)</th>
                  <th>{lang.name} (translation)</th>
                  <th style={{ width: 110 }}>Status</th>
                </tr>
              </thead>
              {shownGroups.map(({ g, rows }) => {
                const todo = g.keys.filter((k) => needsWork(lang, k)).map((k) => k.key);
                return (
                  <tbody
                    key={g.id}
                    className={g.kind === 'question' && g.id === shownQuestion ? 'lang-group is-shown' : 'lang-group'}
                    data-testid={g.kind === 'question' ? `lang-question-${g.id}` : undefined}
                    onFocusCapture={() => (g.kind === 'question' ? setFocus(g.id) : undefined)}
                  >
                    <tr className="lang-group-head">
                      <th colSpan={3}>
                        <div className="row" style={{ gap: 8 }}>
                          {g.kind === 'question' ? (
                            <>
                              <span className="badge">{g.number}</span>
                              <span className="mono">{g.id}</span>
                              <span className="lang-group-title">{g.title}</span>
                            </>
                          ) : (
                            <span className="lang-group-title">{g.title}</span>
                          )}
                          <div style={{ flex: 1 }} />
                          {g.kind === 'question' ? (
                            <button
                              type="button"
                              className="small"
                              aria-pressed={g.id === shownQuestion}
                              onClick={() => setFocus(g.id)}
                              title="Show this question on the right as respondents see it"
                            >
                              <Eye size={13} aria-hidden /> View
                            </button>
                          ) : null}
                          {!readOnly ? (
                            <button
                              type="button"
                              className="small"
                              data-testid={`translate-group-${g.id}`}
                              disabled={!!busy || !engineReady || !todo.length}
                              onClick={() => {
                                if (g.kind === 'question') setFocus(g.id);
                                void autoTranslate([lang.tag], `group:${g.id}`, () => todo);
                              }}
                              title={
                                todo.length ? `Translate the ${todo.length} missing text(s) with ${ENGINE_NAME[engine]}` : 'Translated'
                              }
                            >
                              <Wand2 size={13} aria-hidden /> {busy === `group:${g.id}` ? 'Translating…' : 'Translate'}
                            </button>
                          ) : null}
                        </div>
                      </th>
                    </tr>
                    {rows.map((k) => {
                      const st = rowState(lang, k.key, k.source);
                      const entry = lang.texts[k.key];
                      const broken = status.placeholderMismatch.includes(k.key);
                      return (
                        <tr key={k.key} className="lang-row" data-key={k.key}>
                          <td>
                            <div className="lang-source">{k.source}</div>
                            <div className="muted small lang-part">{g.kind === 'ui' ? k.key.slice(3) : partLabel(k.key)}</div>
                          </td>
                          <td>
                            <textarea
                              aria-label={`${lang.name}: ${k.context}`}
                              rows={Math.min(4, Math.max(1, Math.ceil(k.source.length / 60)))}
                              value={entry?.text ?? ''}
                              placeholder={readOnly ? '' : 'Type the translation…'}
                              readOnly={readOnly}
                              onChange={(e) =>
                                updateLang(lang.tag, (l) => ({
                                  ...l,
                                  texts: { ...l.texts, [k.key]: { text: e.target.value, source: k.source, status: 'reviewed' } },
                                }))
                              }
                              dir={textDirection(lang.tag)}
                              style={{ fontFamily: 'inherit', fontSize: 13 }}
                            />
                            {(warnings.get(k.key) ?? []).map((w, i) => (
                              <div key={i} className="small" style={{ color: 'var(--warn)' }}>
                                {w.message}
                              </div>
                            ))}
                            {st === 'outdated' && entry ? <div className="muted small">Translated from: “{entry.source}”</div> : null}
                            {broken ? (
                              <div className="error-text small">
                                Keep the placeholders from the source, such as {'{{Q1}}'} or {'{n}'}.
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span
                              className={`badge ${st === 'reviewed' && !broken ? 'good' : st === 'missing' || broken ? 'bad' : 'warn'}`}
                            >
                              {st === 'machine' ? 'to review' : st}
                            </span>
                            {st === 'machine' && !readOnly ? (
                              <button
                                className="link small"
                                onClick={() =>
                                  updateLang(lang.tag, (l) => ({
                                    ...l,
                                    texts: { ...l.texts, [k.key]: { ...l.texts[k.key]!, status: 'reviewed' } },
                                  }))
                                }
                              >
                                Approve
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                );
              })}
              {shownGroups.length === 0 ? (
                <tbody>
                  <tr>
                    <td colSpan={3} className="ok-text">
                      {term ? 'No text matches the search.' : 'Every text is translated and reviewed.'}
                    </td>
                  </tr>
                </tbody>
              ) : null}
            </table>
          </>
        )}
      </div>

      <aside className="panel stack lang-ws-preview" data-testid="translation-preview">
        <h3 style={{ margin: 0 }}>
          <Eye size={15} aria-hidden /> {lang ? `Survey view: ${lang.name}` : 'Survey view'}
          <InfoTip k="section.survey-view" />
        </h3>
        <p className="callout small" style={{ margin: 0 }} data-testid="survey-view-note">
          <strong>Note:</strong> this is the survey exactly as respondents see it
          {lang ? ` in ${lang.name}` : ''}. Use it to check every translation in place before you publish.{' '}
          {lang ? '' : 'Add or pick a language on the left to see the survey in that language. '}
          Answers you click here are not saved and never count as responses.
        </p>
        {shownQuestion ? (
          <p className="muted small" style={{ margin: 0 }}>
            Question {groups.find((g) => g.id === shownQuestion)?.number} ({shownQuestion}) as respondents see it, updated as you type.
            Click a question on the left to show it here.
          </p>
        ) : null}
        {previewDef.def ? (
          <Preview
            key={`${shownQuestion ?? 'all'}-${lang?.tag ?? def.language}`}
            def={previewDef.def}
            presentation={presentation}
            language={lang?.tag}
            compact
          />
        ) : (
          <p className="error-text small">{previewDef.problem}</p>
        )}
      </aside>
    </div>
  );
}
