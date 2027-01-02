'use client';
/**
 * Experience Studio (2026-12 revamp): the respondent look and device rules. Presentation only;
 * nothing here can change questions, answer codes, logic or validation.
 *
 * - Design library: 30+ ready-made designs by style family. Clicking one previews it live; it is
 *   applied only with "Apply design" (Cancel keeps the current look).
 * - Customize: every theme setting (colours, background, layout, cards, answers, buttons, type,
 *   motion, logo, header and footer).
 * - Saved designs: the organization's own designs (question bank kind THEME), and design import
 *   from CSS, HTML, ZIP or JSON files (read on the server, never executed).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Download,
  Image as ImageIcon,
  Palette,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import {
  SURVEY_FONTS,
  SURVEY_FONT_KIND_NAMES,
  THEME_PRESETS,
  fontFaceCss,
  footerWarnings,
  themeWarnings,
  type SurveyFontKind,
} from '@zapx/survey-renderer';
import {
  BACKGROUND_MAX_BYTES,
  DEVICE_TYPES,
  LOGO_MAX_BYTES,
  THEME_BACKGROUNDS,
  THEME_BACKGROUND_FITS,
  THEME_CARDS,
  THEME_CATEGORIES,
  THEME_DECORATIONS,
  THEME_FONTS,
  THEME_LAYOUTS,
  THEME_MOTION,
  THEME_TRANSITIONS,
  SURVEY_FOOTER_MAX,
  applyThemePreset,
  experienceActive,
  themeSchema,
  type DeviceType,
  type Presentation,
  type SurveyDefinition,
  type Theme,
} from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { Preview } from './Preview';
import { InfoTip } from '@/components/neon/InfoTip';
import { BrandTopicPane } from './BrandTopicPane';

const FIT_NAMES: Record<Theme['backgroundFit'], string> = {
  cover: 'Fill the page (may crop)',
  contain: 'Whole picture (fit inside)',
  repeat: 'Tile (repeat)',
  center: 'Once in the centre (own size)',
};
const FONT_KINDS: SurveyFontKind[] = ['web-safe', 'hosted', 'style'];
/** @font-face rules for every hosted font, so the font list can show each one in its own letters. */
const ALL_FONT_FACES = THEME_FONTS.map((f) => fontFaceCss(f)).join('');
const MOTION_NAMES: Record<Theme['motion'], string> = { none: 'None', subtle: 'Subtle', lively: 'Lively' };
const TRANSITION_NAMES: Record<Theme['transition'], string> = { rise: 'Rise', fade: 'Fade', slide: 'Slide', zoom: 'Zoom' };
const LAYOUT_NAMES: Record<Theme['layout'], string> = {
  classic: 'Classic (all questions of a page)',
  cards: 'Cards (one card per question)',
  focus: 'One question at a time',
  conversational: 'Conversational (chat style, one at a time)',
  fullscreen: 'Full screen (one at a time, large type)',
  split: 'Split screen (brand panel beside the questions)',
};
const BACKGROUND_NAMES: Record<Theme['backgroundStyle'], string> = {
  solid: 'Solid colour',
  gradient: 'Gradient',
  mesh: 'Soft mesh',
  pattern: 'Pattern',
  image: 'Picture',
};
const CARD_NAMES: Record<Theme['cardStyle'], string> = {
  outlined: 'Outlined',
  elevated: 'Raised (shadow)',
  flat: 'Flat (no border)',
  glass: 'Frosted glass',
  soft: 'Soft (neumorphic)',
  depth: '3D depth',
};
const DECORATION_NAMES: Record<Theme['decoration'], string> = {
  none: 'None',
  orbs: 'Floating orbs',
  waves: 'Waves',
  grid: 'Grid lines',
  dots: 'Dots',
  rings: 'Rings',
  aurora: 'Aurora',
};
const DEVICE_NAMES: Record<DeviceType, string> = { desktop: 'Desktop and laptop', tablet: 'Tablet', mobile: 'Phone' };

interface SavedDesign {
  id: string;
  name: string;
  category: string;
  content: unknown;
}

type Pane = 'brand' | 'library' | 'customize' | 'devices';

