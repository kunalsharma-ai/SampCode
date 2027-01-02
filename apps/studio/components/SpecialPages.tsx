'use client';
/**
 * Welcome page and Thank you page editors (issue #264). Both are items of their own in the Build outline: the
 * Welcome page always first, the Thank you page always last. Each has an on/off switch, ready-made templates,
 * a heading, designed content (visual editor or HTML with inline CSS), its button and a background, with a live
 * preview on desktop, tablet and phone in the survey's own design.
 */
import { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code2,
  Eraser,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Monitor,
  Smartphone,
  Tablet,
  Underline,
} from 'lucide-react';
import {
  THANK_YOU_TEMPLATES,
  WELCOME_TEMPLATES,
  themeSchema,
  type PageBackground,
  type PageTemplate,
  type SurveyDefinition,
  type Theme,
} from '@zapx/survey-schema';
import {
  RichContent,
  SurveyEndPage,
  SurveyHeader,
  SurveyIntroPage,
  defaultThemeCss,
  pageBackgroundStyle,
  safeFooterHref,
  sanitizeRichHtml,
  themeCss,
} from '@zapx/survey-renderer';
import { useConfirm } from '@/components/neon/ConfirmDialog';

const IMAGE_MAX_BYTES = 300_000;
const BACKGROUND_MAX_BYTES = 600_000;

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

