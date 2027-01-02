/**
 * Respondent-facing question components, shared by the hosted runtime and the studio preview
 * (and later the CAPI app). Rendering only: routing and validation live in @zapx/logic-engine.
 *
 * All survey text is rendered as plain text (never as HTML), so questionnaire content and piped
 * answers cannot inject markup or scripts.
 */
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { conditionHoldsFor, conjointTasksFor, maxDiffSetsFor } from '@zapx/logic-engine';
import type { AnswerValue, Answers, DeviceSettings, Option, Question, QuestionMedia, Theme } from '@zapx/survey-schema';
import { SURVEY_TOPICS, answerIcons, formatNumber, instructionLines, textDirection } from '@zapx/survey-schema';
import { DEFAULT_EYE_MESSAGES, EYETRACK_CSS, EyeTrack, type EyeTrackMessages, type EyeTrackingHost } from './eyetrack';
import { sanitizeQuestionHtml } from './html';
import { footerHasHtml, parseFooter, type FooterNode } from './footer';
import { parseRich, richIsEmpty, type RichNode } from './rich';
import { ENDPAGE_CSS } from './endpage';
import { fontFaceCss, fontStack } from './fonts';
import { BrandedWelcome, PanelLogo, SurveyIcon, sectionIconFor, useExperience } from './experience';

export * from './gaze';
export { DEFAULT_END_TEXT, SurveyEndPage, displayHost, type EndPageText, type EndStatus } from './endpage';
export { sanitizeQuestionHtml, textToHtml } from './html';
export { footerHasHtml, footerPlainText, footerWarnings, parseFooter, safeFooterHref, type FooterNode } from './footer';
export { parseRich, richIsEmpty, richNodesToHtml, richPlainText, safeStyle, sanitizeRichHtml, type RichNode, type RichParse } from './rich';
export {
  SURVEY_FONTS,
  SURVEY_FONT_KIND_NAMES,
  SURVEY_FONT_PATH,
  fontFaceCss,
  fontStack,
  hostedFontFiles,
  type SurveyFont,
  type SurveyFontKind,
} from './fonts';
export {
  BrandedEndFoot,
  BrandedEndTop,
  BrandedWelcome,
  ExperienceProvider,
  PanelLogo,
  SURVEY_ICON_SET,
  SurveyIcon,
  TopicHero,
  experienceCss,
  sectionIconFor,
  useExperience,
} from './experience';
export { DEFAULT_EYE_MESSAGES, EyeTrack, type EyeTrackMessages, type EyeTrackingHost, type FaceLandmarkSource } from './eyetrack';
export {
  AUTO_ADVANCE_CSS,
  AutoAdvanceNote,
  autoAdvanceEligible,
  readyToAutoAdvance,
  useAutoAdvance,
  type AutoAdvanceSettings,
} from './autoadvance';
export { COVER_CSS, SectionCover } from './sections';

export type DisplayQuestion = Question & {
  renderedText?: string;
  /** Custom HTML with piped answers escaped (from renderQuestion); sanitized again before it is shown. */
  renderedHtml?: string;
  condition?: string;
  /** MaxDiff sets or conjoint tasks for this respondent (from renderQuestion). */
  design?: { version: number; sets?: number[][]; tasks?: number[][][] };
};

export interface FieldErrors {
  [questionId: string]: string | undefined;
}

/** Questions to show right now, re-evaluating same-page conditions as answers change. */
export function visibleOnPage(questions: DisplayQuestion[], answers: Answers, context: Answers = {}): DisplayQuestion[] {
  return questions.filter((q) => conditionHoldsFor(q.condition, { ...context, ...answers }));
}

/** Keep only answers to visible questions (hidden ones are not submitted). */
export function answersToSubmit(questions: DisplayQuestion[], answers: Answers, context: Answers = {}): Answers {
  const visible = visibleOnPage(questions, answers, context);
  const out: Answers = {};
  for (const q of visible) if (q.type !== 'info' && answers[q.id] !== undefined) out[q.id] = answers[q.id]!;
  return out;
}

/** Respondent-screen words the components need (translated by the host; English defaults). */
export interface RendererMessages extends EyeTrackMessages {
  rankUp: string;
  rankDown: string;
  sumRemaining: string;
  playToEnd: string;
  readAloud: string;
  stopReading: string;
  takePhoto: string;
  retakePhoto: string;
  photoUploading: string;
  photoFailed: string;
  photoSaved: string;
  /** Card sort: the tray of cards not yet put in a group. */
  unsorted: string;
  signHere: string;
  clearSignature: string;
  scanCode: string;
  stopScan: string;
  scanUnavailable: string;
  choiceSet: string;
  choiceTask: string;
  choiceOption: string;
  useLocation: string;
  locationUnavailable: string;
  /** Multiple answer grid: shown above the table. */
  gridMultiHint: string;
}
export const DEFAULT_RENDERER_MESSAGES: RendererMessages = {
  ...DEFAULT_EYE_MESSAGES,
  useLocation: 'Use my current location',
  locationUnavailable: 'Your location could not be read. Type it instead.',
  unsorted: 'Not sorted',
  takePhoto: 'Take or choose a photo',
  retakePhoto: 'Use a different photo',
  photoUploading: 'Uploading the photo…',
  photoFailed: 'The photo could not be uploaded. Try again.',
  photoSaved: 'Photo saved.',
  rankUp: 'Move up',
  rankDown: 'Move down',
  sumRemaining: 'Remaining: {n}',
  playToEnd: 'Please play the media to the end to continue.',
  readAloud: 'Read aloud',
  stopReading: 'Stop reading',
  signHere: 'Sign in the box with your finger, a pen or the mouse.',
  clearSignature: 'Clear',
  scanCode: 'Scan with the camera',
  stopScan: 'Stop scanning',
  scanUnavailable: 'This device cannot scan codes. Type the code instead.',
  choiceSet: 'Set {n} of {total}',
  choiceTask: 'Choice {n} of {total}',
  choiceOption: 'Option {n}',
  gridMultiHint: 'Select all that apply in each row.',
};

/** Where media files are loaded from: the API's public media endpoint by default. */
export const defaultMediaUrl = (id: string) => `/api/public/media/${encodeURIComponent(id)}`;

/**
 * Video and audio the respondent must still play to the end on this page (by question id). Hosts
 * keep Next disabled until this is empty. It is a respondent-side courtesy, not proof of viewing.
 */
export function pendingMedia(questions: DisplayQuestion[], answers: Answers, context: Answers, played: ReadonlySet<string>): string[] {
  return visibleOnPage(questions, answers, context)
    .filter((q) => q.media && q.media.kind !== 'image' && q.media.requireComplete && !played.has(q.id))
    .map((q) => q.id);
}

/**
 * Where photo answers go. The host stores the file (the runtime uploads it, the CAPI app keeps it on
 * the device until sync, the studio preview keeps it in memory) and returns the reference to submit.
 */
export interface PhotoHandler {
  take: (questionId: string, photo: Blob) => Promise<string>;
  /** A URL to show the photo behind a reference, if the host still has it. */
  preview?: (ref: string) => string | undefined;
}

/** Longest side of a photo after shrinking, in pixels. */
export const PHOTO_MAX_SIDE = 1600;

/**
 * Shrink a photo and re-encode it as JPEG before it leaves the device. Re-encoding also drops the
 * camera's metadata (EXIF), which can hold the exact place and time the photo was taken. A photo
 * the browser cannot decode is refused rather than sent with its metadata.
 */
export async function shrinkPhoto(file: Blob, maxSide = PHOTO_MAX_SIDE): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!out) throw new Error('The photo could not be read');
  return out;
}

/**
 * Fraud signals of one page (Milestone 12): keyboard, pointer and touch input, pasted open answers and
 * the honeypot. Nothing typed is recorded, only counts and question ids. Attach `handlers` to the
 * page's form, put <Honeypot> inside it, and send `read()` with the answers.
 */
export function usePageSignals() {
  const honeypot = useRef<HTMLInputElement>(null);
  // One stable object: hosts can depend on `reset` without re-running effects on every render.
  return useMemo(() => {
    let interactions = 0;
    let pasted = new Set<string>();
    const count = () => {
      interactions++;
    };
    return {
      handlers: {
        onKeyDownCapture: count,
        onPointerDownCapture: count,
        onTouchStartCapture: count,
        onPasteCapture: (e: { target: EventTarget }) => {
          const q = (e.target as HTMLElement).closest?.('[data-question]')?.getAttribute('data-question');
          if (q) pasted.add(q);
        },
      },
      honeypot,
      read: () => ({ interactions, pasted: [...pasted], ...(honeypot.current?.value ? { hp: true } : {}) }),
      reset: () => {
        interactions = 0;
        pasted = new Set();
        if (honeypot.current) honeypot.current.value = '';
      },
    };
  }, []);
}