/** A small picture of a design: page, card, text lines and accent button. */
function DesignThumb({ theme }: { theme: Partial<Theme> }) {
  const bg = theme.background ?? '#f6f7fb';
  const bg2 = theme.background2 ?? theme.accent2 ?? theme.accent ?? bg;
  const page =
    theme.backgroundStyle === 'gradient' || theme.backgroundStyle === 'mesh'
      ? `linear-gradient(135deg, ${bg}, ${bg2})`
      : theme.backgroundStyle === 'image' && theme.backgroundImage
        ? `center / cover url(${theme.backgroundImage})`
        : bg;
  const r = Math.min(10, (theme.radius ?? 12) / 2);
  const glass = theme.cardStyle === 'glass';
  return (
    <span className="sc-thumb" aria-hidden="true" style={{ background: page }}>
      <span
        className="sc-thumb-card"
        style={{
          background: glass ? 'rgba(255,255,255,0.35)' : (theme.surface ?? '#fff'),
          borderRadius: r,
          boxShadow: theme.cardStyle === 'elevated' || theme.cardStyle === 'depth' ? '0 4px 10px rgba(0,0,0,.18)' : undefined,
          border: theme.cardStyle === 'flat' ? 0 : `1px solid ${(theme.text ?? '#1b1f2a') + '22'}`,
        }}
      >
        <span style={{ background: theme.text ?? '#1b1f2a', width: '70%' }} />
        <span style={{ background: (theme.text ?? '#1b1f2a') + '55', width: '50%' }} />
        <span style={{ background: (theme.text ?? '#1b1f2a') + '55', width: '58%' }} />
        <span
          className="sc-thumb-btn"
          style={{
            background:
              theme.accent2 && theme.buttonShape === 'pill' ? `linear-gradient(90deg, ${theme.accent}, ${theme.accent2})` : theme.accent,
            borderRadius: theme.buttonShape === 'pill' ? 99 : theme.buttonShape === 'square' ? 0 : r / 2,
          }}
        />
      </span>
    </span>
  );
}

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.readAsDataURL(file);
  });