/** Formatted text in a visual editor, or the same content as HTML with inline CSS. */
export function RichEditor({
  value,
  onChange,
  label,
}: {
  value: string | undefined;
  onChange: (html: string | undefined) => void;
  label: string;
}) {
  const confirm = useConfirm();
  const [mode, setMode] = useState<'visual' | 'html'>('visual');
  const [html, setHtml] = useState(value ?? '');
  const [note, setNote] = useState<string | null>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const emitted = useRef(value ?? '');
  const range = useRef<Range | null>(null);

  // Content changed from outside (a template, undo): show it.
  useEffect(() => {
    if ((value ?? '') === emitted.current) return;
    emitted.current = value ?? '';
    setHtml(value ?? '');
    if (box.current) box.current.innerHTML = sanitizeRichHtml(value ?? '').html;
  }, [value]);
  useEffect(() => {
    if (mode === 'visual' && box.current) box.current.innerHTML = sanitizeRichHtml(emitted.current).html;
  }, [mode]);

  const emit = (next: string) => {
    const v = next.trim() ? next : undefined;
    emitted.current = v ?? '';
    onChange(v);
  };
  const fromBox = () => {
    if (!box.current) return;
    emit(sanitizeRichHtml(box.current.innerHTML).html);
  };
  const saveRange = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && box.current?.contains(sel.anchorNode)) range.current = sel.getRangeAt(0).cloneRange();
  };
  const restoreRange = () => {
    box.current?.focus();
    const sel = window.getSelection();
    if (range.current && sel) {
      sel.removeAllRanges();
      sel.addRange(range.current);
    }
  };
  const cmd = (name: string, arg?: string) => {
    restoreRange();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(name, false, arg);
    saveRange();
    fromBox();
  };

  const toHtml = () => {
    setHtml(emitted.current);
    setNote(null);
    setMode('html');
  };
  const toVisual = async () => {
    const r = sanitizeRichHtml(html);
    if (r.removed.length) {
      const ok = await confirm({
        title: 'Some HTML is not supported',
        message: (
          <>
            <p style={{ marginTop: 0 }}>The visual editor and the survey keep only safe formatting. These will be removed:</p>
            <ul>
              {r.removed.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </>
        ),
        confirmLabel: 'Remove and switch',
        cancelLabel: 'Stay in HTML',
      });
      if (!ok) return;
    }
    emit(r.html);
    setMode('visual');
  };
  const onImage = async (file: File | undefined) => {
    setNote(null);
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type))
      return setNote('Use a PNG, JPEG, WebP or GIF picture.');
    if (file.size > IMAGE_MAX_BYTES) return setNote(`The picture must be ${IMAGE_MAX_BYTES / 1000} KB or smaller.`);
    cmd('insertImage', await readDataUrl(file));
  };
  const addLink = () => {
    const href = safeFooterHref(link.trim());
    if (!href) return setNote('Use a link starting with https://, http://, www. or mailto:.');
    setNote(null);
    setLinkOpen(false);
    setLink('');
    cmd('createLink', href);
  };
  const htmlWarnings = mode === 'html' ? sanitizeRichHtml(html).removed : [];
  const tool = (title: string, icon: React.ReactNode, onClick: () => void) => (
    <button
      type="button"
      className="icon sc-rich-tool"
      title={title}
      aria-label={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  return (
    <div className="sc-rich" data-testid="rich-editor">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong className="small">{label}</strong>
        <div className="sc-chips" role="group" aria-label="Editor mode">
          <button type="button" aria-pressed={mode === 'visual'} onClick={() => (mode === 'html' ? void toVisual() : undefined)}>
            Visual
          </button>
          <button type="button" aria-pressed={mode === 'html'} onClick={() => (mode === 'visual' ? toHtml() : undefined)}>
            <Code2 size={13} aria-hidden="true" /> HTML
          </button>
        </div>
      </div>
      {mode === 'visual' ? (
        <>
          <div className="sc-rich-toolbar" role="toolbar" aria-label="Formatting">
            {tool('Bold', <Bold size={15} />, () => cmd('bold'))}
            {tool('Italic', <Italic size={15} />, () => cmd('italic'))}
            {tool('Underline', <Underline size={15} />, () => cmd('underline'))}
            <select
              aria-label="Text style"
              defaultValue=""
              onMouseDown={saveRange}
              onChange={(e) => {
                if (e.target.value) cmd('formatBlock', e.target.value);
                e.target.value = '';
              }}
            >
              <option value="">Style</option>
              <option value="<p>">Paragraph</option>
              <option value="<h1>">Heading 1</option>
              <option value="<h2>">Heading 2</option>
              <option value="<h3>">Heading 3</option>
            </select>
            <select
              aria-label="Font size"
              defaultValue=""
              onMouseDown={saveRange}
              onChange={(e) => {
                if (e.target.value) cmd('fontSize', e.target.value);
                e.target.value = '';
              }}
            >
              <option value="">Size</option>
              <option value="2">Small</option>
              <option value="3">Normal</option>
              <option value="5">Large</option>
              <option value="6">Huge</option>
            </select>
            <label className="sc-rich-color" title="Text colour" onMouseDown={saveRange}>
              A
              <input type="color" aria-label="Text colour" onChange={(e) => cmd('foreColor', e.target.value)} />
            </label>
            <label className="sc-rich-color sc-rich-mark" title="Highlight colour" onMouseDown={saveRange}>
              H
              <input
                type="color"
                aria-label="Highlight colour"
                defaultValue="#fff59d"
                onChange={(e) => cmd('hiliteColor', e.target.value)}
              />
            </label>
            {tool('Align left', <AlignLeft size={15} />, () => cmd('justifyLeft'))}
            {tool('Align centre', <AlignCenter size={15} />, () => cmd('justifyCenter'))}
            {tool('Align right', <AlignRight size={15} />, () => cmd('justifyRight'))}
            {tool('Bulleted list', <List size={15} />, () => cmd('insertUnorderedList'))}
            {tool('Numbered list', <ListOrdered size={15} />, () => cmd('insertOrderedList'))}
            {tool('Link', <Link2 size={15} />, () => {
              saveRange();
              setLinkOpen((o) => !o);
            })}
            <label className="icon sc-rich-tool sc-file-btn" title="Picture or logo" onMouseDown={saveRange}>
              <ImagePlus size={15} aria-hidden="true" />
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label="Insert picture"
                onChange={(e) => void onImage(e.target.files?.[0])}
              />
            </label>
            {tool('Clear formatting', <Eraser size={15} />, () => cmd('removeFormat'))}
          </div>
          {linkOpen ? (
            <div className="row" style={{ gap: 6 }}>
              <input
                aria-label="Link address"
                placeholder="https://www.example.com"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addLink();
                  }
                }}
                style={{ flex: 1 }}
              />
              <button type="button" onClick={addLink}>
                Add link
              </button>
            </div>
          ) : null}
          <div
            ref={box}
            className="sc-rich-box zx-rich"
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={label}
            onInput={fromBox}
            onBlur={() => {
              saveRange();
              fromBox();
            }}
            onKeyUp={saveRange}
            onMouseUp={saveRange}
          />
        </>
      ) : (
        <>
          <textarea
            className="mono sc-rich-html"
            aria-label={`${label} (HTML)`}
            rows={12}
            value={html}
            spellCheck={false}
            onChange={(e) => {
              setHtml(e.target.value);
              emit(e.target.value);
            }}
          />
          {htmlWarnings.length ? (
            <div className="small" role="status" style={{ color: 'var(--warn)' }} data-testid="rich-html-warnings">
              Not supported, so respondents will not see: {htmlWarnings.join('; ')}.
            </div>
          ) : (
            <span className="muted small">HTML with inline CSS. Scripts, forms and outside files are never run or loaded.</span>
          )}
        </>
      )}
      {note ? (
        <p className="small" role="alert" style={{ color: 'var(--warn)', margin: 0 }}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  label,
  value,
  placeholder,
  onChange,
  area,
}: {
  label: string;
  value: string | undefined;
  placeholder?: string;
  onChange: (v: string | undefined) => void;
  area?: boolean;
}) {
  return (
    <label className="field">
      {label}
      {area ? (
        <textarea rows={4} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      ) : (
        <input value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      )}
    </label>
  );
}

