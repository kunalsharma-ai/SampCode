/**
 * One face-to-face interview, run entirely on the device with the same logic engine the server
 * uses. Answers are saved after every page. The outcome shown here is provisional: the server
 * replays the interview at sync and decides the outcome, the quotas and the quality score.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  firstMatchingTermination,
  localizeDefinition,
  localizeMessages,
  nextPageIndex,
  prevPageIndex,
  prepareSurvey,
  hasNoOptions,
  progressPercent,
  renderQuestion,
  pipeText,
  validatePage,
} from '@zapx/logic-engine';
import {
  ExperienceProvider,
  PageIntro,
  SurveyHeader,
  SurveyIntroPage,
  SurveyPage,
  answersToSubmit,
  defaultThemeCss,
  pendingMedia,
  themeCss,
  type FieldErrors,
  type PhotoHandler,
} from '@zapx/survey-renderer';
import {
  DEFAULT_RECORDING_CONSENT,
  DEFAULT_VIDEO_CONSENT,
  capiSettingsOf,
  defaultPresentation,
  introPageOf,
  parsePresentation,
  parseSurveyDefinition,
  textDirection,
  type AnswerValue,
  type Answers,
} from '@zapx/survey-schema';
import { InterviewRecorder, locate, savePhoto } from './capture';
import { useConfirm } from './Confirm';
import { captures, interviews, type LocalInterview, type PackagedSurvey } from './store';

/** A page left open longer than this counts as this long (the interviewer stepped away). */
const MAX_PAGE_MS = 30 * 60 * 1000;

