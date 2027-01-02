'use client';
/**
 * Live preview: runs the unsaved draft entirely in the browser with the same logic engine the
 * server uses, in any of the survey's languages, with its theme, at desktop, tablet or phone width.
 * Nothing is stored.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Flag } from 'lucide-react';
import {
  firstMatchingTermination,
  localizeDefinition,
  localizeMessages,
  matchingQuotas,
  hasNoOptions,
  nextPageIndex,
  prepareSurvey,
  progressPercent,
  renderQuestion,
  pipeText,
  validatePage,
  type SystemMessages,
} from '@zapx/logic-engine';
import {
  AutoAdvanceNote,
  SectionCover,
  readyToAutoAdvance,
  useAutoAdvance,
  ExperienceProvider,
  SurveyEndPage,
  SurveyFooter,
  SurveyHeader,
  SurveyWelcome,
  SurveyIntroPage,
  RichContent,
  pageBackgroundStyle,
  PageIntro,
  SurveyPage,
  SurveySide,
  focusSteps,
  isOneAtATime,
  answersToSubmit,
  defaultThemeCss,
  pendingMedia,
  themeCss,
  type FieldErrors,
  type PhotoHandler,
} from '@zapx/survey-renderer';
import {
  defaultPresentation,
  introPageOf,
  outroPageOf,
  textDirection,
  type AnswerValue,
  type Answers,
  type Presentation,
  type SurveyDefinition,
} from '@zapx/survey-schema';

const WIDTHS = { desktop: undefined, tablet: 768, mobile: 375 } as const;
type Device = keyof typeof WIDTHS;

/** Device matrix (blueprint phase 4): real viewport sizes, so the theme's media rules apply as on the device. */
const MATRIX: Array<{ device: Device; label: string; width: number; height: number }> = [
  { device: 'mobile', label: 'Phone 375 × 667', width: 375, height: 667 },
  { device: 'tablet', label: 'Tablet 768 × 1024', width: 768, height: 1024 },
  { device: 'desktop', label: 'Desktop 1280 × 800', width: 1280, height: 800 },
];
const MATRIX_SCALE = 0.42;

/**
 * Renders children inside an iframe of the given size (a portal into its document), so CSS media
 * queries see the device width. Reports when the page is wider than the screen.
 */
function DeviceFrame({ width, height, label, children }: { width: number; height: number; label: string; children: ReactNode }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const doc = ref.current?.contentDocument;
    if (!doc) return;
    doc.open();
    doc.write(
      '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0"></body></html>',
    );
    doc.close();
    setBody(doc.body);
  }, []);
  useEffect(() => {
    if (!body) return;
    const check = () => setOverflow(body.ownerDocument.documentElement.scrollWidth > width + 1);
    const t = setInterval(check, 500);
    check();
    return () => clearInterval(t);
  }, [body, width]);
  return (
    <figure className="stack" style={{ margin: 0 }} data-testid={`matrix-${label.split(' ')[0]!.toLowerCase()}`}>
      <figcaption className="small">
        <strong>{label}</strong>
        {overflow ? (
          <span className="error" role="status">
            {' '}
            · content is wider than the screen
          </span>
        ) : (
          <span className="muted"> · fits the screen</span>
        )}
      </figcaption>
      <div
        style={{
          width: width * MATRIX_SCALE,
          height: height * MATRIX_SCALE,
          overflow: 'hidden',
          border: '1px solid var(--border)',
          borderRadius: 8,
        }}
      >
        <iframe
          ref={ref}
          title={`Preview at ${label}`}
          style={{ width, height, border: 0, transform: `scale(${MATRIX_SCALE})`, transformOrigin: '0 0', background: '#fff' }}
        />
      </div>
      {body ? createPortal(children, body) : null}
    </figure>
  );
}