function BackgroundEditor({ value, onChange }: { value?: PageBackground; onChange: (bg: PageBackground | undefined) => void }) {
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<PageBackground>) => {
    const next = { ...(value ?? {}), ...patch };
    for (const k of Object.keys(next) as (keyof PageBackground)[]) if (next[k] === undefined) delete next[k];
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <fieldset className="sc-page-bg-editor stack" data-testid="page-background">
      <legend>Background</legend>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <label className="check">
          <input type="checkbox" checked={!!value?.color} onChange={(e) => set({ color: e.target.checked ? '#f1f5f9' : undefined })} />{' '}
          Background colour
        </label>
        {value?.color ? (
          <input type="color" aria-label="Background colour" value={value.color} onChange={(e) => set({ color: e.target.value })} />
        ) : null}
        <label className="check">
          <input
            type="checkbox"
            checked={!!value?.textColor}
            onChange={(e) => set({ textColor: e.target.checked ? '#111827' : undefined })}
          />{' '}
          Text colour
        </label>
        {value?.textColor ? (
          <input
            type="color"
            aria-label="Text colour on the background"
            value={value.textColor}
            onChange={(e) => set({ textColor: e.target.value })}
          />
        ) : null}
      </div>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <label className="sc-file-btn">
          <ImagePlus size={15} aria-hidden="true" /> {value?.image ? 'Change background picture' : 'Background picture'}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Background picture"
            onChange={async (e) => {
              setError(null);
              const f = e.target.files?.[0];
              if (!f) return;
              if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return setError('Use a PNG, JPEG or WebP picture.');
              if (f.size > BACKGROUND_MAX_BYTES) return setError(`The picture must be ${BACKGROUND_MAX_BYTES / 1000} KB or smaller.`);
              set({ image: await readDataUrl(f) });
            }}
          />
        </label>
        {value?.image ? (
          <button type="button" className="link small" onClick={() => set({ image: undefined })}>
            Remove picture
          </button>
        ) : null}
      </div>
      {error ? (
        <p className="small" role="alert" style={{ color: 'var(--warn)', margin: 0 }}>
          {error}
        </p>
      ) : null}
      <span className="muted small">Without a background the page uses the survey design (Design tab).</span>
    </fieldset>
  );
}