export function DesignStudio({
  def,
  presentation,
  readOnly,
  onChange,
}: {
  def: SurveyDefinition;
  presentation: Presentation;
  readOnly: boolean;
  onChange: (p: Presentation) => void;
}) {
  const confirm = useConfirm();
  // Surveys with a panel or topic open on Brand & topic; others on the design library, as before.
  const [pane, setPane] = useState<Pane>(() => (experienceActive(presentation.experience) ? 'brand' : 'library'));
  const [family, setFamily] = useState<string>('All');
  /** A design being tried out: shown in the preview until applied or cancelled. */
  const [pending, setPending] = useState<{ label: string; theme: Theme } | null>(null);
  const [saved, setSaved] = useState<SavedDesign[] | null>(null);
  const [saveName, setSaveName] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [importNotes, setImportNotes] = useState<{ found: string[]; ignored: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const backgroundRef = useRef<HTMLHeadingElement>(null);
  const fontRef = useRef<HTMLHeadingElement>(null);
  /** Section of Customize to scroll to after switching panes from the library. */
  const [jump, setJump] = useState<'background' | 'font' | null>(null);
  useEffect(() => {
    if (pane !== 'customize' || !jump) return;
    (jump === 'background' ? backgroundRef : fontRef).current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    setJump(null);
  }, [pane, jump]);
  const theme = presentation.theme;
  const setTheme = (patch: Partial<Theme>) => onChange({ ...presentation, theme: { ...theme, ...patch } });
  const custom = (patch: Partial<Theme>) => setTheme({ ...patch, preset: 'custom' });
  const shownTheme = pending?.theme ?? theme;
  const warnings = themeWarnings(shownTheme);

  const loadSaved = useCallback(() => {
    void api<SavedDesign[]>('/library?kind=THEME').then(setSaved, () => setSaved([]));
  }, []);
  useEffect(() => loadSaved(), [loadSaved]);

  const presets = useMemo(() => Object.entries(THEME_PRESETS).filter(([, p]) => family === 'All' || p.category === family), [family]);
  const savedThemes = useMemo(
    () =>
      (saved ?? []).flatMap((s) => {
        const t = themeSchema.safeParse(s.content);
        return t.success ? [{ ...s, theme: t.data }] : [];
      }),
    [saved],
  );

  const tryPreset = (key: string) => setPending({ label: THEME_PRESETS[key]!.name, theme: applyThemePreset(theme, key) });
  const apply = () => {
    if (!pending) return;
    onChange({ ...presentation, theme: pending.theme });
    setPending(null);
    setImportNotes(null);
  };

  const onImage = async (file: File | undefined, kind: 'logo' | 'backgroundImage') => {
    setFileError(null);
    if (!file) return;
    const max = kind === 'logo' ? LOGO_MAX_BYTES : BACKGROUND_MAX_BYTES;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setFileError('Use a PNG, JPEG or WebP image.');
    if (file.size > max) return setFileError(`The picture must be ${Math.round(max / 1000)} KB or smaller.`);
    const url = await readDataUrl(file);
    if (kind === 'logo') setTheme({ logo: url });
    else custom({ backgroundImage: url, backgroundStyle: 'image' });
  };

  const onImportDesign = async (file: File | undefined) => {
    setFileError(null);
    setImportNotes(null);
    if (!file) return;
    if (file.size > 3_000_000) return setFileError('The file must be 3 MB or smaller.');
    setBusy(true);
    try {
      const data = (await readDataUrl(file)).split(',')[1] ?? '';
      const r = await api<{ theme: Theme; found: string[]; ignored: string[] }>('/library/designs/import', {
        body: { fileName: file.name, data, base: theme },
      });
      setPending({ label: `Imported from ${file.name}`, theme: r.theme });
      setImportNotes({ found: r.found, ignored: r.ignored });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const saveDesign = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/library', { body: { kind: 'THEME', name: saveName.trim(), category: 'Design', content: theme } });
      setSaveName('');
      loadSaved();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const exportDesign = () => {
    const file = { format: 'sampcode-design', version: 1, theme };
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'survey-design.sampcode.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const color = (key: 'accent' | 'accent2' | 'background' | 'background2' | 'surface' | 'text', label: string, optional = false) => {
    const value = theme[key] ?? '';
    return (
      <label className="field sc-color">
        {label}
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <input
            type="color"
            value={value || '#888888'}
            onChange={(e) => custom({ [key]: e.target.value })}
            aria-label={`${label} colour`}
            style={{ width: 40, padding: 2 }}
          />
          <input
            defaultValue={value}
            key={value}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (/^#[0-9a-fA-F]{6}$/.test(v)) custom({ [key]: v.toLowerCase() });
              else if (!v && optional) custom({ [key]: undefined });
            }}
            aria-label={`${label} hex`}
            className="mono"
            placeholder={optional ? 'none' : ''}
            style={{ width: 84 }}
          />
        </span>
      </label>
    );
  };

  function select<K extends keyof Theme>(key: K, label: string, names: Record<string, string>, values: readonly string[]) {
    return (
      <label className="field">
        {label}
        <select value={String(theme[key])} onChange={(e) => custom({ [key]: e.target.value } as Partial<Theme>)}>
          {values.map((v) => (
            <option key={v} value={v}>
              {names[v] ?? v}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const current = THEME_PRESETS[theme.preset]?.name ?? (theme.preset === 'custom' ? 'Custom design' : theme.preset);

  return (
    <div className="editor sc-design" style={{ gridTemplateColumns: '400px minmax(0,1fr)' }}>
      <div className="stack">
        <div className="sc-pane-tabs" role="tablist" aria-label="Design">
          {(
            [
              ['brand', 'Brand & topic', BadgeCheck],
              ['library', 'Library', Palette],
              ['customize', 'Customize', SlidersHorizontal],
              ['devices', 'Devices', Smartphone],
            ] as const
          ).map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={pane === k} onClick={() => setPane(k)}>
              <Icon size={15} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>

        {pending ? (
          <div className="panel sc-pending" role="status" data-testid="design-pending">
            <div>
              <strong>Previewing: {pending.label}</strong>
              <div className="muted small">Your questions, logic and answers stay exactly as they are.</div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="primary" onClick={apply} disabled={readOnly}>
                <Check size={15} aria-hidden="true" /> Apply design
              </button>
              <button
                onClick={() => {
                  setPending(null);
                  setImportNotes(null);
                }}
              >
                <X size={15} aria-hidden="true" /> Cancel
              </button>
            </div>
            {importNotes ? (
              <div className="small" style={{ gridColumn: '1 / -1' }}>
                <div>Found: {importNotes.found.join('; ')}.</div>
                {importNotes.ignored.length ? <div className="muted">Ignored for safety: {importNotes.ignored.join('; ')}.</div> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {pane === 'brand' ? <BrandTopicPane presentation={presentation} readOnly={readOnly} onChange={onChange} /> : null}

        {pane === 'library' ? (
          <section className="panel stack" style={{ margin: 0 }} aria-label="Design library">
            <h2 style={{ margin: 0 }}>
              Design library
              <InfoTip k="section.theme" />
            </h2>
            <p className="muted small" style={{ margin: 0 }}>
              Current design: <strong>{current}</strong>. Click a design to preview it on your survey, then apply it. Your logo, background
              picture, chosen font (Arial, Inter…), button labels and header and footer text are kept.
            </p>
            <div className="row sc-brand-shortcuts" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button
                onClick={() => {
                  setPane('customize');
                  setJump('background');
                }}
              >
                <ImageIcon size={15} aria-hidden="true" /> Background picture
              </button>
              <button
                onClick={() => {
                  setPane('customize');
                  setJump('font');
                }}
              >
                <Type size={15} aria-hidden="true" /> Font
              </button>
            </div>
            <div className="sc-chips" role="group" aria-label="Style">
              {['All', ...THEME_CATEGORIES, ...(savedThemes.length ? ['Saved designs'] : [])].map((c) => (
                <button key={c} aria-pressed={family === c} onClick={() => setFamily(c)}>
                  {c}
                </button>
              ))}
            </div>
            <div className="sc-design-grid" data-testid="design-library">
              {family === 'Saved designs'
                ? savedThemes.map((s) => (
                    <div key={s.id} className="sc-design-card-wrap">
                      <button
                        className="sc-design-card"
                        aria-pressed={pending?.label === s.name}
                        onClick={() => setPending({ label: s.name, theme: { ...s.theme, logo: s.theme.logo ?? theme.logo } })}
                      >
                        <DesignThumb theme={s.theme} />
                        <strong>{s.name}</strong>
                        <span className="muted small">Saved by your organization</span>
                      </button>
                      {!readOnly ? (
                        <button
                          className="nx-icon-btn sc-design-remove"
                          aria-label={`Delete saved design ${s.name}`}
                          onClick={async () => {
                            if (
                              await confirm({
                                title: `Delete ${s.name}?`,
                                message: 'Surveys that use it keep their look.',
                                confirmLabel: 'Delete',
                                tone: 'danger',
                              })
                            ) {
                              await api(`/library/${s.id}`, { method: 'DELETE' }).catch(setError);
                              loadSaved();
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      ) : null}
                    </div>
                  ))
                : presets.map(([key, p]) => (
                    <button
                      key={key}
                      className="sc-design-card"
                      data-design={key}
                      aria-pressed={pending ? pending.label === p.name : theme.preset === key}
                      onClick={() => tryPreset(key)}
                    >
                      <DesignThumb theme={p.theme} />
                      <strong>
                        {p.name}
                        {theme.preset === key ? <span className="badge">in use</span> : null}
                      </strong>
                      <span className="muted small">
                        {p.category} · {p.description}
                      </span>
                    </button>
                  ))}
            </div>
            <h3 style={{ margin: '8px 0 0' }}>Your designs</h3>
            {!readOnly ? (
              <div className="row" style={{ gap: 6, alignItems: 'flex-end' }}>
                <label className="field" style={{ flex: 1 }}>
                  Save the current design as
                  <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="e.g. Acme brand" maxLength={200} />
                </label>
                <button disabled={busy || !saveName.trim()} onClick={() => void saveDesign()}>
                  Save design
                </button>
              </div>
            ) : null}
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {!readOnly ? (
                <label className="btn sc-file-btn">
                  <Upload size={15} aria-hidden="true" /> Import a design
                  <input
                    type="file"
                    accept=".css,.html,.htm,.zip,.json,image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      void onImportDesign(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    aria-label="Import a design file"
                    disabled={busy}
                  />
                </label>
              ) : null}
              <button onClick={exportDesign}>
                <Download size={15} aria-hidden="true" /> Export design (.json)
              </button>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Import reads colours, fonts, corner radius, logo and background picture from a CSS, HTML, ZIP (with images named logo or
              background) or SampCode JSON file. Scripts and external files in it are never run or fetched; you preview the result before
              applying it.
            </p>
            {fileError ? <p className="error-text small">{fileError}</p> : null}
            <ErrorNote error={error} />
          </section>
        ) : null}

        {pane === 'customize' ? (
          <fieldset className="panel stack" disabled={readOnly || !!pending} style={{ margin: 0 }} aria-label="Customize">
            <h2 style={{ margin: 0 }}>Customize</h2>
            {pending ? <p className="muted small">Apply or cancel the design you are previewing first.</p> : null}
            <h3>Colours</h3>
            <div className="sc-color-grid">
              {color('accent', 'Accent')}
              {color('accent2', 'Second accent', true)}
              {color('text', 'Text')}
              {color('surface', 'Card')}
              {color('background', 'Page')}
              {color('background2', 'Page 2', true)}
            </div>
            {warnings.map((w) => (
              <p key={w} className="small" style={{ color: 'var(--warn)', margin: 0 }} role="status">
                ⚠ {w}
              </p>
            ))}
            <label className="field">
              Dark mode
              <select value={theme.colorScheme} onChange={(e) => custom({ colorScheme: e.target.value as Theme['colorScheme'] })}>
                <option value="light">Always use these colours</option>
                <option value="respondent">Follow the respondent’s dark mode (built-in dark palette)</option>
              </select>
            </label>
            {theme.colorScheme === 'respondent' ? (
              <p className="muted small" style={{ margin: 0 }} data-testid="design-dark-note">
                Respondents whose phone or computer is in dark mode see a dark palette instead of your colours, and so does this preview
                when your own device is in dark mode.
              </p>
            ) : null}
            <h3 id="design-background" ref={backgroundRef}>
              Background
            </h3>
            <div className="sc-two">
              {select('backgroundStyle', 'Background', BACKGROUND_NAMES, THEME_BACKGROUNDS)}
              {select('decoration', 'Decoration', DECORATION_NAMES, THEME_DECORATIONS)}
            </div>
            <div className="stack sc-bg-picture" style={{ gap: 8 }} data-testid="background-picture">
              <strong className="small">Background picture</strong>
              {theme.backgroundImage ? (
                <div className="row" style={{ gap: 8 }}>
                  <img
                    src={theme.backgroundImage}
                    alt="Current background picture"
                    style={{ maxHeight: 56, maxWidth: 120, borderRadius: 6, border: '1px solid var(--border)' }}
                  />
                  {theme.backgroundStyle !== 'image' ? (
                    <button onClick={() => custom({ backgroundStyle: 'image' })}>Use this picture</button>
                  ) : null}
                  <button className="danger" onClick={() => custom({ backgroundImage: undefined, backgroundStyle: 'solid' })}>
                    Remove picture
                  </button>
                </div>
              ) : null}
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                <label className="btn sc-file-btn">
                  <Upload size={15} aria-hidden="true" /> {theme.backgroundImage ? 'Change picture' : 'Upload a picture'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    aria-label="Background picture"
                    onChange={(e) => {
                      void onImage(e.target.files?.[0], 'backgroundImage');
                      e.target.value = '';
                    }}
                  />
                </label>
                {theme.logo ? (
                  <button
                    onClick={() =>
                      custom({ backgroundImage: theme.logo, backgroundStyle: 'image', backgroundFit: 'center', backgroundOverlay: 80 })
                    }
                  >
                    <ImageIcon size={15} aria-hidden="true" /> Use my logo as background
                  </button>
                ) : null}
              </div>
              <span className="muted small">
                PNG, JPEG or WebP, up to {Math.round(BACKGROUND_MAX_BYTES / 1000)} KB: a logo, a product shot or a photo behind the survey.
                It is kept when you switch designs in the library.
              </span>
              {theme.backgroundStyle === 'image' && theme.backgroundImage ? (
                <div className="sc-two">
                  {select('backgroundFit', 'Picture fit', FIT_NAMES, THEME_BACKGROUND_FITS)}
                  <label className="field">
                    Wash over picture: {theme.backgroundOverlay}%
                    <input
                      type="range"
                      min={0}
                      max={90}
                      step={5}
                      value={theme.backgroundOverlay}
                      aria-label="Wash over picture"
                      onChange={(e) => custom({ backgroundOverlay: Number(e.target.value) })}
                    />
                    <span className="muted small">Page colour over the picture, so questions stay easy to read. 0% shows it as it is.</span>
                  </label>
                </div>
              ) : null}
            </div>
            <h3>Layout</h3>
            {select('layout', 'Layout', LAYOUT_NAMES, THEME_LAYOUTS)}
            <div className="sc-two">
              {select('width', 'Width', { narrow: 'Narrow', standard: 'Standard', wide: 'Wide' }, ['narrow', 'standard', 'wide'])}
              {select('cardStyle', 'Cards', CARD_NAMES, THEME_CARDS)}
              {select('optionStyle', 'Answers', { outlined: 'Outlined rows', filled: 'Filled when chosen', tiles: 'Large tiles' }, [
                'outlined',
                'filled',
                'tiles',
              ])}
              {select('buttonShape', 'Buttons', { rounded: 'Rounded', pill: 'Pill', square: 'Square' }, ['rounded', 'pill', 'square'])}
              {select('density', 'Spacing', { comfortable: 'Comfortable', compact: 'Compact' }, ['comfortable', 'compact'])}
              {select('progress', 'Progress', { bar: 'Bar', percent: 'Percentage', none: 'Hidden' }, ['bar', 'percent', 'none'])}
            </div>
            <label className="field">
              Corner radius: {theme.radius}px
              <input type="range" min={0} max={28} value={theme.radius} onChange={(e) => custom({ radius: Number(e.target.value) })} />
            </label>
            <h3 id="design-font" ref={fontRef}>
              Text
            </h3>
            <style>{ALL_FONT_FACES}</style>
            <div className="field">
              <span>
                Font: <strong>{SURVEY_FONTS[theme.font].label}</strong>
              </span>
              <p className="sc-font-sample" style={{ fontFamily: SURVEY_FONTS[theme.font].stack }} data-testid="font-sample">
                Which of these best describes you? 0123456789
              </p>
              <div className="sc-font-list" role="radiogroup" aria-label="Font" data-testid="font-list">
                {FONT_KINDS.map((kind) => (
                  <div key={kind} role="group" aria-label={SURVEY_FONT_KIND_NAMES[kind]} className="sc-font-group">
                    <span className="muted small sc-font-group-title">{SURVEY_FONT_KIND_NAMES[kind]}</span>
                    {THEME_FONTS.filter((f) => SURVEY_FONTS[f].kind === kind).map((f) => (
                      <button
                        key={f}
                        type="button"
                        role="radio"
                        aria-checked={theme.font === f}
                        data-font={f}
                        className="sc-font-option"
                        style={{ fontFamily: SURVEY_FONTS[f].stack }}
                        onClick={() => custom({ font: f })}
                      >
                        <span aria-hidden="true">Aa</span> {SURVEY_FONTS[f].label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            {select('textSize', 'Text size', { small: 'Small', medium: 'Medium', large: 'Large' }, ['small', 'medium', 'large'])}
            <h3>Motion</h3>
            <div className="sc-two">
              {select('motion', 'Animations', MOTION_NAMES, THEME_MOTION)}
              {select('transition', 'Page change', TRANSITION_NAMES, THEME_TRANSITIONS)}
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Respondents whose device asks for reduced motion never see animations. Web fonts are served by SampCode itself, so
              respondents&apos; browsers make no third-party requests; standard fonts use what the device already has.
            </p>
            <h3>Logo and brand</h3>
            {theme.logo ? (
              <div className="row">
                <img
                  src={theme.logo}
                  alt=""
                  style={{ maxHeight: 40, maxWidth: 160, background: theme.surface, padding: 4, borderRadius: 6 }}
                />
                <button className="danger" onClick={() => setTheme({ logo: undefined })}>
                  Remove
                </button>
              </div>
            ) : null}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="Upload logo"
              onChange={(e) => void onImage(e.target.files?.[0], 'logo')}
            />
            {fileError ? <p className="error-text small">{fileError}</p> : null}
            <div className="sc-two">
              <label className="field">
                Logo description (for screen readers)
                <input
                  value={theme.logoAlt ?? ''}
                  onChange={(e) => setTheme({ logoAlt: e.target.value || undefined })}
                  placeholder="e.g. Acme Research"
                />
              </label>
              {select('logoPosition', 'Logo position', { left: 'Left', center: 'Centre', right: 'Right' }, ['left', 'center', 'right'])}
            </div>
            {/* Issue #135: every survey has a title for respondents (publishing uses the survey name if it is empty). */}
            <label className="field">
              <span>
                Survey title (shown above the questions)
                <span className="sc-required" aria-hidden="true">
                  {' '}
                  *
                </span>
              </span>
              <input
                value={theme.headerText ?? ''}
                maxLength={200}
                aria-required="true"
                aria-invalid={theme.headerText?.trim() ? undefined : true}
                aria-describedby={theme.headerText?.trim() ? undefined : 'design-title-error'}
                onChange={(e) => setTheme({ headerText: e.target.value || undefined })}
                placeholder="e.g. Acme customer panel"
              />
              {theme.headerText?.trim() ? null : (
                <span className="sc-field-error" id="design-title-error" role="alert">
                  A survey needs a title. If it stays empty, publishing uses the survey name.
                </span>
              )}
            </label>
            <label className="field">
              <span>
                Footer (small print under the survey) <InfoTip k="section.surveyFooter" />
              </span>
              <textarea
                value={theme.footerText ?? ''}
                maxLength={SURVEY_FOOTER_MAX}
                rows={3}
                aria-label="Footer (small print under the survey)"
                aria-describedby="design-footer-hint"
                onChange={(e) => setTheme({ footerText: e.target.value || undefined })}
                placeholder={'e.g. Your answers are confidential. <a href="https://acme.com/privacy">Privacy policy</a>'}
              />
              <span className="muted small" id="design-footer-hint">
                Plain text or HTML. Links allowed, e.g. &lt;a href=&quot;https://acme.com/privacy&quot;&gt;Privacy policy&lt;/a&gt;; they
                open in a new tab. Also &lt;b&gt;, &lt;i&gt;, &lt;u&gt;, &lt;br&gt;, &lt;p&gt;. Up to {SURVEY_FOOTER_MAX} characters.
              </span>
              {footerWarnings(theme.footerText ?? '').map((w) => (
                <span key={w} className="sc-field-error" role="alert" data-testid="design-footer-warning">
                  {w}
                </span>
              ))}
            </label>
            <div className="sc-two">
              <label className="field">
                Next button
                <input
                  value={theme.nextLabel ?? ''}
                  placeholder="Next"
                  maxLength={40}
                  onChange={(e) => setTheme({ nextLabel: e.target.value || undefined })}
                />
              </label>
              <label className="field">
                Back button
                <input
                  value={theme.backLabel ?? ''}
                  placeholder="Back"
                  maxLength={40}
                  onChange={(e) => setTheme({ backLabel: e.target.value || undefined })}
                />
              </label>
            </div>
          </fieldset>
        ) : null}

        {pane === 'devices' ? (
          <fieldset className="panel stack" disabled={readOnly} style={{ margin: 0 }} data-testid="device-settings">
            <h2>
              Devices
              <InfoTip k="section.devices" />
            </h2>
            <p className="muted small" style={{ margin: 0 }}>
              Respondents on a device that is not allowed are screened out before the survey starts and sent back to the vendor as a
              terminate.
            </p>
            {DEVICE_TYPES.map((d) => (
              <label key={d} className="check">
                <input
                  type="checkbox"
                  checked={presentation.devices.allowed.includes(d)}
                  onChange={(e) => {
                    const allowed = e.target.checked
                      ? [...presentation.devices.allowed, d]
                      : presentation.devices.allowed.filter((x) => x !== d);
                    if (allowed.length)
                      onChange({
                        ...presentation,
                        devices: { ...presentation.devices, allowed: DEVICE_TYPES.filter((x) => allowed.includes(x)) },
                      });
                  }}
                />
                {DEVICE_NAMES[d]}
              </label>
            ))}
            <label className="field">
              Grids on narrow screens
              <select
                value={presentation.devices.gridOnMobile}
                onChange={(e) =>
                  onChange({ ...presentation, devices: { ...presentation.devices, gridOnMobile: e.target.value as 'cards' | 'scroll' } })
                }
              >
                <option value="cards">One card per row (recommended)</option>
                <option value="scroll">Full table, scroll sideways</option>
              </select>
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={presentation.readAloud}
                onChange={(e) => onChange({ ...presentation, readAloud: e.target.checked })}
              />
              Offer “Read aloud” on every question
            </label>
            <span className="muted small">
              Uses the speech voices on the respondent’s own device, in the survey language when one is installed. Nothing is uploaded.
            </span>
          </fieldset>
        ) : null}
      </div>
      <Preview
        key={`${def.pages.length}-${presentation.languages.length}`}
        def={def}
        presentation={pending ? { ...presentation, theme: pending.theme } : presentation}
      />
    </div>
  );
}