/** A field people never see or reach (hidden from view, screen readers and the tab order); bots fill it in. */
export function Honeypot({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  return (
    <div className="zx-hp" aria-hidden="true">
      <label>
        Website
        <input ref={inputRef} type="text" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
    </div>
  );
}

export interface SurveyPageProps {
  questions: DisplayQuestion[];
  answers: Answers;
  context?: Answers;
  errors?: FieldErrors;
  disabled?: boolean;
  onChange: (questionId: string, value: AnswerValue) => void;
  /** Builds the URL of a media file from its id. */
  mediaUrl?: (id: string) => string;
  /** Called when a video or audio clip has been played to the end. */
  onMediaPlayed?: (questionId: string) => void;
  /** Show a "Read aloud" button on each question (the device's speech voices). */
  readAloud?: boolean;
  /** Language of the text, for read aloud voices. */
  language?: string;
  messages?: Partial<RendererMessages>;
  /** Stores photo answers. Without it, photo questions say they cannot be answered here. */
  photos?: PhotoHandler;
  /** Face landmarks for webcam eye tracking. Without it, eye-tracking tasks are stored as unavailable. */
  eyeTracking?: EyeTrackingHost;
  /**
   * One question at a time (focus and conversational layouts): show only the visible question at this
   * index. Answers of the other questions stay in `answers`, so the page is still submitted as a whole.
   */
  focusIndex?: number;
}

/** Number of steps of a page in a one-question-at-a-time layout (its visible questions). */
export function focusSteps(questions: DisplayQuestion[], answers: Answers, context: Answers = {}): DisplayQuestion[] {
  return visibleOnPage(questions, answers, context);
}

/** Whether a theme shows one question at a time. */
export const isOneAtATime = (theme?: Pick<Theme, 'layout'>) => theme?.layout === 'focus' || theme?.layout === 'conversational';

export function SurveyPage({
  questions,
  answers,
  context,
  errors = {},
  disabled,
  onChange,
  mediaUrl = defaultMediaUrl,
  onMediaPlayed,
  readAloud,
  language,
  messages,
  photos,
  eyeTracking,
  focusIndex,
}: SurveyPageProps) {
  const all = visibleOnPage(questions, answers, context);
  const visible =
    focusIndex === undefined ? all : all.slice(Math.min(focusIndex, all.length - 1), Math.min(focusIndex, all.length - 1) + 1);
  const msg = { ...DEFAULT_RENDERER_MESSAGES, ...messages };
  return (
    <LanguageContext.Provider value={language}>
      <div className={`zx-page${focusIndex !== undefined ? ' zx-page-focus' : ''}`} dir={textDirection(language)} lang={language}>
        {visible.map((q) => (
          <QuestionView
            key={q.id}
            question={q}
            value={answers[q.id] ?? null}
            error={errors[q.id]}
            disabled={disabled}
            onChange={(v) => onChange(q.id, v)}
            mediaUrl={mediaUrl}
            onMediaPlayed={onMediaPlayed ? () => onMediaPlayed(q.id) : undefined}
            readAloud={readAloud}
            language={language}
            messages={msg}
            photos={photos}
            eyeTracking={eyeTracking}
          />
        ))}
      </div>
    </LanguageContext.Provider>
  );
}

/** Language of the page, for number formats. */
const LanguageContext = createContext<string | undefined>(undefined);
const useNumber = () => {
  const lang = useContext(LanguageContext);
  return (n: number) => formatNumber(n, lang);
};

interface QuestionViewProps {
  question: DisplayQuestion;
  value: AnswerValue;
  error?: string;
  disabled?: boolean;
  onChange: (v: AnswerValue) => void;
  mediaUrl?: (id: string) => string;
  onMediaPlayed?: () => void;
  readAloud?: boolean;
  language?: string;
  messages?: RendererMessages;
  photos?: PhotoHandler;
  eyeTracking?: EyeTrackingHost;
}

/** What read aloud says for a question: its text, help and answer labels. */
export function spokenText(q: DisplayQuestion): string {
  const parts = [q.renderedText ?? q.text];
  if (q.type === 'info') return parts.join('. ');
  if (q.help) parts.push(q.help);
  if ('options' in q) parts.push(q.options.map((o) => o.label).join(', '));
  if (q.type === 'grid') parts.push(q.rows.map((r) => r.label).join(', '), q.columns.map((c) => c.label).join(', '));
  if (q.type === 'scale' && (q.minLabel || q.maxLabel)) parts.push(`${q.min} ${q.minLabel ?? ''}, ${q.max} ${q.maxLabel ?? ''}`);
  return parts.join('. ');
}

function ReadAloud({ text, language, messages }: { text: string; language?: string; messages: RendererMessages }) {
  const [speaking, setSpeaking] = useState(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);
  if (!supported) return null;
  const toggle = () => {
    const synth = window.speechSynthesis;
    synth.cancel();
    if (speaking) return setSpeaking(false);
    const u = new SpeechSynthesisUtterance(text);
    if (language) u.lang = language;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    setSpeaking(true);
    synth.speak(u);
  };
  return (
    <button type="button" className="zx-read-aloud" onClick={toggle} aria-pressed={speaking}>
      <span aria-hidden="true">{speaking ? '■' : '🔊'}</span> {speaking ? messages.stopReading : messages.readAloud}
    </button>
  );
}

function MediaBlock({ media, url, onPlayed }: { media: QuestionMedia; url: string; onPlayed?: () => void }) {
  const content =
    media.kind === 'image' ? (
      <img className="zx-media-img" src={url} alt={media.alt} loading="lazy" />
    ) : media.kind === 'video' ? (
      <video
        className="zx-media-video"
        src={url}
        controls
        playsInline
        preload="metadata"
        aria-label={media.alt || undefined}
        onEnded={onPlayed}
      />
    ) : (
      <audio className="zx-media-audio" src={url} controls preload="metadata" aria-label={media.alt || undefined} onEnded={onPlayed} />
    );
  return (
    <figure className={`zx-media zx-media-${media.kind}`}>
      {content}
      {media.caption ? <figcaption>{media.caption}</figcaption> : null}
    </figure>
  );
}

export function QuestionView({
  question: q,
  value,
  error,
  disabled,
  onChange,
  mediaUrl = defaultMediaUrl,
  onMediaPlayed,
  readAloud,
  language,
  messages = DEFAULT_RENDERER_MESSAGES,
  photos,
  eyeTracking,
}: QuestionViewProps) {
  const id = useId();
  const text = q.renderedText ?? q.text;
  const media = q.media ? <MediaBlock media={q.media} url={mediaUrl(q.media.id)} onPlayed={onMediaPlayed} /> : null;
  const speak = readAloud ? <ReadAloud text={spokenText(q)} language={language} messages={messages} /> : null;
  const html = useMemo(() => {
    const source = q.renderedHtml ?? q.html;
    return source ? sanitizeQuestionHtml(source) : null;
  }, [q.renderedHtml, q.html]);
  if (q.type === 'info') {
    return (
      <section className="zx-question zx-info" data-question={q.id}>
        {html !== null ? <div className="zx-text zx-html" dangerouslySetInnerHTML={{ __html: html }} /> : <p className="zx-text">{text}</p>}
        {speak}
        {media}
      </section>
    );
  }
  const errId = `${id}-err`;
  const helpId = `${id}-help`;
  const describedBy = [q.help ? helpId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset
      className={`zx-question zx-type-${q.type}${error ? ' zx-has-error' : ''}`}
      data-question={q.id}
      aria-describedby={describedBy}
      aria-invalid={!!error}
      disabled={disabled}
    >
      <legend className={html !== null ? 'zx-sr-only' : 'zx-text'}>
        {text}
        {q.required ? (
          <span className="zx-required" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
        {q.required ? <span className="zx-sr-only"> (required)</span> : null}
      </legend>
      {html !== null ? (
        <div className="zx-text zx-html" aria-hidden="true">
          <div dangerouslySetInnerHTML={{ __html: html }} />
          {q.required ? <span className="zx-required"> *</span> : null}
        </div>
      ) : null}
      {speak}
      {q.help ? (
        <p className="zx-help" id={helpId}>
          {q.help}
        </p>
      ) : null}
      {media}
      {(q.type === 'single' || q.type === 'multi') && q.display === 'dropdown' ? (
        <ChoiceDropdown label={text} options={q.options} multiple={q.type === 'multi'} value={value} onChange={onChange} />
      ) : null}
      {q.type === 'single' && q.display === 'search' ? (
        <SearchSelect label={text} options={q.options} value={value} onChange={onChange} />
      ) : null}
      {q.type === 'single' && q.display !== 'dropdown' && q.display !== 'search' ? (
        <ChoiceList
          name={id}
          options={q.options}
          multiple={false}
          value={value}
          onChange={onChange}
          mediaUrl={mediaUrl}
          cards={q.display === 'cards'}
          icons={q.answerIcons !== false}
        />
      ) : null}
      {q.type === 'multi' && q.display !== 'dropdown' ? (
        <ChoiceList
          name={id}
          options={q.options}
          multiple
          value={value}
          onChange={onChange}
          mediaUrl={mediaUrl}
          cards={q.display === 'cards'}
          icons={q.answerIcons !== false}
        />
      ) : null}
      {q.type === 'scale' ? <Scale question={q} name={id} value={value} onChange={onChange} /> : null}
      {q.type === 'ranking' ? <Ranking question={q} value={value} onChange={onChange} messages={messages} mediaUrl={mediaUrl} /> : null}
      {q.type === 'sum' ? <ConstantSum question={q} value={value} onChange={onChange} messages={messages} /> : null}
      {q.type === 'photo' ? (
        <PhotoInput questionId={q.id} label={text} value={value} onChange={onChange} handler={photos} messages={messages} />
      ) : null}
      {q.type === 'maxdiff' ? <MaxDiff question={q} design={q.design} value={value} onChange={onChange} messages={messages} /> : null}
      {q.type === 'conjoint' ? <Conjoint question={q} design={q.design} value={value} onChange={onChange} messages={messages} /> : null}
      {q.type === 'signature' ? <SignaturePad label={text} value={value} onChange={onChange} messages={messages} /> : null}
      {q.type === 'barcode' ? (
        <BarcodeInput label={text} maxLength={q.maxLength} value={value} onChange={onChange} messages={messages} />
      ) : null}
      {q.type === 'open' ? (
        <DontKnowWrap dontKnow={q.dontKnow} name={id} value={value} onChange={onChange}>
          {(dk) =>
            q.multiline ? (
              <textarea
                className="zx-input zx-textarea"
                aria-label={text}
                maxLength={q.maxLength}
                minLength={q.minLength}
                placeholder={q.placeholder}
                rows={4}
                disabled={dk}
                value={typeof value === 'string' ? value : ''}
                onChange={(e) => onChange(e.target.value)}
              />
            ) : (
              <OpenInput
                format={q.format}
                label={text}
                maxLength={q.maxLength}
                placeholder={q.placeholder}
                min={q.minDate}
                max={q.maxDate}
                disabled={dk}
                value={value}
                onChange={onChange}
                messages={messages}
              />
            )
          }
        </DontKnowWrap>
      ) : null}
      {q.type === 'numeric' && q.display === 'slider' && q.min !== undefined && q.max !== undefined ? (
        <DontKnowWrap dontKnow={q.dontKnow} name={id} value={value} onChange={onChange}>
          {() => <Slider question={q} label={text} value={value === q.dontKnow?.code ? null : value} onChange={onChange} />}
        </DontKnowWrap>
      ) : null}
      {q.type === 'numeric' && !(q.display === 'slider' && q.min !== undefined && q.max !== undefined) ? (
        <DontKnowWrap dontKnow={q.dontKnow} name={id} value={value} onChange={onChange}>
          {(dk) => (
            <div className="zx-numeric">
              <input
                className="zx-input"
                type="number"
                inputMode={q.integer ? 'numeric' : 'decimal'}
                aria-label={text}
                placeholder={q.placeholder}
                min={q.min}
                max={q.max}
                step={q.integer ? 1 : 'any'}
                disabled={dk}
                value={dk ? '' : typeof value === 'number' ? value : typeof value === 'string' ? value : ''}
                onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as unknown as number))}
              />
              {q.unit ? <span className="zx-unit">{q.unit}</span> : null}
            </div>
          )}
        </DontKnowWrap>
      ) : null}
      {q.type === 'grid' ? <Grid question={q} name={id} value={value} onChange={onChange} hint={messages.gridMultiHint} /> : null}
      {q.type === 'cardsort' ? <CardSort question={q} value={value} onChange={onChange} messages={messages} /> : null}
      {q.type === 'hotspot' ? <Hotspot question={q} value={value} onChange={onChange} mediaUrl={mediaUrl} /> : null}
      {q.type === 'eyetrack' ? (
        <EyeTrack
          question={q}
          value={value}
          onChange={onChange}
          imageUrl={q.image ? mediaUrl(q.image) : undefined}
          host={eyeTracking}
          messages={messages}
        />
      ) : null}
      {error ? (
        <p className="zx-error" id={errId} role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** An exclusive "Don't know" box under a text or number answer: ticking it stores its code and blocks the input. */
function DontKnowWrap({
  dontKnow,
  name,
  value,
  onChange,
  children,
}: {
  dontKnow?: { code: number; label: string };
  name: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  children: (dk: boolean) => React.ReactNode;
}) {
  const dk = !!dontKnow && value === dontKnow.code;
  if (!dontKnow) return <>{children(false)}</>;
  return (
    <>
      {children(dk)}
      <label className={`zx-option zx-dontknow${dk ? ' zx-selected' : ''}`}>
        <input type="checkbox" name={`${name}-dk`} checked={dk} onChange={(e) => onChange(e.target.checked ? dontKnow.code : null)} />
        <span>{dontKnow.label}</span>
      </label>
    </>
  );
}

const OPEN_INPUT_TYPES: Record<string, string> = { email: 'email', phone: 'tel', date: 'date', time: 'time', datetime: 'datetime-local' };

function OpenInput({
  format,
  label,
  maxLength,
  placeholder,
  min,
  max,
  disabled,
  value,
  onChange,
  messages,
}: {
  format?: string;
  label: string;
  maxLength: number;
  placeholder?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const [locError, setLocError] = useState(false);
  const input = (
    <input
      className="zx-input"
      type={(format && OPEN_INPUT_TYPES[format]) || 'text'}
      inputMode={format === 'phone' ? 'tel' : format === 'email' ? 'email' : undefined}
      autoComplete={format === 'email' ? 'email' : format === 'phone' ? 'tel' : undefined}
      aria-label={label}
      maxLength={maxLength}
      placeholder={placeholder}
      min={format === 'date' ? min : format === 'datetime' && min ? `${min}T00:00` : undefined}
      max={format === 'date' ? max : format === 'datetime' && max ? `${max}T23:59` : undefined}
      disabled={disabled}
      value={typeof value === 'string' ? value : ''}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  if (format !== 'location') return input;
  const locate = () => {
    setLocError(false);
    if (typeof navigator === 'undefined' || !navigator.geolocation) return setLocError(true);
    navigator.geolocation.getCurrentPosition(
      (p) => onChange(`${p.coords.latitude.toFixed(5)},${p.coords.longitude.toFixed(5)}`),
      () => setLocError(true),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };
  return (
    <div className="zx-location">
      {input}
      <button type="button" className="zx-button zx-secondary" onClick={locate} disabled={disabled}>
        {messages.useLocation}
      </button>
      {locError ? <p className="zx-help">{messages.locationUnavailable}</p> : null}
    </div>
  );
}

/** Single choice as a select box, or multiple choice as a compact dropdown of checkboxes. */
function ChoiceDropdown({
  label,
  options,
  multiple,
  value,
  onChange,
}: {
  label: string;
  options: Option[];
  multiple: boolean;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
}) {
  if (!multiple) {
    return (
      <select
        className="zx-input zx-select"
        aria-label={label}
        value={typeof value === 'number' ? String(value) : ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  const selected = new Set<number>(Array.isArray(value) ? value : []);
  const toggle = (o: Option) => {
    const next = new Set(selected);
    if (next.has(o.code)) next.delete(o.code);
    else {
      if (o.exclusive) next.clear();
      else for (const x of options) if (x.exclusive) next.delete(x.code);
      next.add(o.code);
    }
    onChange(next.size ? [...next] : null);
  };
  const summary = options
    .filter((o) => selected.has(o.code))
    .map((o) => o.label)
    .join(', ');
  return (
    <details className="zx-multi-dropdown">
      <summary className="zx-input">{summary || '—'}</summary>
      <div className="zx-options" role="group" aria-label={label}>
        {options.map((o) => (
          <label key={o.code} className={`zx-option${selected.has(o.code) ? ' zx-selected' : ''}`}>
            <span className="zx-option-row">
              <input type="checkbox" value={o.code} checked={selected.has(o.code)} onChange={() => toggle(o)} />
              <span>{o.label}</span>
            </span>
          </label>
        ))}
      </div>
    </details>
  );
}

function ChoiceList({
  name,
  options,
  multiple,
  value,
  onChange,
  mediaUrl = defaultMediaUrl,
  cards,
  icons: iconsAllowed = true,
}: {
  name: string;
  options: Option[];
  multiple: boolean;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  mediaUrl?: (id: string) => string;
  /** Large tiles (picture choice, interactive cards). */
  cards?: boolean;
  /** The question allows answer icons (ADR 0102); they show only when the survey's brand design has them on. */
  icons?: boolean;
}) {
  const experience = useExperience();
  const withImages = options.some((o) => o.image);
  const icons = useMemo(
    () => (experience && !withImages ? answerIcons(options, experience.topic, experience.answerIcons && iconsAllowed) : null),
    [experience, withImages, options, iconsAllowed],
  );
  const selected = new Set<number>(Array.isArray(value) ? value : typeof value === 'number' ? [value] : []);
  const toggle = (o: Option) => {
    if (!multiple) return onChange(o.code);
    const next = new Set(selected);
    if (next.has(o.code)) next.delete(o.code);
    else {
      if (o.exclusive) next.clear();
      else for (const x of options) if (x.exclusive) next.delete(x.code);
      next.add(o.code);
    }
    onChange(next.size ? [...next] : null);
  };
  return (
    <div
      className={`zx-options${withImages ? ' zx-image-options' : ''}${cards ? ' zx-card-options' : ''}${icons ? ' zx-icon-options' : ''}`}
      role={multiple ? 'group' : 'radiogroup'}
    >
      {options.map((o, i) => (
        <label key={o.code} className={`zx-option${selected.has(o.code) ? ' zx-selected' : ''}${o.image ? ' zx-has-image' : ''}`}>
          {/* The label text names the picture, so the image itself is decorative for screen readers. */}
          {o.image ? <img className="zx-option-img" src={mediaUrl(o.image)} alt="" loading="lazy" /> : null}
          <span className="zx-option-row">
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={name}
              value={o.code}
              checked={selected.has(o.code)}
              onChange={() => toggle(o)}
            />
            {icons ? (
              <span className="zx-opt-icon" aria-hidden="true" data-icon={icons[i] ?? ''}>
                {icons[i] ? (
                  <SurveyIcon id={icons[i]!} size={cards ? 24 : 19} />
                ) : (
                  <span className="zx-opt-letter">{String.fromCharCode(65 + (i % 26))}</span>
                )}
              </span>
            ) : null}
            <span>{o.label}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/** Faces from very unhappy to very happy, spread over the scale's points. */
const EMOJI_FACES = ['😠', '🙁', '😐', '🙂', '😄'];
function emojiFor(n: number, min: number, max: number): string {
  if (max <= min) return EMOJI_FACES[2]!;
  const i = Math.round(((n - min) / (max - min)) * (EMOJI_FACES.length - 1));
  return EMOJI_FACES[Math.max(0, Math.min(EMOJI_FACES.length - 1, i))]!;
}

/**
 * Searchable dropdown: type to filter a long list (countries, brands), then pick. A combobox with a
 * list box, usable with the keyboard (arrows, Enter, Escape).
 */
function SearchSelect({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option[];
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
}) {
  const chosen = options.find((o) => o.code === value);
  const [query, setQuery] = useState(chosen?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  useEffect(() => {
    if (chosen) setQuery(chosen.label);
  }, [chosen]);
  const q = query.trim().toLowerCase();
  const matches = (q && q !== chosen?.label.toLowerCase() ? options.filter((o) => o.label.toLowerCase().includes(q)) : options).slice(
    0,
    200,
  );
  const pick = (o: Option) => {
    onChange(o.code);
    setQuery(o.label);
    setOpen(false);
  };
  return (
    <div className="zx-search-select">
      <input
        className="zx-input"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${listId}-${matches[active]!.code}` : undefined}
        placeholder="Type to search…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
          if (chosen && e.target.value !== chosen.label) onChange(null);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && open && matches[active]) {
            e.preventDefault();
            pick(matches[active]!);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open ? (
        <ul className="zx-search-list" role="listbox" id={listId} aria-label={label}>
          {matches.length ? (
            matches.map((o, i) => (
              <li
                key={o.code}
                id={`${listId}-${o.code}`}
                role="option"
                aria-selected={o.code === value}
                className={`zx-search-item${i === active ? ' zx-active' : ''}${o.code === value ? ' zx-selected' : ''}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
              >
                {o.label}
              </li>
            ))
          ) : (
            <li className="zx-search-empty" role="option" aria-selected={false} aria-disabled="true">
              No match
            </li>
          )}
        </ul>
      ) : null}
    </div>
  );
}

function Scale({
  question: q,
  name,
  value,
  onChange,
}: {
  question: Extract<Question, { type: 'scale' }>;
  name: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
}) {
  const points: number[] = [];
  for (let i = q.min; i <= q.max; i++) points.push(i);
  return (
    <div className="zx-scale-wrap">
      <div
        className={`zx-scale${q.display === 'stars' ? ' zx-stars' : ''}${q.display === 'emoji' ? ' zx-emoji' : ''}`}
        role="radiogroup"
        style={{ ['--zx-points' as string]: points.length }}
      >
        {points.map((n) => (
          <label
            key={n}
            className={`zx-scale-point${value === n ? ' zx-selected' : ''}${q.display === 'stars' && typeof value === 'number' && value !== q.dontKnow?.code && n <= value ? ' zx-star-on' : ''}`}
          >
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              aria-label={n === q.min && q.minLabel ? `${n} ${q.minLabel}` : n === q.max && q.maxLabel ? `${n} ${q.maxLabel}` : String(n)}
            />
            <span aria-hidden="true">{q.display === 'stars' ? '★' : q.display === 'emoji' ? emojiFor(n, q.min, q.max) : n}</span>
          </label>
        ))}
      </div>
      {q.minLabel || q.maxLabel ? (
        <div className="zx-scale-ends" aria-hidden="true">
          <span>{q.minLabel}</span>
          <span>{q.maxLabel}</span>
        </div>
      ) : null}
      {q.dontKnow ? (
        <label className={`zx-option zx-scale-dk${value === q.dontKnow.code ? ' zx-selected' : ''}`}>
          <input
            type="radio"
            name={name}
            value={q.dontKnow.code}
            checked={value === q.dontKnow.code}
            onChange={() => onChange(q.dontKnow!.code)}
          />
          <span>{q.dontKnow.label}</span>
        </label>
      ) : null}
    </div>
  );
}

function Slider({
  question: q,
  label,
  value,
  onChange,
}: {
  question: Extract<Question, { type: 'numeric' }>;
  label: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
}) {
  const min = q.min!;
  const max = q.max!;
  const n = typeof value === 'number' ? value : typeof value === 'string' && value !== '' ? Number(value) : null;
  const touched = n !== null && Number.isFinite(n);
  const fmt = useNumber();
  const shown = touched ? `${fmt(n!)}${q.unit ? ` ${q.unit}` : ''}` : '';
  return (
    <div className={`zx-slider${touched ? '' : ' zx-untouched'}`}>
      <div className="zx-slider-value" aria-hidden="true">
        {touched ? shown : '–'}
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={q.step ?? (q.integer ? 1 : (max - min) / 100)}
        // Untouched sliders sit in the middle but have no answer until moved.
        value={touched ? n! : (min + max) / 2}
        aria-label={label}
        aria-valuetext={touched ? shown : 'Not answered'}
        onChange={(e) => onChange(Number(e.target.value))}
        onClick={(e) => onChange(Number((e.target as HTMLInputElement).value))}
      />
      <div className="zx-scale-ends" aria-hidden="true">
        <span>{q.minLabel ?? fmt(min)}</span>
        <span>{q.maxLabel ?? fmt(max)}</span>
      </div>
    </div>
  );
}

/**
 * Ranking by tapping: tap items in order of preference, then fine-tune with the up and down buttons.
 * Works with a keyboard, a screen reader and touch, unlike drag and drop.
 */
function Ranking({
  question: q,
  value,
  onChange,
  messages,
  mediaUrl = defaultMediaUrl,
}: {
  question: Extract<Question, { type: 'ranking' }>;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
  mediaUrl?: (id: string) => string;
}) {
  const need = Math.min(q.rankCount ?? q.options.length, q.options.length);
  const ranked = (Array.isArray(value) ? value : []).filter((c) => q.options.some((o) => o.code === c));
  const label = (code: number) => q.options.find((o) => o.code === code)!;
  const set = (list: number[]) => onChange(list.length ? list : null);
  const move = (i: number, d: -1 | 1) => {
    const next = [...ranked];
    [next[i], next[i + d]] = [next[i + d]!, next[i]!];
    set(next);
  };
  const unranked = q.options.filter((o) => !ranked.includes(o.code));
  return (
    <div className="zx-ranking">
      {ranked.length ? (
        <ol className="zx-ranked" aria-label="Your ranking">
          {ranked.map((code, i) => {
            const o = label(code);
            return (
              <li key={code} className="zx-ranked-item">
                <span className="zx-rank" aria-hidden="true">
                  {i + 1}
                </span>
                {o.image ? <img className="zx-rank-img" src={mediaUrl(o.image)} alt="" /> : null}
                <span className="zx-rank-label">{o.label}</span>
                <span className="zx-rank-actions">
                  <button
                    type="button"
                    className="zx-icon-button"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`${messages.rankUp}: ${o.label}`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="zx-icon-button"
                    onClick={() => move(i, 1)}
                    disabled={i === ranked.length - 1}
                    aria-label={`${messages.rankDown}: ${o.label}`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="zx-icon-button"
                    onClick={() => set(ranked.filter((c) => c !== code))}
                    aria-label={`Remove ${o.label}`}
                  >
                    ×
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {ranked.length < need ? (
        <div className="zx-options zx-rank-pool">
          {unranked.map((o) => (
            <button key={o.code} type="button" className="zx-option zx-rank-add" onClick={() => set([...ranked, o.code])}>
              {o.image ? <img className="zx-rank-img" src={mediaUrl(o.image)} alt="" /> : null}
              <span className="zx-rank-next" aria-hidden="true">
                {ranked.length + 1}
              </span>
              <span>
                {o.label}
                <span className="zx-sr-only">, rank {ranked.length + 1}</span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function PhotoInput({
  questionId,
  label,
  value,
  onChange,
  handler,
  messages,
}: {
  questionId: string;
  label: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  handler?: PhotoHandler;
  messages: RendererMessages;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [local, setLocal] = useState<{ ref: string; url: string } | null>(null);
  useEffect(() => () => (local ? URL.revokeObjectURL(local.url) : undefined), [local]);
  if (!handler) return <p className="zx-help">Photos cannot be taken here.</p>;
  const ref = typeof value === 'string' ? value : null;
  const shown = ref ? (local?.ref === ref ? local.url : handler.preview?.(ref)) : undefined;
  return (
    <div className="zx-photo">
      {ref ? shown ? <img className="zx-photo-preview" src={shown} alt="" /> : <p className="zx-help">{messages.photoSaved}</p> : null}
      <label className={`zx-button zx-secondary zx-photo-pick${busy ? ' zx-busy' : ''}`}>
        {busy ? messages.photoUploading : ref ? messages.retakePhoto : messages.takePhoto}
        <input
          className="zx-sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          aria-label={`${label}: ${ref ? messages.retakePhoto : messages.takePhoto}`}
          disabled={busy}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setBusy(true);
            setFailed(false);
            try {
              const photo = await shrinkPhoto(file);
              const newRef = await handler.take(questionId, photo);
              setLocal({ ref: newRef, url: URL.createObjectURL(photo) });
              onChange(newRef);
            } catch {
              setFailed(true);
            } finally {
              setBusy(false);
            }
          }}
        />
      </label>
      {failed ? (
        <p className="zx-error" role="alert">
          {messages.photoFailed}
        </p>
      ) : null}
    </div>
  );
}

const fill = (t: string, vars: Record<string, number>) => t.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
const recordOf = (v: AnswerValue) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, number>) : {});

function MaxDiff({
  question: q,
  design,
  value,
  onChange,
  messages,
}: {
  question: Extract<Question, { type: 'maxdiff' }>;
  design: DisplayQuestion['design'];
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const d = design?.sets ? design : maxDiffSetsFor(q, '');
  const cur = recordOf(value);
  const label = (c: number) => q.options.find((o) => o.code === c)?.label ?? String(c);
  const pick = (key: string, code: number, other: string) => {
    const next: Record<string, number> = { ...cur, v: d.version, [key]: code };
    if (next[other] === code) delete next[other];
    onChange(next);
  };
  return (
    <div className="zx-choice">
      {d.sets!.map((set, i) => (
        <table className="zx-maxdiff" key={i} data-set={i + 1}>
          <caption>{fill(messages.choiceSet, { n: i + 1, total: d.sets!.length })}</caption>
          <thead>
            <tr>
              <th scope="col">{q.bestLabel}</th>
              <th scope="col" className="zx-sr-only">
                Item
              </th>
              <th scope="col">{q.worstLabel}</th>
            </tr>
          </thead>
          <tbody>
            {set.map((c) => (
              <tr key={c}>
                <td>
                  <input
                    type="radio"
                    name={`${q.id}-b${i + 1}`}
                    aria-label={`${q.bestLabel}: ${label(c)}`}
                    checked={cur[`b${i + 1}`] === c}
                    onChange={() => pick(`b${i + 1}`, c, `w${i + 1}`)}
                  />
                </td>
                <th scope="row">{label(c)}</th>
                <td>
                  <input
                    type="radio"
                    name={`${q.id}-w${i + 1}`}
                    aria-label={`${q.worstLabel}: ${label(c)}`}
                    checked={cur[`w${i + 1}`] === c}
                    onChange={() => pick(`w${i + 1}`, c, `b${i + 1}`)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

function Conjoint({
  question: q,
  design,
  value,
  onChange,
  messages,
}: {
  question: Extract<Question, { type: 'conjoint' }>;
  design: DisplayQuestion['design'];
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const d = design?.tasks ? design : conjointTasksFor(q, '');
  const cur = recordOf(value);
  const level = (ai: number, code: number) => q.attributes[ai]!.levels.find((l) => l.code === code)?.label ?? String(code);
  return (
    <div className="zx-choice">
      {d.tasks!.map((task, ti) => {
        const key = `t${ti + 1}`;
        const choose = (n: number) => onChange({ ...cur, v: d.version, [key]: n });
        return (
          <table className="zx-conjoint" key={ti} data-task={ti + 1}>
            <caption>{fill(messages.choiceTask, { n: ti + 1, total: d.tasks!.length })}</caption>
            <thead>
              <tr>
                <td />
                {task.map((_, ci) => (
                  <th scope="col" key={ci}>
                    {fill(messages.choiceOption, { n: ci + 1 })}
                  </th>
                ))}
                {q.noneOption ? <td /> : null}
              </tr>
            </thead>
            <tbody>
              {q.attributes.map((a, ai) => (
                <tr key={a.id}>
                  <th scope="row">{a.label}</th>
                  {task.map((concept, ci) => (
                    <td key={ci}>{level(ai, concept[ai]!)}</td>
                  ))}
                  {q.noneOption ? <td /> : null}
                </tr>
              ))}
              <tr>
                <td />
                {task.map((_, ci) => (
                  <td key={ci}>
                    <label className="zx-conjoint-pick">
                      <input
                        type="radio"
                        name={`${q.id}-${key}`}
                        checked={cur[key] === ci + 1}
                        onChange={() => choose(ci + 1)}
                        aria-label={`${fill(messages.choiceTask, { n: ti + 1, total: d.tasks!.length })}: ${fill(messages.choiceOption, { n: ci + 1 })}`}
                      />
                    </label>
                  </td>
                ))}
                {q.noneOption ? (
                  <td>
                    <label className="zx-conjoint-pick">
                      <input type="radio" name={`${q.id}-${key}`} checked={cur[key] === 0} onChange={() => choose(0)} /> {q.noneLabel}
                    </label>
                  </td>
                ) : null}
              </tr>
            </tbody>
          </table>
        );
      })}
    </div>
  );
}

/** Signature strokes on a 1000 x 400 grid, as stored in the answer ("x,y x,y;x,y ..."). */
const SIG_W = 1000;
const SIG_H = 400;
function parseStrokes(v: AnswerValue): Array<Array<[number, number]>> {
  if (typeof v !== 'string' || !v) return [];
  return v.split(';').map((s) => s.split(' ').map((p) => p.split(',').map(Number) as [number, number]));
}
const strokesText = (strokes: Array<Array<[number, number]>>) =>
  strokes
    .filter((s) => s.length)
    .map((s) => s.map(([x, y]) => `${x},${y}`).join(' '))
    .join(';');

function SignaturePad({
  label,
  value,
  onChange,
  messages,
}: {
  label: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const strokes = useRef<Array<Array<[number, number]>>>(parseStrokes(value));
  const drawing = useRef(false);
  const paint = () => {
    const c = canvas.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    g.clearRect(0, 0, SIG_W, SIG_H);
    g.lineWidth = 4;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.strokeStyle = getComputedStyle(c).color || '#111';
    for (const s of strokes.current) {
      g.beginPath();
      s.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      if (s.length === 1) g.lineTo(s[0]![0] + 0.5, s[0]![1]);
      g.stroke();
    }
  };
  useEffect(() => {
    strokes.current = parseStrokes(value);
    paint();
  }, [value]);
  const at = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * SIG_W);
    const y = Math.round(((e.clientY - r.top) / r.height) * SIG_H);
    return [Math.max(0, Math.min(SIG_W, x)), Math.max(0, Math.min(SIG_H, y))];
  };
  const end = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const text = strokesText(strokes.current);
    // Very long signatures are thinned so the answer stays small.
    onChange(text.length > 24_000 ? strokesText(strokes.current.map((s) => s.filter((_, i) => i % 2 === 0))) : text);
  };
  return (
    <div className="zx-signature">
      <p className="zx-help">{messages.signHere}</p>
      <canvas
        ref={canvas}
        className="zx-signature-pad"
        width={SIG_W}
        height={SIG_H}
        role="img"
        aria-label={`${label}: ${value ? 'signed' : 'not signed yet'}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          strokes.current = [...strokes.current, [at(e)]];
          paint();
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const p = at(e);
          const s = strokes.current[strokes.current.length - 1]!;
          const last = s[s.length - 1]!;
          if (Math.abs(last[0] - p[0]) + Math.abs(last[1] - p[1]) < 3) return;
          s.push(p);
          paint();
        }}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <button
        type="button"
        className="zx-button zx-secondary zx-signature-clear"
        onClick={() => {
          strokes.current = [];
          paint();
          onChange(null);
        }}
      >
        {messages.clearSignature}
      </button>
    </div>
  );
}

interface DetectedCode {
  rawValue: string;
}
interface CodeDetector {
  detect(source: HTMLVideoElement): Promise<DetectedCode[]>;
}
/** The browser's code reader (BarcodeDetector), where it exists: Chrome on Android and some others. */
function codeDetector(): CodeDetector | null {
  const Ctor = (globalThis as { BarcodeDetector?: new () => CodeDetector }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

function BarcodeInput({
  label,
  maxLength,
  value,
  onChange,
  messages,
}: {
  label: string;
  maxLength: number;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const [scanning, setScanning] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const video = useRef<HTMLVideoElement | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    if (!scanning) return;
    const detector = codeDetector();
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let stopped = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !video.current || !detector) throw new Error('stopped');
        video.current.srcObject = stream;
        await video.current.play();
        timer = setInterval(async () => {
          const found = await detector.detect(video.current!).catch(() => []);
          if (found[0]?.rawValue) {
            changed.current(found[0].rawValue.slice(0, maxLength));
            setScanning(false);
          }
        }, 300);
      } catch {
        if (!stopped) {
          setUnavailable(true);
          setScanning(false);
        }
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scanning, maxLength]);
  const canScan = typeof navigator !== 'undefined' && !!navigator.mediaDevices && !!codeDetector();
  return (
    <div className="zx-barcode">
      <input
        className="zx-input"
        type="text"
        aria-label={label}
        maxLength={maxLength}
        autoComplete="off"
        value={typeof value === 'string' ? value : ''}
        onChange={(e) => onChange(e.target.value)}
      />
      {canScan && !unavailable ? (
        <button type="button" className="zx-button zx-secondary" onClick={() => setScanning((s) => !s)}>
          {scanning ? messages.stopScan : messages.scanCode}
        </button>
      ) : (
        <p className="zx-help">{messages.scanUnavailable}</p>
      )}
      {scanning ? <video ref={video} className="zx-barcode-video" muted playsInline aria-label={messages.scanCode} /> : null}
    </div>
  );
}

function ConstantSum({
  question: q,
  value,
  onChange,
  messages,
}: {
  question: Extract<Question, { type: 'sum' }>;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const current = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, number | string>) : {};
  const total = Object.values(current).reduce<number>((a, v) => a + (Number(v) || 0), 0);
  const fmt = useNumber();
  const remaining = Math.round((q.total - total) * 100) / 100;
  return (
    <div className="zx-sum">
      {q.options.map((o) => (
        <label key={o.code} className="zx-sum-row">
          <span>{o.label}</span>
          <span className="zx-numeric">
            <input
              className="zx-input"
              type="number"
              inputMode={q.integer ? 'numeric' : 'decimal'}
              min={0}
              max={q.total}
              step={q.integer ? 1 : 'any'}
              value={current[String(o.code)] ?? ''}
              onChange={(e) => {
                const next = { ...current, [String(o.code)]: e.target.value === '' ? '' : e.target.value };
                if (e.target.value === '') delete next[String(o.code)];
                onChange(Object.keys(next).length ? (next as unknown as Record<string, number>) : null);
              }}
            />
            {q.unit ? <span className="zx-unit">{q.unit}</span> : null}
          </span>
        </label>
      ))}
      <p className={`zx-sum-total${remaining === 0 ? ' zx-done' : remaining < 0 ? ' zx-over' : ''}`} aria-live="polite">
        {messages.sumRemaining.replace('{n}', fmt(remaining))}
        {q.unit ? ` ${q.unit}` : ''}
      </p>
    </div>
  );
}

function Grid({
  question,
  name,
  value,
  onChange,
  hint,
}: {
  question: Extract<Question, { type: 'grid' }>;
  name: string;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  hint?: string;
}) {
  const multiple = !!question.multiple;
  const current = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, number | number[]>) : {};
  const ticked = (rowId: string): number[] => {
    const v = current[rowId];
    return Array.isArray(v) ? v : typeof v === 'number' ? [v] : [];
  };
  const toggle = (rowId: string, col: (typeof question.columns)[number]) => {
    const was = ticked(rowId);
    let next: number[];
    if (was.includes(col.code)) next = was.filter((c) => c !== col.code);
    else if (col.exclusive) next = [col.code];
    else {
      const exclusive = new Set(question.columns.filter((c) => c.exclusive).map((c) => c.code));
      next = [...was.filter((c) => !exclusive.has(c)), col.code].sort((a, b) => a - b);
    }
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(current)) if (Array.isArray(v) && v.length) out[k] = v;
    if (next.length) out[rowId] = next;
    else delete out[rowId];
    onChange(Object.keys(out).length ? out : null);
  };
  return (
    <div className={`zx-grid-wrap${multiple ? ' zx-grid-multi' : ''}`}>
      {multiple && hint ? <p className="zx-help">{hint}</p> : null}
      <table className="zx-grid">
        <thead>
          <tr>
            <th scope="col">
              <span className="zx-sr-only">Item</span>
            </th>
            {question.columns.map((c) => (
              <th key={c.code} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {question.rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.label}</th>
              {question.columns.map((c) => (
                <td key={c.code} data-label={c.label}>
                  {multiple ? (
                    <input
                      type="checkbox"
                      name={`${name}-${r.id}`}
                      aria-label={`${r.label}: ${c.label}`}
                      checked={ticked(r.id).includes(c.code)}
                      onChange={() => toggle(r.id, c)}
                    />
                  ) : (
                    <input
                      type="radio"
                      name={`${name}-${r.id}`}
                      aria-label={`${r.label}: ${c.label}`}
                      checked={current[r.id] === c.code}
                      onChange={() => onChange({ ...(current as Record<string, number>), [r.id]: c.code })}
                    />
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Card sort: drag a card onto a group, or pick its group from the card's own menu (keyboard,
 * screen reader and touch users). Both write the same answer: card code -> group code.
 */
function CardSort({
  question: q,
  value,
  onChange,
  messages,
}: {
  question: Extract<Question, { type: 'cardsort' }>;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  messages: RendererMessages;
}) {
  const current = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, number>) : {};
  const [over, setOver] = useState<string | null>(null);
  const place = (card: number, group: number | null) => {
    const next = { ...current };
    if (group === null) delete next[String(card)];
    else next[String(card)] = group;
    onChange(Object.keys(next).length ? next : null);
  };
  const cardEl = (o: Option) => (
    <li
      key={o.code}
      className="zx-sort-card"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', String(o.code));
        e.dataTransfer.effectAllowed = 'move';
      }}
      data-card={o.code}
    >
      <span className="zx-card-label">{o.label}</span>
      <select
        className="zx-card-select"
        aria-label={o.label}
        value={current[String(o.code)] ?? ''}
        onChange={(e) => place(o.code, e.target.value === '' ? null : Number(e.target.value))}
      >
        <option value="">{messages.unsorted}</option>
        {q.groups.map((g) => (
          <option key={g.code} value={g.code}>
            {g.label}
          </option>
        ))}
      </select>
    </li>
  );
  const zone = (key: string, label: string, group: number | null, cards: Option[]) => (
    <div
      key={key}
      className={`zx-sort-group${over === key ? ' zx-drop' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(key);
      }}
      onDragLeave={() => setOver((k) => (k === key ? null : k))}
      onDrop={(e) => {
        e.preventDefault();
        setOver(null);
        const code = Number(e.dataTransfer.getData('text/plain'));
        if (q.options.some((o) => o.code === code)) place(code, group);
      }}
    >
      <p className="zx-sort-title">
        {label} <span className="zx-sort-count">({cards.length})</span>
      </p>
      <ul className="zx-cards">{cards.map(cardEl)}</ul>
    </div>
  );
  const unsorted = q.options.filter((o) => current[String(o.code)] === undefined);
  return (
    <div className="zx-cardsort">
      {zone('unsorted', messages.unsorted, null, unsorted)}
      <div className="zx-sort-groups">
        {q.groups.map((g) =>
          zone(
            `g${g.code}`,
            g.label,
            g.code,
            q.options.filter((o) => current[String(o.code)] === g.code),
          ),
        )}
      </div>
    </div>
  );
}

/** Image hot-spot: each area of the picture is a toggle button named by its label. */
function Hotspot({
  question: q,
  value,
  onChange,
  mediaUrl = defaultMediaUrl,
}: {
  question: Extract<Question, { type: 'hotspot' }>;
  value: AnswerValue;
  onChange: (v: AnswerValue) => void;
  mediaUrl?: (id: string) => string;
}) {
  const selected = new Set<number>(Array.isArray(value) ? value : []);
  if (!q.image) return null;
  const image = q.image;
  const toggle = (code: number) => {
    const next = new Set(selected);
    if (next.has(code)) next.delete(code);
    else {
      if (q.maxSelected === 1) next.clear();
      else if (q.maxSelected !== undefined && next.size >= q.maxSelected) return;
      next.add(code);
    }
    onChange(next.size ? [...next].sort((a, b) => a - b) : null);
  };
  return (
    <div className="zx-hotspot">
      <img className="zx-hotspot-img" src={mediaUrl(image)} alt={q.imageAlt} />
      {q.regions.map((r) => (
        <button
          key={r.code}
          type="button"
          className={`zx-hotspot-area${selected.has(r.code) ? ' zx-selected' : ''}`}
          style={{ left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` }}
          aria-pressed={selected.has(r.code)}
          aria-label={r.label}
          title={r.label}
          onClick={() => toggle(r.code)}
        />
      ))}
    </div>
  );
}

/** Default respondent theme. Themes in later milestones replace these tokens, never the logic. */
export const defaultThemeCss = `
.zx-root{--zx-bg:#f6f7fb;--zx-card:#ffffff;--zx-text:#1b1f2a;--zx-muted:#5b6475;--zx-accent:#2f5bea;--zx-accent-soft:#e8eefe;--zx-border:#d9deea;--zx-error:#c62828;--zx-radius:12px;
  font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--zx-text);background:var(--zx-bg);min-height:100vh;container:zx/inline-size;}
@media (prefers-color-scheme:dark){.zx-root{--zx-bg:#0f1219;--zx-card:#181c26;--zx-text:#e8ebf2;--zx-muted:#9aa3b5;--zx-accent:#7c9bff;--zx-accent-soft:#1f2a4a;--zx-border:#2c3344;--zx-error:#ff8a80;}}
.zx-shell{max-width:720px;margin:0 auto;padding:24px 16px 64px;}
.zx-card{background:var(--zx-card);border:1px solid var(--zx-border);border-radius:var(--zx-radius);padding:24px;}
.zx-card:focus:not(:focus-visible){outline:none;}
.zx-title{font-size:1.1rem;font-weight:600;margin:0 0 16px;color:var(--zx-muted);}
.zx-welcome{color:var(--zx-muted);margin:0 0 16px;}
.zx-welcome-figure{margin:0 0 12px;}
.zx-welcome-img{display:block;max-width:100%;max-height:220px;height:auto;object-fit:contain;border-radius:calc(var(--zx-radius,8px) / 2);}
.zx-page-intro{margin:0 0 16px;}
.zx-page-intro .zx-title{margin-bottom:6px;}
.zx-page-figure{margin:0 0 12px;}
.zx-page-img{display:block;max-width:100%;max-height:240px;height:auto;object-fit:contain;border-radius:calc(var(--zx-radius,8px) / 2);}
.zx-page-desc{color:var(--zx-muted);margin:0;white-space:pre-line;}
.zx-intro{display:flex;flex-direction:column;gap:12px;}
.zx-page-bg{border-radius:var(--zx-radius);padding:clamp(18px,4vw,32px);margin:-4px;}
.zx-rich{color:inherit;line-height:1.55;overflow-wrap:anywhere;}
.zx-rich>:first-child{margin-top:0;}.zx-rich>:last-child{margin-bottom:0;}
.zx-rich p{margin:0 0 .75em;}.zx-rich h1,.zx-rich h2,.zx-rich h3,.zx-rich h4{margin:.6em 0 .4em;line-height:1.25;}
.zx-rich ul,.zx-rich ol{margin:0 0 .75em;padding-left:1.4em;}.zx-rich li{margin:.2em 0;}
.zx-rich img{max-width:100%;height:auto;border-radius:calc(var(--zx-radius) * .6);}
.zx-rich a{color:var(--zx-accent);text-decoration:underline;text-underline-offset:2px;}
.zx-page-bg .zx-rich a{color:inherit;}
.zx-rich blockquote{margin:0 0 .75em;padding:.4em 1em;border-left:3px solid var(--zx-accent);}
.zx-rich hr{border:0;border-top:1px solid var(--zx-border);margin:1em 0;}
.zx-intro .zx-welcome-figure{margin:0;}
.zx-intro-title{font-size:1.5rem;font-weight:700;line-height:1.25;margin:0;color:var(--zx-text);}
.zx-intro .zx-welcome{margin:0;white-space:pre-line;}
.zx-intro-instructions{margin:0;padding:14px 16px 14px 36px;background:var(--zx-accent-soft);border-radius:calc(var(--zx-radius,8px) / 1.5);display:flex;flex-direction:column;gap:6px;}
.zx-intro-instructions li{padding-left:2px;}
.zx-intro-instructions li::marker{color:var(--zx-accent);font-weight:700;}
p.zx-intro-instructions{padding-left:16px;white-space:pre-line;}
.zx-intro .zx-actions{margin-top:8px;}
.zx-intro-start{min-width:160px;}
.zx-progress{height:6px;border-radius:3px;background:var(--zx-accent-soft);overflow:hidden;margin:0 0 20px;}
.zx-progress>div{height:100%;background:var(--zx-accent);transition:width .3s ease;}
.zx-page{display:flex;flex-direction:column;gap:20px;}
.zx-question{border:0;margin:0;padding:0;min-width:0;width:100%;box-sizing:border-box;}
.zx-text{font-size:1.05rem;font-weight:600;line-height:1.4;padding:0;margin:0 0 10px;}
.zx-help{color:var(--zx-muted);margin:-4px 0 10px;font-size:.92rem;}
.zx-required{color:var(--zx-error);}
.zx-options{display:flex;flex-direction:column;gap:8px;}
.zx-option{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid var(--zx-border);border-radius:10px;cursor:pointer;min-height:44px;transition:border-color .15s,background .15s;}
.zx-option:hover{border-color:var(--zx-accent);}
.zx-option.zx-selected{border-color:var(--zx-accent);background:var(--zx-accent-soft);}
.zx-option input{accent-color:var(--zx-accent);width:18px;height:18px;}
.zx-input{width:100%;box-sizing:border-box;font:inherit;padding:10px 12px;border:1px solid var(--zx-border);border-radius:10px;background:var(--zx-card);color:var(--zx-text);}
.zx-input:focus,.zx-option:focus-within{outline:2px solid var(--zx-accent);outline-offset:2px;}
.zx-numeric{display:flex;align-items:center;gap:8px;max-width:240px;}
.zx-unit{color:var(--zx-muted);}
.zx-grid-wrap{overflow-x:auto;}
.zx-grid{border-collapse:collapse;width:100%;}
.zx-grid th,.zx-grid td{padding:10px 8px;text-align:center;border-bottom:1px solid var(--zx-border);font-weight:400;}
.zx-grid tbody th{text-align:start;}
.zx-grid input{width:20px;height:20px;accent-color:var(--zx-accent);}
.zx-error{color:var(--zx-error);margin:8px 0 0;font-size:.92rem;}
.zx-has-error .zx-option,.zx-has-error .zx-input{border-color:var(--zx-error);}
.zx-actions{display:flex;justify-content:space-between;gap:12px;margin-top:24px;}
.zx-button{font:inherit;font-weight:600;padding:12px 22px;border-radius:10px;border:1px solid var(--zx-accent);background:var(--zx-accent);color:#fff;cursor:pointer;min-height:44px;}
.zx-button.zx-secondary{background:transparent;color:var(--zx-accent);}
.zx-button:disabled{opacity:.6;cursor:default;}
.zx-logo{display:block;max-height:48px;max-width:200px;margin:0 0 16px;}
.zx-progress-text{color:var(--zx-muted);font-size:.85rem;margin:0 0 12px;text-align:end;}
.zx-lang{display:flex;justify-content:flex-end;margin:0 0 8px;}
.zx-lang select{font:inherit;padding:4px 8px;border:1px solid var(--zx-border);border-radius:8px;background:var(--zx-card);color:var(--zx-text);}
.zx-camera-list{margin:8px 0 12px;padding-inline-start:20px;line-height:1.5;}
.zx-camera-list li{margin:0 0 6px;}
.zx-camera-on{display:inline-block;font-size:.8rem;color:var(--zx-muted);border:1px solid var(--zx-border);border-radius:999px;padding:2px 10px;margin:0 0 10px;}
.zx-camera-on span{color:#d93025;}
.zx-test-banner{background:#fff4d6;color:#5c4400;border-radius:8px;padding:6px 10px;font-size:.85rem;margin:0 0 12px;}
.zx-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;}
.zx-option-row{display:flex;align-items:center;gap:10px;}
.zx-image-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;}
.zx-option.zx-has-image{flex-direction:column;align-items:stretch;padding:8px;}
.zx-option-img{width:100%;aspect-ratio:4/3;object-fit:contain;border-radius:calc(var(--zx-option-radius,10px) - 4px);background:var(--zx-bg);}
.zx-media{margin:0 0 14px;}
.zx-media-img,.zx-media-video{display:block;max-width:100%;max-height:420px;border-radius:calc(var(--zx-radius) - 4px);margin:0 auto;}
.zx-media-video{width:100%;height:auto;aspect-ratio:16/9;object-fit:contain;background:#000;}
.zx-media-audio{width:100%;}
.zx-media figcaption{color:var(--zx-muted);font-size:.88rem;margin-top:8px;text-align:center;}
.zx-read-aloud{font:inherit;font-size:.85rem;border:1px solid var(--zx-border);background:transparent;color:var(--zx-muted);border-radius:999px;padding:4px 10px;margin:-4px 0 10px;cursor:pointer;}
.zx-read-aloud[aria-pressed=true]{color:var(--zx-accent);border-color:var(--zx-accent);}
.zx-scale{display:grid;grid-template-columns:repeat(var(--zx-points),minmax(0,1fr));gap:4px;}
.zx-scale-point{position:relative;display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid var(--zx-border);border-radius:8px;cursor:pointer;font-weight:600;font-variant-numeric:tabular-nums;}
.zx-scale-point input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer;}
.zx-scale-point:hover{border-color:var(--zx-accent);}
.zx-scale-point.zx-selected{background:var(--zx-accent);border-color:var(--zx-accent);color:var(--zx-on-accent,#fff);}
.zx-scale-point:focus-within{outline:2px solid var(--zx-accent);outline-offset:2px;}
.zx-scale-ends{display:flex;justify-content:space-between;gap:12px;color:var(--zx-muted);font-size:.85rem;margin-top:6px;}
.zx-scale-dk{margin-top:10px;}
.zx-dontknow{margin-top:10px;}
.zx-html p{margin:0 0 .5em;} .zx-html table{border-collapse:collapse;max-width:100%;} .zx-html td,.zx-html th{border:1px solid currentColor;padding:4px 8px;}
.zx-select{max-width:100%;}
.zx-multi-dropdown summary{cursor:pointer;list-style:none;} .zx-multi-dropdown[open] .zx-options{margin-top:8px;}
.zx-location{display:flex;flex-wrap:wrap;gap:8px;align-items:center;} .zx-location .zx-input{flex:1 1 220px;}
.zx-stars .zx-scale-point span{font-size:1.6em;line-height:1;opacity:.35;} .zx-stars .zx-star-on span{opacity:1;color:#f5b301;}
.zx-slider{display:flex;flex-direction:column;gap:6px;width:100%;}
.zx-slider input{width:100%;accent-color:var(--zx-accent);height:28px;}
.zx-slider.zx-untouched input{opacity:.55;}
.zx-slider-value{font-size:1.3rem;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;}
.zx-ranking{display:flex;flex-direction:column;gap:10px;}
.zx-ranked{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
.zx-ranked-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--zx-accent);background:var(--zx-accent-soft);border-radius:10px;min-height:44px;}
.zx-rank,.zx-rank-next{flex:none;width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-variant-numeric:tabular-nums;}
.zx-rank{background:var(--zx-accent);color:var(--zx-on-accent,#fff);}
.zx-rank-next{border:1px dashed var(--zx-border);color:var(--zx-muted);}
.zx-rank-label{flex:1;}
.zx-rank-img{width:56px;height:56px;object-fit:contain;border-radius:6px;}
.zx-rank-actions{display:flex;gap:4px;}
.zx-icon-button{font:inherit;width:36px;height:36px;border:1px solid var(--zx-border);border-radius:8px;background:var(--zx-card);color:var(--zx-text);cursor:pointer;}
.zx-icon-button:disabled{opacity:.35;cursor:default;}
.zx-rank-add{font:inherit;text-align:start;background:var(--zx-card);color:var(--zx-text);width:100%;}
.zx-sum{display:flex;flex-direction:column;gap:8px;}
.zx-sum-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px solid var(--zx-border);}
.zx-sum-row .zx-numeric{max-width:160px;}
.zx-sum-total{font-weight:600;margin:4px 0 0;text-align:end;color:var(--zx-muted);}
.zx-sum-total.zx-done{color:var(--zx-accent);}
.zx-sum-total.zx-over{color:var(--zx-error);}
.zx-cardsort{display:flex;flex-direction:column;gap:12px;}
.zx-sort-groups{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;}
.zx-sort-group{border:1px dashed var(--zx-border);border-radius:var(--zx-radius);padding:10px;min-height:72px;background:var(--zx-card);transition:border-color .15s,background .15s;}
.zx-sort-group.zx-drop{border-color:var(--zx-accent);background:var(--zx-accent-soft);}
.zx-sort-title{margin:0 0 8px;font-weight:600;}
.zx-sort-count{color:var(--zx-muted);font-weight:400;}
.zx-cards{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;}
.zx-sort-card{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid var(--zx-border);border-radius:calc(var(--zx-radius) - 4px);background:var(--zx-bg);cursor:grab;}
.zx-card-select{max-width:50%;font:inherit;padding:4px;border-radius:6px;border:1px solid var(--zx-border);background:var(--zx-card);color:var(--zx-text);}
.zx-signature-pad{display:block;width:100%;max-width:560px;aspect-ratio:5/2;border:2px dashed var(--zx-border,#c8ccd4);border-radius:var(--zx-radius);background:var(--zx-card,#fff);touch-action:none;cursor:crosshair;color:var(--zx-text,#111);}
.zx-signature-clear{margin-top:8px;}
.zx-choice{display:grid;gap:18px;}
.zx-maxdiff,.zx-conjoint{border-collapse:collapse;width:100%;max-width:640px;}
.zx-maxdiff caption,.zx-conjoint caption{text-align:start;font-weight:600;padding:4px 0;color:var(--zx-muted);}
.zx-maxdiff td,.zx-maxdiff th,.zx-conjoint td,.zx-conjoint th{border-bottom:1px solid var(--zx-border);padding:8px;text-align:center;}
.zx-maxdiff tbody th,.zx-conjoint tbody th{text-align:start;font-weight:500;}
.zx-maxdiff input,.zx-conjoint input{width:20px;height:20px;accent-color:var(--zx-accent);}
.zx-conjoint thead th{background:var(--zx-accent-soft);border-radius:var(--zx-radius) var(--zx-radius) 0 0;}
.zx-barcode{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.zx-barcode .zx-input{flex:1 1 220px;}
.zx-barcode-video{width:100%;max-width:420px;border-radius:var(--zx-radius);background:#000;}
.zx-hotspot{position:relative;display:inline-block;max-width:100%;line-height:0;}
.zx-hotspot-img{max-width:100%;height:auto;border-radius:var(--zx-radius);}
.zx-hotspot-area{position:absolute;border:2px dashed transparent;border-radius:6px;background:transparent;cursor:pointer;padding:0;}
.zx-hotspot-area:hover,.zx-hotspot-area:focus-visible{border-color:var(--zx-accent);outline:none;}
.zx-hotspot-area.zx-selected{border:3px solid var(--zx-accent);background:color-mix(in srgb,var(--zx-accent) 22%,transparent);}
.zx-media-wait{color:var(--zx-muted);font-size:.9rem;margin:12px 0 0;}
.zx-photo{display:flex;flex-direction:column;align-items:flex-start;gap:10px;}
.zx-photo-preview{max-width:100%;max-height:320px;border-radius:var(--zx-radius,12px);border:1px solid var(--zx-border);object-fit:contain;background:var(--zx-card);}
.zx-photo-pick{position:relative;cursor:pointer;display:inline-flex;align-items:center;box-sizing:border-box;}
.zx-photo-pick:focus-within{outline:3px solid var(--zx-accent);outline-offset:2px;}
.zx-photo-pick.zx-busy{opacity:.7;cursor:progress;}
.zx-hp{position:absolute!important;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;}
@container zx (max-width:560px){
  .zx-card{padding:18px;}
  .zx-grid thead{display:none;}
  .zx-grid tr{display:block;border-bottom:1px solid var(--zx-border);padding:8px 0;}
  .zx-grid tbody th{display:block;border:0;padding:4px 0;font-weight:600;}
  .zx-grid td{display:flex;align-items:center;gap:10px;border:0;text-align:start;padding:6px 0;}
  .zx-grid td::after{content:attr(data-label);}
  .zx-scale{grid-template-columns:repeat(min(var(--zx-points),6),minmax(0,1fr));}
}
@media (prefers-reduced-motion:reduce){.zx-root *{transition:none!important;animation:none!important;}}
${EYETRACK_CSS}
${ENDPAGE_CSS}
.zx-card-options{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;}
.zx-card-options .zx-option{flex-direction:column;align-items:flex-start;justify-content:center;min-height:84px;padding:16px;font-weight:600;transition:transform .15s ease,border-color .15s ease,box-shadow .15s ease;}
.zx-card-options .zx-option:hover{transform:translateY(-2px);box-shadow:0 10px 24px -14px rgba(0,0,0,.35);}
.zx-emoji .zx-scale-point span{font-size:1.9em;line-height:1;filter:grayscale(.7);opacity:.7;transition:transform .15s ease,filter .15s ease,opacity .15s ease;}
.zx-emoji .zx-scale-point.zx-selected span{filter:none;opacity:1;transform:scale(1.18);}
.zx-search-select{position:relative;}
.zx-search-select .zx-input{width:100%;}
.zx-search-list{position:absolute;z-index:20;left:0;right:0;top:calc(100% + 4px);max-height:260px;overflow:auto;margin:0;padding:4px;list-style:none;background:var(--zx-card);border:1px solid var(--zx-border);border-radius:var(--zx-option-radius,8px);box-shadow:0 12px 32px -12px rgba(0,0,0,.35);}
.zx-search-item{padding:8px 10px;border-radius:6px;cursor:pointer;}
.zx-search-item.zx-active,.zx-search-item:hover{background:var(--zx-accent-soft);}
.zx-search-item.zx-selected{font-weight:600;color:var(--zx-accent);}
.zx-search-empty{padding:8px 10px;color:var(--zx-muted);}
.zx-step-count{font-size:.8rem;color:var(--zx-muted);margin:0 0 8px;}
`;

// ---- Themes (Milestone 3) -------------------------------------------------------------------

/** Ready-made looks offered in the Experience Studio. Each is a partial theme. */
// The design library lives in @zapx/survey-schema (designs.ts) so the API can apply a template's design.
export { THEME_CATEGORIES, THEME_PRESETS, type ThemeCategory, type ThemePreset } from '@zapx/survey-schema';

/** rgba() of a hex colour. */
function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * The page background for a picture (ADR 0068): a wash of the page colour over the picture (backgroundOverlay %,
 * slightly stronger towards the bottom where answers sit), the picture placed by backgroundFit, then the page
 * colour around it. The picture is a schema-checked base64 data URL, so nothing here can inject CSS.
 */
export function backgroundImageCss(theme: Theme): string {
  const o = Math.max(0, Math.min(90, theme.backgroundOverlay ?? 65)) / 100;
  const top = Math.max(0, o - 0.1);
  const bottom = Math.min(0.95, o + 0.1);
  const wash = o > 0 ? `linear-gradient(${alpha(theme.background, top)},${alpha(theme.background, bottom)}) fixed,` : '';
  const place = {
    cover: 'center/cover fixed no-repeat',
    contain: 'center/contain fixed no-repeat',
    repeat: 'top left/auto repeat',
    center: 'center/auto fixed no-repeat',
  }[theme.backgroundFit ?? 'cover'];
  return `${wash}url("${theme.backgroundImage}") ${place},${theme.background}`;
}

/**
 * CSS for the 2026-12 design options: layout, background, card, button, option and decoration styles.
 * Built only from schema-validated values (hex colours, enums, base64 data URLs), so it cannot inject CSS.
 */
function designCss(theme: Theme): string {
  const out: string[] = [];
  /** Rules that use the theme's own colours: with colorScheme respondent, dark-mode respondents get the built-in dark palette instead. */
  const color: string[] = [];
  const bg2 = theme.background2 ?? mix(theme.accent, theme.background, 0.14);
  const accent2 = theme.accent2 ?? mix(theme.accent, '#ffffff', 0.6);
  const width = { narrow: 600, standard: 720, wide: 960 }[theme.width ?? 'standard'];
  out.push(`.zx-root .zx-shell{max-width:${width}px}`);
  // Backgrounds.
  switch (theme.backgroundStyle) {
    case 'gradient':
      color.push(`.zx-root{background:linear-gradient(135deg,${theme.background} 0%,${bg2} 100%) fixed}`);
      break;
    case 'mesh':
      color.push(
        `.zx-root{background:radial-gradient(60% 50% at 0% 0%,${alpha(theme.accent, 0.22)},transparent 70%),radial-gradient(50% 50% at 100% 10%,${alpha(accent2, 0.22)},transparent 70%),radial-gradient(70% 60% at 50% 110%,${alpha(bg2, 0.9)},transparent 70%),${theme.background};background-attachment:fixed}`,
      );
      break;
    case 'pattern':
      color.push(
        `.zx-root{background-color:${theme.background};background-image:radial-gradient(${alpha(theme.text, 0.09)} 1.2px,transparent 1.2px);background-size:18px 18px}`,
      );
      break;
    case 'image':
      // Inside the studio preview (a box, not the whole window) the picture scrolls with the box, so it is seen.
      if (theme.backgroundImage)
        color.push(`.zx-root{background:${backgroundImageCss(theme)}}.zx-root.zx-preview{background-attachment:scroll}`);
      break;
    default:
      break;
  }
  // Decorations: soft shapes behind the content, never covering it, hidden for print.
  const deco: Record<string, string> = {
    orbs: `radial-gradient(circle at 12% 18%,${alpha(theme.accent, 0.28)} 0,transparent 22%),radial-gradient(circle at 88% 30%,${alpha(accent2, 0.26)} 0,transparent 20%),radial-gradient(circle at 70% 92%,${alpha(theme.accent, 0.18)} 0,transparent 24%)`,
    waves: `radial-gradient(120% 60% at 50% 120%,${alpha(theme.accent, 0.16)} 0 40%,transparent 41%),radial-gradient(120% 60% at 30% 130%,${alpha(accent2, 0.14)} 0 45%,transparent 46%)`,
    grid: `linear-gradient(${alpha(theme.accent, 0.08)} 1px,transparent 1px),linear-gradient(90deg,${alpha(theme.accent, 0.08)} 1px,transparent 1px)`,
    dots: `radial-gradient(${alpha(theme.accent, 0.22)} 2px,transparent 2.5px),radial-gradient(${alpha(accent2, 0.2)} 2px,transparent 2.5px)`,
    rings: `radial-gradient(circle at 85% 15%,transparent 0 90px,${alpha(theme.accent, 0.25)} 91px 92px,transparent 93px 140px,${alpha(theme.accent, 0.15)} 141px 142px,transparent 143px)`,
    aurora: `radial-gradient(40% 35% at 20% 10%,${alpha(theme.accent, 0.35)},transparent 70%),radial-gradient(35% 40% at 80% 20%,${alpha(accent2, 0.32)},transparent 70%),radial-gradient(45% 35% at 50% 100%,${alpha(theme.accent, 0.22)},transparent 70%)`,
  };
  if (theme.decoration && theme.decoration !== 'none' && deco[theme.decoration]) {
    const size =
      theme.decoration === 'grid'
        ? ';background-size:32px 32px'
        : theme.decoration === 'dots'
          ? ';background-size:46px 46px;background-position:0 0,23px 23px'
          : '';
    const anim =
      theme.decoration === 'aurora' || theme.decoration === 'orbs' ? ';animation:zx-drift 18s ease-in-out infinite alternate' : '';
    color.push(
      `.zx-root{position:relative;isolation:isolate}.zx-root::before{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;background:${deco[theme.decoration]}${size}${anim}}@keyframes zx-drift{from{transform:translate3d(0,0,0) scale(1)}to{transform:translate3d(0,-2%,0) scale(1.06)}}@media print{.zx-root::before{display:none}}`,
    );
  }
  // Cards.
  const card = '.zx-root .zx-card';
  switch (theme.cardStyle) {
    case 'elevated':
      color.push(
        `${card}{border-color:transparent;box-shadow:0 1px 2px ${alpha('#000000', 0.06)},0 12px 32px -12px ${alpha(theme.text, 0.22)}}`,
      );
      break;
    case 'flat':
      color.push(`${card}{border-color:transparent;box-shadow:none;background:transparent}`);
      break;
    case 'glass':
      color.push(
        `${card}{background:${alpha(theme.surface, 0.62)};border:1px solid ${alpha('#ffffff', 0.45)};box-shadow:0 20px 50px -20px ${alpha(theme.text, 0.35)};-webkit-backdrop-filter:blur(18px) saturate(1.4);backdrop-filter:blur(18px) saturate(1.4)}`,
      );
      break;
    case 'soft':
      color.push(
        `${card}{border-color:transparent;box-shadow:12px 12px 28px ${alpha(mix(theme.background, '#000000', 0.82), 0.5)},-10px -10px 24px ${alpha('#ffffff', 0.7)}}.zx-root .zx-option{border-color:transparent;box-shadow:4px 4px 10px ${alpha(mix(theme.background, '#000000', 0.85), 0.45)},-4px -4px 10px ${alpha('#ffffff', 0.7)}}`,
      );
      break;
    case 'depth':
      color.push(
        `${card}{border-color:transparent;box-shadow:0 2px 0 ${alpha(theme.accent, 0.25)},0 24px 48px -16px ${alpha(theme.accent, 0.45)};transform:perspective(1200px) rotateX(1deg)}.zx-root .zx-option{box-shadow:0 3px 0 ${alpha(theme.accent, 0.35)};transition:transform .15s ease,box-shadow .15s ease}.zx-root .zx-option:hover{transform:translateY(-2px);box-shadow:0 6px 0 ${alpha(theme.accent, 0.35)},0 12px 24px -12px ${alpha(theme.accent, 0.5)}}.zx-root .zx-option.zx-selected{transform:translateY(2px);box-shadow:0 1px 0 ${alpha(theme.accent, 0.5)}}.zx-root .zx-button{box-shadow:0 4px 0 ${mix(theme.accent, '#000000', 0.7)};transition:transform .1s ease,box-shadow .1s ease}.zx-root .zx-button:active{transform:translateY(3px);box-shadow:0 1px 0 ${mix(theme.accent, '#000000', 0.7)}}`,
      );
      break;
    default:
      break;
  }
  // Buttons.
  if (theme.buttonShape === 'pill') out.push('.zx-root .zx-button{border-radius:999px;padding-left:28px;padding-right:28px}');
  if (theme.buttonShape === 'square') out.push('.zx-root .zx-button{border-radius:0}');
  if (theme.accent2)
    color.push(
      `.zx-root .zx-button:not(.zx-secondary){background:linear-gradient(135deg,${theme.accent},${mix(theme.accent, theme.accent2, 0.55)})}`,
    );
  // Options.
  if (theme.optionStyle === 'filled')
    color.push(
      `.zx-root .zx-option.zx-selected{background:var(--zx-accent);color:var(--zx-on-accent);border-color:var(--zx-accent)}.zx-root .zx-option.zx-selected input{accent-color:var(--zx-on-accent)}`,
    );
  if (theme.optionStyle === 'tiles')
    out.push(
      '.zx-root .zx-options:not(.zx-image-options){display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}.zx-root .zx-options:not(.zx-image-options) .zx-option{min-height:64px;align-items:center;font-weight:500}',
    );
  // Text size.
  if (theme.textSize === 'large') out.push('.zx-root .zx-text{font-size:1.35rem;line-height:1.35}.zx-root .zx-option{font-size:1.05rem}');
  if (theme.textSize === 'small') out.push('.zx-root .zx-text{font-size:.98rem}.zx-root .zx-option{font-size:.92rem}');
  // Layouts.
  switch (theme.layout) {
    case 'cards':
      out.push(
        `.zx-root .zx-card{background:transparent;border:0;box-shadow:none;padding:0;-webkit-backdrop-filter:none;backdrop-filter:none;transform:none}.zx-root .zx-question{background:var(--zx-card);border:1px solid var(--zx-border);border-radius:var(--zx-radius);padding:22px;box-shadow:0 8px 24px -16px ${alpha(theme.text, 0.35)}}.zx-root .zx-actions,.zx-root .zx-progress,.zx-root .zx-logo,.zx-root .zx-header-text{margin-left:0;margin-right:0}`,
      );
      break;
    case 'focus':
      out.push(
        '.zx-root .zx-shell{min-height:100vh;display:flex;flex-direction:column;justify-content:center;padding-top:32px;padding-bottom:32px}.zx-root .zx-page-focus .zx-text{font-size:1.45rem;line-height:1.3}.zx-root .zx-card{padding:32px}',
      );
      break;
    case 'conversational':
      color.push(
        `.zx-root .zx-page-focus .zx-question>legend.zx-text,.zx-root .zx-page-focus .zx-question>.zx-text{display:inline-block;background:${alpha(theme.accent, 0.1)};border-radius:18px 18px 18px 4px;padding:12px 16px;margin-bottom:14px;max-width:90%}.zx-root .zx-page-focus .zx-options{margin-left:auto;max-width:92%}.zx-root .zx-page-focus .zx-option.zx-selected{border-radius:18px 18px 4px 18px}.zx-root .zx-chat-avatar{width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,${theme.accent},${accent2});display:inline-grid;place-items:center;color:var(--zx-on-accent);font-weight:700;margin-right:8px;vertical-align:middle}`,
      );
      break;
    case 'fullscreen':
      out.push(
        '.zx-root .zx-shell{max-width:min(1100px,100%);min-height:100vh;padding:clamp(24px,5vw,64px)}.zx-root .zx-card{padding:clamp(24px,4vw,56px);min-height:calc(100vh - 2*clamp(24px,5vw,64px))}.zx-root .zx-text{font-size:clamp(1.2rem,2.2vw,1.7rem)}',
      );
      break;
    case 'split':
      color.push(
        `@container zx (min-width:900px){.zx-root .zx-shell{max-width:1120px;display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:32px;align-items:start}.zx-root .zx-side{position:sticky;top:24px;display:block;min-height:calc(100vh - 48px);border-radius:var(--zx-radius);padding:40px 32px;background:linear-gradient(160deg,${theme.accent},${mix(theme.accent, accent2, 0.5)});color:var(--zx-on-accent)}.zx-root .zx-side h2{font-size:1.9rem;line-height:1.15;margin:0 0 12px}.zx-root .zx-side p{opacity:.9;margin:0}}`,
      );
      break;
    default:
      break;
  }
  // Page transitions (only when motion is on; reduced motion turns them off below).
  if (theme.motion !== 'none') {
    const kf: Record<string, string> = {
      rise: 'from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}',
      fade: 'from{opacity:0}to{opacity:1}',
      slide: 'from{opacity:0;transform:translateX(32px)}to{opacity:1;transform:none}',
      zoom: 'from{opacity:0;transform:scale(.96)}to{opacity:1;transform:none}',
    };
    const k = kf[theme.transition ?? 'rise'] ?? kf.rise;
    out.push(`@keyframes zx-step{${k}}.zx-root .zx-page-focus .zx-question{animation:zx-step .35s cubic-bezier(.2,.8,.2,1) both}`);
  }
  // Header and footer text, logo position.
  out.push(
    `.zx-root .zx-header-text{font-size:.8rem;letter-spacing:.08em;text-transform:uppercase;color:var(--zx-muted);margin:0 0 10px;font-weight:600}.zx-root .zx-footer-text{font-size:.78rem;color:var(--zx-muted);text-align:center;margin:18px 0 0}.zx-root .zx-footer-text p{margin:0 0 6px}.zx-root .zx-footer-text p:last-child{margin-bottom:0}.zx-root .zx-footer-text a{color:inherit;text-decoration:underline;text-underline-offset:2px}.zx-root .zx-footer-text a:hover{color:var(--zx-text)}.zx-root .zx-side{display:none}`,
  );
  if (theme.logoPosition === 'center') out.push('.zx-root .zx-logo{display:block;margin-left:auto;margin-right:auto}');
  if (theme.logoPosition === 'right') out.push('.zx-root .zx-logo{display:block;margin-left:auto}');
  const colors = color.join('\n');
  return [
    ...out,
    theme.colorScheme !== 'respondent' || !colors ? colors : `@media not all and (prefers-color-scheme:dark){${colors}}`,
  ].join('\n');
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: string, b: string, weightOfA: number): string {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  const c = x.map((v, i) => Math.round(v * weightOfA + y[i]! * (1 - weightOfA)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}
/** WCAG contrast ratio between two colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Accessibility warnings for a theme (text and button contrast below WCAG AA). */
export function themeWarnings(theme: Theme): string[] {
  const w: string[] = [];
  if (contrastRatio(theme.text, theme.surface) < 4.5)
    w.push('Question text does not stand out enough from the card colour (contrast below 4.5:1).');
  if (contrastRatio(theme.text, theme.background) < 4.5) w.push('Text on the page background is hard to read (contrast below 4.5:1).');
  const onAccent = contrastRatio('#ffffff', theme.accent) >= contrastRatio('#111111', theme.accent) ? '#ffffff' : '#111111';
  if (contrastRatio(onAccent, theme.accent) < 4.5) w.push('Button text is hard to read on the accent colour (contrast below 4.5:1).');
  if (theme.backgroundStyle === 'image' && theme.backgroundImage && (theme.backgroundOverlay ?? 65) < 30)
    w.push('The background picture is barely washed out (under 30 %): the title and progress may be hard to read on it.');
  return w;
}

/**
 * CSS for a theme, scoped to `.zx-root`. Only design tokens, fonts and motion change; markup and
 * behaviour are the same for every theme. Values come from the validated theme schema, so they
 * cannot inject CSS.
 */
export function themeCss(theme: Theme, devices?: DeviceSettings): string {
  const onAccent = contrastRatio('#ffffff', theme.accent) >= contrastRatio('#111111', theme.accent) ? '#ffffff' : '#111111';
  const vars = [
    `--zx-bg:${theme.background}`,
    `--zx-card:${theme.surface}`,
    `--zx-text:${theme.text}`,
    `--zx-muted:${mix(theme.text, theme.surface, 0.68)}`,
    `--zx-accent:${theme.accent}`,
    `--zx-on-accent:${onAccent}`,
    `--zx-accent-soft:${mix(theme.accent, theme.surface, 0.12)}`,
    `--zx-border:${mix(theme.text, theme.surface, 0.16)}`,
    `--zx-radius:${theme.radius}px`,
    `--zx-option-radius:${Math.max(0, Math.round(theme.radius * 0.8))}px`,
  ].join(';');
  const parts = [
    `${fontFaceCss(theme.font)}.zx-root{font-family:${fontStack(theme.font)};--zx-radius:${theme.radius}px;--zx-option-radius:${Math.max(0, Math.round(theme.radius * 0.8))}px}`,
  ];
  // light (default): always the theme palette. respondent: the built-in dark palette for respondents in dark mode.
  // Native controls (radio buttons, date pickers) follow the palette, not the host page.
  const scheme = luminance(theme.surface) < 0.2 ? 'dark' : 'light';
  parts.push(
    theme.colorScheme !== 'respondent'
      ? `.zx-root{${vars};color-scheme:${scheme}}`
      : `.zx-root{color-scheme:dark}@media not all and (prefers-color-scheme:dark){.zx-root{${vars};color-scheme:${scheme}}}`,
  );
  if (theme.density === 'compact') {
    parts.push('.zx-root .zx-page{gap:12px}.zx-root .zx-option{padding:8px 12px;min-height:40px}.zx-root .zx-card{padding:18px}');
  }
  if (theme.motion === 'subtle') {
    parts.push(
      '@keyframes zx-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}.zx-root .zx-card{animation:zx-in .28s ease-out}',
    );
  } else if (theme.motion === 'lively') {
    parts.push(
      '@keyframes zx-in{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}@keyframes zx-pop{0%{transform:scale(1)}40%{transform:scale(1.025)}100%{transform:scale(1)}}' +
        '.zx-root .zx-card{animation:zx-in .35s cubic-bezier(.2,.8,.2,1)}.zx-root .zx-option.zx-selected{animation:zx-pop .25s ease-out}.zx-root .zx-question{animation:zx-in .35s cubic-bezier(.2,.8,.2,1) both}',
    );
  }
  if (devices?.gridOnMobile === 'scroll') {
    parts.push(
      '@container zx (max-width:560px){.zx-root .zx-grid thead{display:table-header-group}.zx-root .zx-grid tr{display:table-row;padding:0}.zx-root .zx-grid tbody th{display:table-cell;padding:10px 8px}.zx-root .zx-grid td{display:table-cell;text-align:center;padding:10px 8px;border-bottom:1px solid var(--zx-border)}.zx-root .zx-grid td::after{content:none}}',
    );
  }
  parts.push(
    '.zx-root .zx-option{border-radius:var(--zx-option-radius)}.zx-root .zx-input{border-radius:var(--zx-option-radius)}.zx-root .zx-button{border-radius:var(--zx-option-radius);color:var(--zx-on-accent,#fff)}.zx-root .zx-button.zx-secondary{color:var(--zx-accent)}',
  );
  parts.push(designCss(theme));
  // Respondents who ask for less motion always get none, whatever the theme says.
  parts.push('@media (prefers-reduced-motion:reduce){.zx-root *{transition:none!important;animation:none!important}}');
  return parts.join('\n');
}

/** Logo and progress header shared by the runtime and the studio preview. */
export function SurveyHeader({ theme, progress, progressLabel }: { theme?: Theme; progress?: number; progressLabel?: string }) {
  const style = theme?.progress ?? 'bar';
  const experience = useExperience();
  // A panel survey shows the panel's logo only (brands are never mixed, ADR 0102); otherwise the survey's own logo.
  const brandHeader = experience ? (
    <div className="zx-brand-header" data-testid="brand-header">
      {experience.panel !== 'none' ? (
        <PanelLogo panel={experience.panel} />
      ) : theme?.logo ? (
        <img className="zx-logo" src={theme.logo} alt={theme.logoAlt ?? ''} />
      ) : (
        <span />
      )}
      <span className="zx-topic-tag">
        <SurveyIcon id={SURVEY_TOPICS[experience.topic].icon} size={14} />
        {SURVEY_TOPICS[experience.topic].label}
      </span>
    </div>
  ) : null;
  return (
    <>
      {brandHeader ?? (theme?.logo ? <img className="zx-logo" src={theme.logo} alt={theme.logoAlt ?? ''} /> : null)}
      {theme?.headerText ? <p className="zx-header-text">{theme.headerText}</p> : null}
      {progress !== undefined && style === 'bar' ? (
        <div
          className="zx-progress"
          role="progressbar"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={progressLabel}
        >
          <div style={{ width: `${progress}%` }} />
        </div>
      ) : null}
      {progress !== undefined && style === 'percent' ? <p className="zx-progress-text">{progress}%</p> : null}
    </>
  );
}

function renderFooterNodes(nodes: FooterNode[], prefix = ''): React.ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${prefix}${i}`;
    if (n.type === 'text') return n.text;
    if (n.tag === 'br') return <br key={key} />;
    const children = renderFooterNodes(n.children, `${key}.`);
    if (n.tag === 'a') {
      return n.href ? (
        <a key={key} href={n.href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ) : (
        <span key={key}>{children}</span>
      );
    }
    const Tag = n.tag;
    return <Tag key={key}>{children}</Tag>;
  });
}

/**
 * Small print under the survey (theme footer text). Plain text as typed, or safe HTML with links when the
 * footer holds tags (see footer.ts: allow-listed tags only, rendered as React elements, never raw HTML).
 */
export function SurveyFooter({ theme }: { theme?: Theme }) {
  const text = theme?.footerText;
  if (!text?.trim()) return null;
  if (!footerHasHtml(text)) return <p className="zx-footer-text">{text}</p>;
  return (
    <div className="zx-footer-text" data-testid="survey-footer-html">
      {renderFooterNodes(parseFooter(text))}
    </div>
  );
}

/** The welcome statement on the first page: an optional picture (logo, banner) above the text. */
export function SurveyWelcome({
  text,
  image,
  mediaUrl = defaultMediaUrl,
}: {
  text?: string;
  image?: { id: string; alt?: string; caption?: string };
  mediaUrl?: (id: string) => string;
}) {
  if (!text && !image) return null;
  return (
    <div className="zx-welcome-block" data-testid="survey-welcome">
      {image ? (
        <figure className="zx-welcome-figure zx-media">
          <img className="zx-welcome-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} />
          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
        </figure>
      ) : null}
      {text ? <p className="zx-welcome">{text}</p> : null}
    </div>
  );
}

const camel = (p: string) => p.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
function renderRichNodes(nodes: RichNode[], prefix = ''): React.ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${prefix}${i}`;
    if (n.type === 'text') return n.text;
    const style = n.style ? Object.fromEntries(Object.entries(n.style).map(([k, v]) => [camel(k), v])) : undefined;
    if (n.tag === 'br') return <br key={key} />;
    if (n.tag === 'hr') return <hr key={key} style={style} />;
    if (n.tag === 'img') return <img key={key} src={n.src} alt={n.alt ?? ''} width={n.width} style={style} />;
    const children = renderRichNodes(n.children, `${key}.`);
    if (n.tag === 'a')
      return n.href ? (
        <a key={key} href={n.href} target="_blank" rel="noopener noreferrer" style={style}>
          {children}
        </a>
      ) : (
        <span key={key} style={style}>
          {children}
        </span>
      );
    const Tag = n.tag;
    return (
      <Tag key={key} style={style}>
        {children}
      </Tag>
    );
  });
}

/**
 * Designed content of a Welcome or Thank you page (issue #264): the author's formatted text, links and pictures,
 * through the rich.ts allow-list, rendered as React elements (never raw HTML).
 */
export function RichContent({ html, testId }: { html?: string; testId?: string }) {
  if (richIsEmpty(html)) return null;
  return (
    <div className="zx-rich" data-testid={testId}>
      {renderRichNodes(parseRich(html ?? '').nodes)}
    </div>
  );
}

/** Inline style for a page background (colour and/or picture, text colour). Values are schema-validated. */
export function pageBackgroundStyle(bg?: { color?: string; textColor?: string; image?: string }): React.CSSProperties | undefined {
  if (!bg || (!bg.color && !bg.image && !bg.textColor)) return undefined;
  return {
    ...(bg.image ? { backgroundImage: `url("${bg.image}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}),
    ...(bg.color ? { backgroundColor: bg.color } : {}),
    ...(bg.textColor ? { color: bg.textColor, ['--zx-text' as string]: bg.textColor, ['--zx-muted' as string]: bg.textColor } : {}),
  };
}

/**
 * Welcome page (Kunal, 2026-12-25): shown before the first question when the survey turns it on.
 * The welcome picture, a heading (the survey title by default), the welcome text and the instructions
 * (two or more lines become a numbered list), then the Start button. Theme colours come from the
 * same CSS variables as the question pages.
 */
export function SurveyIntroPage({
  title,
  text,
  image,
  instructions,
  content,
  background,
  startLabel,
  onStart,
  disabled,
  mediaUrl = defaultMediaUrl,
}: {
  title: string;
  text?: string;
  image?: { id: string; alt?: string; caption?: string };
  instructions?: string;
  /** Designed content (issue #264), shown under the welcome text. */
  content?: string;
  background?: { color?: string; textColor?: string; image?: string };
  startLabel: string;
  onStart: () => void;
  disabled?: boolean;
  mediaUrl?: (id: string) => string;
}) {
  const lines = instructionLines(instructions);
  const bg = pageBackgroundStyle(background);
  const experience = useExperience();
  if (experience) {
    return (
      <BrandedWelcome
        e={experience}
        title={title}
        text={text}
        image={
          image ? (
            <figure className="zx-welcome-figure zx-media">
              <img className="zx-welcome-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} />
              {image.caption ? <figcaption>{image.caption}</figcaption> : null}
            </figure>
          ) : undefined
        }
        lines={lines}
        content={content && !richIsEmpty(content) ? <RichContent html={content} testId="survey-intro-content" /> : undefined}
        startLabel={startLabel}
        onStart={onStart}
        disabled={disabled}
        style={bg}
      />
    );
  }
  return (
    <section className={`zx-intro${bg ? ' zx-page-bg' : ''}`} style={bg} data-testid="survey-intro" aria-labelledby="zx-intro-title">
      {image ? (
        <figure className="zx-welcome-figure zx-media">
          <img className="zx-welcome-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} />
          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
        </figure>
      ) : null}
      <h1 className="zx-intro-title" id="zx-intro-title">
        {title}
      </h1>
      {text ? <p className="zx-welcome">{text}</p> : null}
      <RichContent html={content} testId="survey-intro-content" />
      {lines.length > 1 ? (
        <ol className="zx-intro-instructions" data-testid="survey-instructions">
          {lines.map((l, i) => (
            <li key={i}>{l}</li>
          ))}
        </ol>
      ) : lines.length === 1 ? (
        <p className="zx-intro-instructions" data-testid="survey-instructions">
          {lines[0]}
        </p>
      ) : null}
      <div className="zx-actions">
        <span />
        <button type="button" className="zx-button zx-intro-start" onClick={onStart} disabled={disabled}>
          {startLabel}
        </button>
      </div>
    </section>
  );
}

/**
 * Page title section (Kunal, 2026-12-17): the page's optional picture (a company logo, a product shot…),
 * its title and its description, shown above the page's questions.
 */
export function PageIntro({
  title,
  description,
  image,
  icon,
  mediaUrl = defaultMediaUrl,
}: {
  title?: string;
  description?: string;
  image?: { id: string; alt?: string; caption?: string };
  /** The page's own section icon (ADR 0105); else one from the topic. */
  icon?: string;
  mediaUrl?: (id: string) => string;
}) {
  const experience = useExperience();
  if (!title && !description && !image) return null;
  if (experience?.sectionVisuals && title) {
    return (
      <div className="zx-page-intro" data-testid="page-intro">
        {image ? (
          <figure className="zx-page-figure zx-media">
            <img className="zx-page-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} />
            {image.caption ? <figcaption>{image.caption}</figcaption> : null}
          </figure>
        ) : null}
        <div className="zx-section-band" data-testid="section-band">
          <span className="zx-section-chip" aria-hidden="true">
            <SurveyIcon id={sectionIconFor(experience, title, icon)} size={24} />
          </span>
          <div>
            <h1 className="zx-title">{title}</h1>
            {description ? <p className="zx-page-desc">{description}</p> : null}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="zx-page-intro" data-testid="page-intro">
      {image ? (
        <figure className="zx-page-figure zx-media">
          <img className="zx-page-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} />
          {image.caption ? <figcaption>{image.caption}</figcaption> : null}
        </figure>
      ) : null}
      {title ? <h1 className="zx-title">{title}</h1> : null}
      {description ? <p className="zx-page-desc">{description}</p> : null}
    </div>
  );
}

/** Branded side panel of the split layout (shown next to the questions on wide screens only). */
export function SurveySide({ theme, title, welcome }: { theme?: Theme; title: string; welcome?: string }) {
  if (theme?.layout !== 'split') return null;
  return (
    <aside className="zx-side" aria-hidden="true">
      {theme.logo ? <img className="zx-logo" src={theme.logo} alt="" /> : null}
      <h2>{title}</h2>
      {welcome ? <p>{welcome}</p> : theme.headerText ? <p>{theme.headerText}</p> : null}
    </aside>
  );
}