/** `compact`: the dashboard's small live preview (no answers panel, short toolbar, phone width first). */
export function Preview({
  def: sourceDef,
  presentation = defaultPresentation(),
  compact = false,
  fullPage = false,
  devices = true,
  restartButton = true,
  endButton = false,
  mediaUrl,
  language: startLanguage,
}: {
  def: SurveyDefinition;
  presentation?: Presentation;
  compact?: boolean;
  /**
   * Show the Desktop / Tablet / Phone switch. Off in the question pop-ups (Kunal, 2026-12-26): a question
   * there is shown at the pop-up's own width; devices are checked in the full survey preview.
   */
  devices?: boolean;
  /**
   * Show the Restart button in the toolbar. Off in the question pop-ups (Kunal, 2026-12-26): a single sample
   * question has nothing to restart; the end screen's "Start again" still runs it again.
   */
  restartButton?: boolean;
  /**
   * Show an "End survey" button (Kunal, 2027-01-02): the builder's survey preview can finish at any point
   * and show the end page, without answering every question. Nothing is recorded either way.
   */
  endButton?: boolean;
  /** Where media files load from (the question type demos use the studio's sample files). */
  mediaUrl?: (id: string) => string;
  /** The question preview tab: the whole width, no device matrix or answers panel. */
  fullPage?: boolean;
  /** Language to show first (a tag of the survey's languages); the survey's own language by default. */
  language?: string;
}) {
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2));
  const [language, setLanguage] = useState(startLanguage ?? sourceDef.language);
  const lang = presentation.languages.find((l) => l.tag === language);
  const def = useMemo(() => prepareSurvey(localizeDefinition(sourceDef, lang)), [sourceDef, lang]);
  const msg = useMemo(() => localizeMessages(presentation, lang), [presentation, lang]);
  const [pageIndex, setPageIndex] = useState(() => nextPageIndex(prepareSurvey(sourceDef), {}, -1, seed));
  const [answers, setAnswers] = useState<Answers>({});
  const [pageAnswers, setPageAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [outcome, setOutcome] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>(compact && devices ? 'mobile' : 'desktop');
  const [matrix, setMatrix] = useState(false);
  const [played, setPlayed] = useState<ReadonlySet<string>>(new Set());
  /** One-question-at-a-time designs: the question of the page on screen. */
  const [step, setStep] = useState(0);
  /** Start pressed on the welcome page. */
  const [started, setStarted] = useState(false);
  /** Section covers already shown (ADR 0105). */
  const [covered, setCovered] = useState<ReadonlySet<string>>(new Set());
  const oneAtATime = isOneAtATime(presentation.theme);
  // Preview photos stay in this browser tab; nothing is uploaded.
  const [shots] = useState(() => new Map<string, string>());
  const photos: PhotoHandler = {
    take: async (_q, photo) => {
      const ref = `preview-${Math.random().toString(36).slice(2, 12)}`;
      shots.set(ref, URL.createObjectURL(photo));
      return ref;
    },
    preview: (ref) => shots.get(ref),
  };

  const restart = () => {
    const fresh = Math.random().toString(36).slice(2);
    setSeed(fresh);
    setPageIndex(nextPageIndex(def, {}, -1, fresh));
    setAnswers({});
    setPageAnswers({});
    setErrors({});
    setOutcome(null);
    setStep(0);
    setStarted(false);
    setCovered(new Set());
  };

  /** Finish the preview now, as a complete, so the thank-you / end page shows. */
  const endNow = () => {
    setErrors({});
    setOutcome('complete · ended early in preview');
  };

  const page = pageIndex >= 0 ? def.pages[pageIndex] : undefined;
  const nextRef = useRef<() => void>(() => undefined);
  const autoAdvance = useAutoAdvance(
    presentation.experience?.autoAdvance,
    () => nextRef.current(),
    `${pageIndex}:${step}:${outcome ?? ''}`,
  );
  const questions = useMemo(
    () => (page ? page.questions.map((q) => renderQuestion(q, def, answers, seed)).filter((q) => !hasNoOptions(q)) : []),
    [page, def, answers, seed],
  );
  const intro = introPageOf(def);
  const outro = outroPageOf(def);
  const showIntro = !!intro && !started && Object.keys(answers).length === 0;
  const blockedOn = (d: Device) => !presentation.devices.allowed.includes(d);
  const blocked = blockedOn(device);

  const next = () => {
    if (!page) return;
    autoAdvance.cancel();
    const submitted = answersToSubmit(questions, pageAnswers, answers);
    const r = validatePage(def, page, answers, submitted, msg);
    const steps = oneAtATime ? focusSteps(questions, pageAnswers, answers) : [];
    if (oneAtATime && step < steps.length - 1) {
      // Check only the question on screen, then show the next one.
      const cur = steps[step]!;
      const err = r.errors.find((e) => e.questionId === cur.id);
      if (err) return setErrors({ [cur.id]: err.message });
      setErrors({});
      return setStep(step + 1);
    }
    if (!r.ok) {
      if (oneAtATime) {
        const first = steps.findIndex((q) => r.errors.some((e) => e.questionId === q.id));
        if (first >= 0) setStep(first);
      }
      return setErrors(Object.fromEntries(r.errors.map((e) => [e.questionId, e.message])));
    }
    setStep(0);
    const merged = { ...answers, ...r.answers };
    setAnswers(merged);
    setPageAnswers({});
    setErrors({});
    setPlayed(new Set());
    const t = firstMatchingTermination(def, merged);
    if (t) return setOutcome(`${t.status} (rule ${t.id})${t.message ? `: ${t.message}` : ''}`);
    const n = nextPageIndex(def, merged, pageIndex, seed);
    if (n === -1) {
      const q = matchingQuotas(def, merged).map((x) => x.id);
      return setOutcome(`complete${q.length ? ` · counts toward ${q.join(', ')}` : ''}`);
    }
    setPageIndex(n);
  };
  nextRef.current = next;

  const languages = [
    { tag: sourceDef.language, name: presentation.sourceLanguageName ?? sourceDef.language },
    ...presentation.languages.map((l) => ({ tag: l.tag, name: `${l.name}${l.enabled ? '' : ' (not offered)'}` })),
  ];

  const view = (isBlocked: boolean) => (
    <div className="zx-root zx-preview" style={{ minHeight: compact ? 260 : 400 }} lang={language} dir={textDirection(language)}>
      <style>{defaultThemeCss}</style>
      <style>{themeCss(presentation.theme, presentation.devices)}</style>
      <ExperienceProvider experience={presentation.experience} theme={presentation.theme}>
        <div className="zx-shell">
          {!isBlocked && !outcome && page ? <SurveySide theme={presentation.theme} title={def.title} welcome={def.welcome} /> : null}
          {isBlocked ? (
            <div className="zx-card">
              <p className="zx-help">Respondents on this device are screened out before the survey starts (see Design → Devices).</p>
            </div>
          ) : outcome ? (
            <div className="zx-card" data-testid="preview-outcome">
              <SurveyEndPage
                status={outcome.split(' ')[0]!}
                title={(outcome.startsWith('complete') && outro?.title) || endTitle(msg, outcome.split(' ')[0]!)}
                message={outcomeMessage(msg, outcome.split(' ')[0]!, def.thankYou)}
                redirectUrl={null}
                delaySeconds={0}
                {...(outcome.startsWith('complete') && outro
                  ? {
                      body: outro.content ? <RichContent html={outro.content} testId="survey-thanks-content" /> : undefined,
                      link: outro.buttonUrl ? { label: outro.buttonLabel || outro.buttonUrl, url: outro.buttonUrl } : undefined,
                      style: pageBackgroundStyle(outro.background),
                    }
                  : {})}
              />
              <p className="zx-help">
                Interview ended: <strong>{outcome}</strong>. Live respondents then go to the vendor&apos;s end link, or to www.sampledge.com
                after 5 seconds when no end link is set.
              </p>
              <button className="zx-button" onClick={restart}>
                Start again
              </button>
            </div>
          ) : page && intro && showIntro ? (
            <div className="zx-card" data-testid="preview-intro">
              <SurveyHeader theme={presentation.theme} />
              <SurveyIntroPage
                title={intro.title || def.title}
                text={def.welcome}
                image={def.welcomeImage}
                instructions={intro.instructions}
                content={intro.content}
                background={intro.background}
                startLabel={intro.startLabel || msg.start}
                onStart={() => setStarted(true)}
              />
              <SurveyFooter theme={presentation.theme} />
            </div>
          ) : page && page.section?.cover && !covered.has(page.id) ? (
            <div className="zx-card" data-testid="section-cover-card">
              <SurveyHeader
                theme={presentation.theme}
                progress={def.settings.showProgress ? progressPercent(def, pageIndex, seed) : undefined}
                progressLabel="Progress"
              />
              <SectionCover
                title={page.title ? pipeText(page.title, def, answers) : undefined}
                description={page.description ? pipeText(page.description, def, answers) : undefined}
                image={page.image}
                icon={page.section.icon}
                kicker={page.section.kicker || msg.sectionKicker}
                startLabel={msg.sectionStart}
                onStart={() => setCovered((c) => new Set(c).add(page.id))}
                mediaUrl={mediaUrl}
              />
              <SurveyFooter theme={presentation.theme} />
            </div>
          ) : page ? (
            <form
              className="zx-card"
              key={`${page.id}-${language}`}
              onKeyDownCapture={autoAdvance.onKeyDown}
              onSubmit={(e) => {
                e.preventDefault();
                next();
              }}
              noValidate
            >
              <SurveyHeader
                theme={presentation.theme}
                progress={def.settings.showProgress ? progressPercent(def, pageIndex, seed) : undefined}
                progressLabel="Progress"
              />
              {(def.welcome || def.welcomeImage) && !intro && Object.keys(answers).length === 0 && step === 0 ? (
                <SurveyWelcome text={def.welcome} image={def.welcomeImage} />
              ) : null}
              <PageIntro
                title={page.title ? pipeText(page.title, def, answers) : undefined}
                description={page.description ? pipeText(page.description, def, answers) : undefined}
                image={page.image}
                icon={page.section?.icon}
              />
              <SurveyPage
                focusIndex={oneAtATime ? step : undefined}
                questions={questions}
                answers={pageAnswers}
                context={answers}
                errors={errors}
                onChange={(id: string, v: AnswerValue) => {
                  const nextAnswers = { ...pageAnswers, [id]: v };
                  setPageAnswers(nextAnswers);
                  autoAdvance.request(readyToAutoAdvance(questions, nextAnswers, answers, id, oneAtATime ? step : undefined));
                }}
                onMediaPlayed={(id) => setPlayed((p) => new Set(p).add(id))}
                readAloud={presentation.readAloud}
                language={def.language}
                messages={msg}
                photos={photos}
                mediaUrl={mediaUrl}
              />
              {questions.some((q) => q.type === 'photo') ? (
                <p className="zx-media-wait">Preview: photos stay in this browser and are not uploaded.</p>
              ) : null}
              {pendingMedia(questions, pageAnswers, answers, played).length ? (
                <p className="zx-media-wait">{msg.playToEnd} (Preview: you can continue without playing it.)</p>
              ) : null}
              {presentation.experience?.autoAdvance?.enabled ? (
                <AutoAdvanceNote
                  pending={autoAdvance.pending}
                  delayMs={autoAdvance.delayMs}
                  text={msg.autoAdvancing}
                  stay={msg.stayHere}
                  onStay={autoAdvance.cancel}
                />
              ) : null}
              <div className="zx-actions">
                {oneAtATime && step > 0 ? (
                  <button
                    type="button"
                    className="zx-button zx-secondary"
                    onClick={() => {
                      autoAdvance.cancel();
                      setStep(step - 1);
                    }}
                  >
                    {msg.back}
                  </button>
                ) : (
                  <span />
                )}
                <button className="zx-button">{msg.next}</button>
              </div>
              <SurveyFooter theme={presentation.theme} />
            </form>
          ) : (
            <div className="zx-card">No page can be shown. Check the logic report.</div>
          )}
        </div>
      </ExperienceProvider>
    </div>
  );

  return (
    // Kunal 2026-12-31: no "Answers so far" side pane; the preview takes the whole width it is given.
    <div className={compact ? 'preview-compact' : fullPage ? 'preview-full' : 'preview-main'}>
      <div>
        {/* No empty toolbar in the question pop-ups (no devices, no Restart, one language). */}
        {compact && !devices && !restartButton && !endButton && languages.length <= 1 ? null : (
          <div className="row" style={{ marginBottom: 8 }}>
            {devices
              ? (Object.keys(WIDTHS) as Device[]).map((d) => (
                  <button key={d} aria-pressed={device === d} onClick={() => setDevice(d)} className={compact ? 'small' : undefined}>
                    {d === 'desktop'
                      ? 'Desktop'
                      : d === 'tablet'
                        ? compact
                          ? 'Tablet'
                          : 'Tablet (768px)'
                        : compact
                          ? 'Phone'
                          : 'Phone (375px)'}
                  </button>
                ))
              : null}
            {languages.length > 1 ? (
              <select aria-label="Preview language" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {languages.map((l) => (
                  <option key={l.tag} value={l.tag}>
                    {l.name}
                  </option>
                ))}
              </select>
            ) : null}
            {compact || fullPage ? null : (
              <button aria-pressed={matrix} onClick={() => setMatrix((m) => !m)}>
                Device matrix
              </button>
            )}
            {restartButton ? (
              <button onClick={restart} className={compact ? 'small' : undefined}>
                Restart
              </button>
            ) : null}
            {endButton ? (
              <button
                type="button"
                onClick={endNow}
                disabled={!!outcome}
                className={`preview-end-btn${compact ? ' small' : ''}`}
                title="Finish the preview here and see the thank-you page. Nothing is recorded."
                data-testid="preview-end-survey"
              >
                <Flag size={14} aria-hidden="true" /> End survey
              </button>
            ) : null}
            {compact ? null : <span className="muted small">Preview runs your current, unsaved edits. Nothing is recorded.</span>}
          </div>
        )}
        {matrix && !compact ? (
          <div
            className="row"
            style={{ alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}
            data-testid="device-matrix"
          >
            {MATRIX.map((m) => (
              <DeviceFrame key={m.device} width={m.width} height={m.height} label={m.label}>
                {view(blockedOn(m.device))}
              </DeviceFrame>
            ))}
          </div>
        ) : (
          <div
            className="preview-frame"
            style={{ maxWidth: WIDTHS[device], margin: device === 'desktop' ? undefined : '0 auto' }}
            data-testid="preview-frame"
          >
            {view(blocked)}
          </div>
        )}
      </div>
    </div>
  );
}

const END_KEYS: Record<string, [keyof SystemMessages, keyof SystemMessages]> = {
  complete: ['endTitleComplete', 'outcomeComplete'],
  terminate: ['endTitleTerminate', 'outcomeTerminate'],
  quota_full: ['endTitleQuotaFull', 'outcomeQuotaFull'],
  quality_fail: ['endTitleQualityFail', 'outcomeQualityFail'],
  security_reject: ['endTitleSecurityReject', 'outcomeSecurityReject'],
  duplicate: ['endTitleDuplicate', 'outcomeDuplicate'],
  partial: ['endTitlePartial', 'outcomePartial'],
  technical_error: ['endTitleTechnicalError', 'outcomeTechnicalError'],
};

function endTitle(msg: SystemMessages, status: string): string {
  return msg[(END_KEYS[status] ?? END_KEYS.terminate!)[0]];
}

function outcomeMessage(msg: SystemMessages, status: string, thankYou?: string): string {
  if (status === 'complete' && thankYou) return thankYou;
  return msg[(END_KEYS[status] ?? END_KEYS.terminate!)[1]];
}