const DEVICES = [
  { key: 'desktop', label: 'Desktop', width: 760, Icon: Monitor },
  { key: 'tablet', label: 'Tablet', width: 600, Icon: Tablet },
  { key: 'phone', label: 'Phone', width: 375, Icon: Smartphone },
] as const;

function DevicePreview({ theme, children }: { theme?: Theme; children: React.ReactNode }) {
  const [device, setDevice] = useState<(typeof DEVICES)[number]['key']>('desktop');
  const t = theme ?? themeSchema.parse({});
  const width = DEVICES.find((d) => d.key === device)!.width;
  return (
    <div className="stack sc-special-preview" data-testid="special-page-preview">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <strong className="small">Preview</strong>
        <div className="sc-chips" role="group" aria-label="Preview device">
          {DEVICES.map(({ key, label, Icon }) => (
            <button key={key} type="button" aria-pressed={device === key} onClick={() => setDevice(key)}>
              <Icon size={13} aria-hidden="true" /> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="sc-special-frame" data-device={device}>
        <style>{defaultThemeCss}</style>
        <style>{themeCss(t)}</style>
        <div className="zx-root zx-preview" style={{ width: '100%', maxWidth: width, minHeight: 0, margin: '0 auto' }}>
          <div className="zx-shell" style={{ padding: 16 }}>
            <div className="zx-card">
              <SurveyHeader theme={t} />
              {children}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Templates({ list, onPick, current }: { list: PageTemplate[]; onPick: (t: PageTemplate) => void; current?: string }) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <strong className="small">Templates</strong>
      <div className="sc-page-templates" data-testid="page-templates">
        {list.map((t) => (
          <button
            key={t.key}
            type="button"
            className="sc-page-template"
            aria-pressed={current === t.key}
            onClick={() => onPick(t)}
            title={t.description}
            style={pageBackgroundStyle(t.background)}
          >
            <strong>{t.name}</strong>
            <span className="small">{t.description}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The Welcome page: first item of the outline. */
export function WelcomePageEditor({
  def,
  onChange,
  theme,
}: {
  def: SurveyDefinition;
  onChange: (d: SurveyDefinition) => void;
  theme?: Theme;
}) {
  const confirm = useConfirm();
  const intro = def.intro ?? { enabled: false };
  const set = (patch: Partial<NonNullable<SurveyDefinition['intro']>>) => onChange({ ...def, intro: { ...intro, ...patch } });
  const pick = async (t: PageTemplate) => {
    if (
      (intro.content || intro.title) &&
      !(await confirm({
        title: `Use the ${t.name} template?`,
        message: 'The heading, content, button text and background are replaced. You can edit everything afterwards, or undo.',
        confirmLabel: 'Use template',
      }))
    )
      return;
    set({ enabled: true, template: t.key, title: t.title, content: t.content, startLabel: t.buttonLabel, background: t.background });
  };
  return (
    <section className="stack sc-special-page" aria-label="Welcome page" data-testid="welcome-page-section">
      <h2 style={{ margin: 0 }}>Welcome page</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Always the first screen, before the first question. It is not numbered and does not count as a question.
      </p>
      <label className="check">
        <input type="checkbox" checked={intro.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Show a welcome page before
        the first question
      </label>
      {intro.enabled ? (
        <div className="sc-special-grid">
          <div className="stack">
            <Templates list={WELCOME_TEMPLATES} onPick={(t) => void pick(t)} current={intro.template} />
            <Field label="Welcome page heading" value={intro.title} placeholder={def.title} onChange={(title) => set({ title })} />
            <RichEditor label="Content" value={intro.content} onChange={(content) => set({ content })} />
            <Field
              label="Instructions (one per line)"
              area
              value={intro.instructions}
              placeholder={'The survey takes about 10 minutes.\nThere are no right or wrong answers.'}
              onChange={(instructions) => set({ instructions })}
            />
            <Field
              label="Start button text"
              value={intro.startLabel}
              placeholder="Start survey"
              onChange={(startLabel) => set({ startLabel })}
            />
            <BackgroundEditor value={intro.background} onChange={(background) => set({ background })} />
            <span className="muted small">
              The welcome text and picture from Survey settings also show here. Translations (Languages tab) include this page.
            </span>
          </div>
          <DevicePreview theme={theme}>
            <SurveyIntroPage
              title={intro.title || def.title}
              text={def.welcome}
              instructions={intro.instructions}
              content={intro.content}
              background={intro.background}
              startLabel={intro.startLabel || 'Start survey'}
              onStart={() => undefined}
            />
          </DevicePreview>
        </div>
      ) : null}
    </section>
  );
}

/** The Thank you page: last item of the outline, shown to respondents who complete. */
export function ThankYouPageEditor({
  def,
  onChange,
  theme,
}: {
  def: SurveyDefinition;
  onChange: (d: SurveyDefinition) => void;
  theme?: Theme;
}) {
  const confirm = useConfirm();
  const outro = def.outro ?? { enabled: false };
  const set = (patch: Partial<NonNullable<SurveyDefinition['outro']>>) => onChange({ ...def, outro: { ...outro, ...patch } });
  const urlOk = !outro.buttonUrl || /^https:\/\/[^\s/]+\.[^\s]+$/.test(outro.buttonUrl);
  const pick = async (t: PageTemplate) => {
    if (
      (outro.content || outro.title) &&
      !(await confirm({
        title: `Use the ${t.name} template?`,
        message: 'The heading, content, button text and background are replaced. You can edit everything afterwards, or undo.',
        confirmLabel: 'Use template',
      }))
    )
      return;
    set({ enabled: true, template: t.key, title: t.title, content: t.content, buttonLabel: t.buttonLabel, background: t.background });
  };
  return (
    <section className="stack sc-special-page" aria-label="Thank you page" data-testid="thank-you-page-section">
      <h2 style={{ margin: 0 }}>Thank you page</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Always the last screen, for respondents who complete. Screen-outs and over-quota respondents keep their own end pages, and vendor
        end links and redirects work exactly as before.
      </p>
      <label className="check">
        <input type="checkbox" checked={outro.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> Show a designed thank you
        page to respondents who complete
      </label>
      {outro.enabled ? (
        <div className="sc-special-grid">
          <div className="stack">
            <Templates list={THANK_YOU_TEMPLATES} onPick={(t) => void pick(t)} current={outro.template} />
            <Field label="Thank you page heading" value={outro.title} placeholder="Thank you" onChange={(title) => set({ title })} />
            <RichEditor label="Content" value={outro.content} onChange={(content) => set({ content })} />
            <div className="sc-two">
              <Field
                label="Button text"
                value={outro.buttonLabel}
                placeholder="Visit our website"
                onChange={(buttonLabel) => set({ buttonLabel })}
              />
              <Field
                label="Button link"
                value={outro.buttonUrl}
                placeholder="https://www.example.com"
                onChange={(buttonUrl) => set({ buttonUrl })}
              />
            </div>
            {!urlOk ? (
              <p className="small" role="alert" style={{ color: 'var(--warn)', margin: 0 }}>
                The button link must start with https:// (the survey is not saved until it does).
              </p>
            ) : (
              <span className="muted small">The button shows only with a link, and opens it in a new tab.</span>
            )}
            <BackgroundEditor value={outro.background} onChange={(background) => set({ background })} />
          </div>
          <DevicePreview theme={theme}>
            <SurveyEndPage
              status="complete"
              title={outro.title || 'Thank you'}
              message={def.thankYou || 'Thank you for your time.'}
              redirectUrl={null}
              delaySeconds={0}
              body={outro.content ? <RichContent html={outro.content} testId="survey-thanks-content" /> : undefined}
              link={outro.buttonUrl && urlOk ? { label: outro.buttonLabel || outro.buttonUrl, url: outro.buttonUrl } : undefined}
              style={pageBackgroundStyle(outro.background)}
            />
          </DevicePreview>
        </div>
      ) : null}
    </section>
  );
}