export function Interview({ survey, record, onExit }: { survey: PackagedSurvey; record: LocalInterview; onExit: () => void }) {
  const confirm = useConfirm();
  const source = useMemo(() => {
    const p = parseSurveyDefinition(survey.version.definition);
    return p.ok ? p.definition : null;
  }, [survey]);
  const presentation = useMemo(() => {
    const p = parsePresentation(survey.version.presentation);
    return p.ok ? p.presentation : defaultPresentation();
  }, [survey]);
  const [current, setCurrent] = useState<LocalInterview>(record);
  const lang = presentation.languages.find((l) => l.enabled && l.tag === current.language);
  // Loops compiled; page indexes refer to these pages (the same in every language).
  const structure = useMemo(() => (source ? prepareSurvey(source) : null), [source]);
  const def = useMemo(() => (source ? prepareSurvey(localizeDefinition(source, lang)) : null), [source, lang]);
  const msg = useMemo(() => localizeMessages(presentation, lang), [presentation, lang]);
  const [pageAnswers, setPageAnswers] = useState<Answers>(() => pageAnswersOf(record));
  const [errors, setErrors] = useState<FieldErrors>({});
  /** Video and audio played to the end, as "pageIndex:questionId". */
  const [played, setPlayed] = useState<ReadonlySet<string>>(new Set());
  const shownAt = useRef(Date.now());
  /** When the page now on screen was shown (wall clock, for the page timestamps). */
  const shownIso = useRef(new Date().toISOString());
  const latest = useRef(current);
  latest.current = current;
  const [paused, setPaused] = useState<number | null>(null);
  const capture = useMemo(() => (source ? capiSettingsOf(source) : null), [source]);
  const recorder = useRef<InterviewRecorder | null>(null);
  const [recording, setRecording] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  /** Start pressed on the welcome page (the interviewer reads it to the respondent first). */
  const [started, setStarted] = useState(false);
  /** Photos taken in this interview, shown from the device. */
  const [shots, setShots] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    let urls: string[] = [];
    void captures.of(record.clientId).then((list) => {
      const m = new Map<string, string>();
      for (const c of list)
        if (c.kind === 'photo' && c.parts.length) m.set(c.ref, URL.createObjectURL(new Blob(c.parts, { type: c.type })));
      urls = [...m.values()];
      setShots(m);
    });
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      // Leaving the interview stops the recording; what was recorded is kept on the device.
      void recorder.current?.stop();
    };
  }, [record.clientId]);

  const photos: PhotoHandler = {
    take: async (_q, photo) => {
      const ref = await savePhoto(current.clientId, current.surveyId, photo);
      setShots((m) => new Map(m).set(ref, URL.createObjectURL(photo)));
      return ref;
    },
    preview: (ref) => shots.get(ref),
  };

  if (!def) return <p className="capi-card">This survey package could not be read. Update your surveys and try again.</p>;

  const page = current.pageIndex >= 0 ? def.pages[current.pageIndex] : undefined;
  const questions = page
    ? page.questions.map((q) => renderQuestion(q, def, current.answers, current.clientId)).filter((q) => !hasNoOptions(q))
    : [];
  const playedHere = new Set([...played].filter((k) => k.startsWith(`${current.pageIndex}:`)).map((k) => k.slice(k.indexOf(':') + 1)));
  const waiting = pendingMedia(questions, pageAnswers, current.answers, playedHere).length > 0;
  const intro = introPageOf(def);
  const showIntro = !!intro && !started && Object.keys(current.answers).length === 0;

  function pageAnswersOf(r: LocalInterview): Answers {
    const p = structure?.pages[r.pageIndex];
    const out: Answers = {};
    for (const q of p?.questions ?? []) if (r.answers[q.id] !== undefined) out[q.id] = r.answers[q.id]!;
    return out;
  }

  const save = async (next: LocalInterview) => {
    await interviews.put(next);
    setCurrent(next);
  };

  const elapsed = () => {
    const ms = Math.min(MAX_PAGE_MS, Date.now() - shownAt.current);
    shownAt.current = Date.now();
    return ms;
  };
  /** Time on the page now on screen, added to the interview's page timestamps. */
  const leavePage = (r: LocalInterview): LocalInterview => {
    const ms = elapsed();
    const pageId = def?.pages[r.pageIndex]?.id;
    const entry = pageId ? [{ pageId, shownAt: shownIso.current, ms }] : [];
    shownIso.current = new Date().toISOString();
    return { ...r, durationMs: r.durationMs + ms, pageTimes: [...(r.pageTimes ?? []), ...entry] };
  };
  /** An interruption ended: log it, and leave its time out of the page time. */
  const interrupted = async (kind: 'hidden' | 'paused', since: number) => {
    const ms = Date.now() - since;
    shownAt.current += ms;
    const r = latest.current;
    if (r.state !== 'in_progress' || !capture?.interruptions) return;
    await save({ ...r, interruptions: [...(r.interruptions ?? []), { kind, at: new Date(since).toISOString(), ms }] });
  };

  useEffect(() => {
    let hiddenSince: number | null = null;
    const onChange = () => {
      if (document.visibilityState === 'hidden') hiddenSince = Date.now();
      else if (hiddenSince !== null) {
        const since = hiddenSince;
        hiddenSince = null;
        // Under two seconds is a glance at a notification, not an interruption.
        if (Date.now() - since >= 2000) void interrupted('hidden', since);
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  const finish = async (r: LocalInterview, outcome: string, endedEarly = false) => {
    setEnding(true);
    try {
      if (recorder.current) {
        await recorder.current.stop();
        recorder.current = null;
        setRecording(false);
      }
      const location = capture && capture.gps !== 'off' ? { start: r.location?.start ?? null, end: await locate(10_000) } : r.location;
      await save({
        ...r,
        location,
        state: 'finished',
        finishedAt: new Date().toISOString(),
        localOutcome: outcome,
        endedEarly,
        pageIndex: -1,
      });
    } finally {
      setEnding(false);
    }
  };

  const consent = async (agreed: boolean) => {
    if (!agreed) return save({ ...current, audio: 'declined' });
    const r = new InterviewRecorder(current.clientId, current.surveyId);
    const ok = await r.start({ video: !!capture?.video });
    if (ok) {
      recorder.current = r;
      setRecording(true);
      if (capture?.video && !r.video) setNotice('No camera is available, so only the sound of this interview is recorded.');
    } else setNotice('No microphone is available, so this interview is not recorded. Carry on with the questions.');
    await save({ ...current, audio: ok ? 'recorded' : 'unavailable' });
  };
  const askConsent = capture?.audio === 'consent' && current.state === 'in_progress' && current.audio === undefined;

  const next = async () => {
    if (!page) return;
    const submitted = answersToSubmit(questions, pageAnswers, current.answers);
    const result = validatePage(def, page, current.answers, submitted, msg);
    if (!result.ok) {
      setErrors(Object.fromEntries(result.errors.map((e) => [e.questionId, e.message])));
      return;
    }
    const answers = { ...current.answers, ...result.answers };
    const moved = { ...leavePage(current), answers };
    setErrors({});
    const t = firstMatchingTermination(def, answers);
    if (t) return finish(moved, t.status);
    const n = nextPageIndex(def, answers, current.pageIndex, current.clientId);
    if (n === -1) return finish(moved, 'complete');
    await save({ ...moved, pageIndex: n });
    setPageAnswers({});
    window.scrollTo({ top: 0 });
  };

  const back = async () => {
    const i = prevPageIndex(def, current.answers, current.pageIndex, current.clientId);
    if (i === -1) return;
    const moved = { ...leavePage(current), pageIndex: i };
    await save(moved);
    setPageAnswers(pageAnswersOf(moved));
    setErrors({});
  };

  const breakOff = async () => {
    if (
      !(await confirm({
        title: 'End this interview now?',
        message: 'It is kept and synced as unfinished (partial).',
        confirmLabel: 'End interview',
        tone: 'danger',
      }))
    )
      return;
    await finish(leavePage(current), 'partial', true);
  };

  const languages = [
    { tag: source!.language, name: presentation.sourceLanguageName ?? source!.language },
    ...presentation.languages.filter((l) => l.enabled).map((l) => ({ tag: l.tag, name: l.name })),
  ];

  return (
    <div className="zx-root" lang={current.language} dir={textDirection(current.language)}>
      <style>{defaultThemeCss}</style>
      <style>{themeCss(presentation.theme, presentation.devices)}</style>
      <ExperienceProvider experience={presentation.experience} theme={presentation.theme}>
        <div className="capi-bar">
          <button className="capi-link" onClick={onExit}>
            ← Interviews
          </button>
          <span className="capi-muted">
            {survey.name} · <span className="capi-mono">{current.clientId.slice(0, 8)}</span>
          </span>
          {recording ? (
            <span className="capi-pill capi-recording" role="status">
              {recorder.current?.video ? '● Recording video' : '● Recording'}
            </span>
          ) : null}
          {languages.length > 1 && current.state === 'in_progress' ? (
            <select
              aria-label="Interview language"
              value={current.language}
              onChange={(e) => save({ ...current, language: e.target.value })}
            >
              {languages.map((l) => (
                <option key={l.tag} value={l.tag}>
                  {l.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="zx-shell">
          {notice ? (
            <p className="capi-note" role="status">
              {notice}
            </p>
          ) : null}
          {paused !== null ? (
            <div className="zx-card" data-testid="capi-paused">
              <h1 className="zx-title">Interview paused</h1>
              <p>The pause is logged with the interview. Time paused does not count toward the interview length.</p>
              <button
                type="button"
                className="zx-button"
                onClick={() => {
                  const since = paused;
                  setPaused(null);
                  void interrupted('paused', since);
                }}
              >
                Resume the interview
              </button>
            </div>
          ) : ending ? (
            <div className="zx-card" aria-busy="true">
              Saving the interview{capture?.gps !== 'off' ? ' and its location' : ''}…
            </div>
          ) : askConsent ? (
            <div className="zx-card capi-consent" data-testid="capi-consent">
              <h1 className="zx-title">Ask before recording</h1>
              <p>Read this to the respondent:</p>
              <blockquote>{capture?.consentText ?? (capture?.video ? DEFAULT_VIDEO_CONSENT : DEFAULT_RECORDING_CONSENT)}</blockquote>
              <div className="zx-actions">
                <button type="button" className="zx-button zx-secondary" onClick={() => void consent(false)}>
                  Respondent declines
                </button>
                <button type="button" className="zx-button" onClick={() => void consent(true)}>
                  Respondent agrees: start recording
                </button>
              </div>
            </div>
          ) : current.state !== 'in_progress' ? (
            <div className="zx-card" data-testid="capi-finished">
              <h1 className="zx-title">Interview saved on this device</h1>
              <p>
                Result on this device: <strong>{current.localOutcome}</strong>. It is checked, counted toward quotas and scored for quality
                when you sync, so the final result can differ (for example quota full if the quota filled meanwhile).
              </p>
              <button className="zx-button" onClick={onExit}>
                Back to interviews
              </button>
            </div>
          ) : page && intro && showIntro ? (
            <div className="zx-card" data-testid="capi-intro">
              <SurveyHeader theme={presentation.theme} />
              <SurveyIntroPage
                title={intro.title || def.title}
                text={def.welcome}
                image={def.welcomeImage}
                instructions={intro.instructions}
                content={intro.content}
                background={intro.background}
                startLabel={intro.startLabel || msg.start}
                onStart={() => {
                  // The first page's time starts now, not when the welcome page opened.
                  shownAt.current = Date.now();
                  shownIso.current = new Date().toISOString();
                  setStarted(true);
                }}
              />
            </div>
          ) : page ? (
            <form
              className="zx-card"
              key={page.id + current.language}
              noValidate
              onSubmit={(e) => {
                e.preventDefault();
                void next();
              }}
            >
              <SurveyHeader
                theme={presentation.theme}
                progress={def.settings.showProgress ? progressPercent(def, current.pageIndex, current.clientId) : undefined}
                progressLabel="Progress"
              />
              <PageIntro
                title={page.title ? pipeText(page.title, def, current.answers) : undefined}
                description={page.description ? pipeText(page.description, def, current.answers) : undefined}
                image={page.image}
              />
              <SurveyPage
                questions={questions}
                answers={pageAnswers}
                context={current.answers}
                errors={errors}
                onChange={(id: string, v: AnswerValue) => {
                  setPageAnswers((a) => ({ ...a, [id]: v }));
                  setErrors((e) => ({ ...e, [id]: undefined }));
                }}
                onMediaPlayed={(id) => setPlayed((p) => new Set(p).add(`${current.pageIndex}:${id}`))}
                readAloud={presentation.readAloud}
                language={def.language}
                messages={msg}
                photos={photos}
              />
              {waiting ? <p className="zx-media-wait">{msg.playToEnd}</p> : null}
              <div className="zx-actions">
                {def.settings.allowBack && current.pageIndex !== nextPageIndex(def, current.answers, -1, current.clientId) ? (
                  <button type="button" className="zx-button zx-secondary" onClick={() => void back()}>
                    {msg.back}
                  </button>
                ) : (
                  <span />
                )}
                <button className="zx-button" disabled={waiting}>
                  {msg.next}
                </button>
              </div>
              <p style={{ marginTop: 16, display: 'flex', gap: 16 }}>
                <button type="button" className="capi-link" onClick={() => setPaused(Date.now())}>
                  Pause
                </button>
                <button type="button" className="capi-link capi-danger" onClick={() => void breakOff()}>
                  End interview early
                </button>
              </p>
            </form>
          ) : (
            <div className="zx-card">No page can be shown.</div>
          )}
        </div>
      </ExperienceProvider>
    </div>
  );
}
