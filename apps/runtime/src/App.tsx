/**
 * Hosted respondent runtime.
 *   /s/:surveyId                 the survey's permanent public link (or /s/<custom ending>)
 *   /s/:surveyId?vid=..&uid=..   entry link given to sample vendors
 *   /r/:token                    the respondent's session (bookmarkable to resume)
 * The server decides routing; this app renders the page it is given and posts answers back.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExperienceProvider,
  Honeypot,
  SurveyFooter,
  SurveyHeader,
  SurveyWelcome,
  SurveyIntroPage,
  SurveyEndPage,
  RichContent,
  pageBackgroundStyle,
  PageIntro,
  SurveyPage,
  SurveySide,
  answersToSubmit,
  defaultThemeCss,
  AutoAdvanceNote,
  SectionCover,
  readyToAutoAdvance,
  useAutoAdvance,
  focusSteps,
  isOneAtATime,
  pendingMedia,
  themeCss,
  usePageSignals,
  type DisplayQuestion,
  type FieldErrors,
  type PhotoHandler,
  type EndPageText,
} from '@zapx/survey-renderer';
import type { AnswerValue, Answers, Experience, Theme } from '@zapx/survey-schema';
import { textDirection } from '@zapx/survey-schema';
import { eyeTrackingHost } from './eyetracking';
import { CameraGate, type CameraAnswer, type CameraGateView } from './CameraGate';
import { FrameCollector, startCameraSampler } from './camera';

interface Look {
  theme: Theme;
  /** Panel brand, audience and topic design (ADR 0102); absent from older API versions. */
  experience?: Experience;
  gridOnMobile: 'cards' | 'scroll';
  language: string;
  languages: Array<{ tag: string; name: string }>;
  ui: {
    start?: string;
    next: string;
    back: string;
    autoAdvancing?: string;
    stayHere?: string;
    sectionKicker?: string;
    sectionStart?: string;
    saving: string;
    language: string;
    fixErrors: string;
    rankUp?: string;
    rankDown?: string;
    sumRemaining?: string;
    playToEnd?: string;
    readAloud?: string;
    stopReading?: string;
    takePhoto?: string;
    retakePhoto?: string;
    photoUploading?: string;
    photoFailed?: string;
    photoSaved?: string;
    unsorted?: string;
  };
  readAloud?: boolean;
}

type State =
  | {
      state: 'in_progress';
      token?: string;
      look: Look;
      survey: {
        title: string;
        welcome?: string;
        welcomeImage?: { id: string; alt?: string; caption?: string };
        /** Welcome page before the first question (sent with the first page only). */
        intro?: {
          title?: string;
          instructions?: string;
          startLabel?: string;
          content?: string;
          background?: { color?: string; textColor?: string; image?: string };
        };
        showProgress: boolean;
        allowBack: boolean;
        language: string;
      };
      page: {
        id: string;
        title?: string;
        description?: string;
        image?: { id: string; alt?: string; caption?: string };
        section?: { cover: boolean; icon?: string; kicker?: string };
        questions: DisplayQuestion[];
      };
      answers: Answers;
      context: Answers;
      progress: number;
      isFirstPage: boolean;
      isTest: boolean;
      /** Camera checks the respondent agreed to (ADR 0088): sample on the device while answering. */
      camera?: { checks: string[]; on: string };
    }
  | {
      state: 'finished';
      status: string;
      message: string;
      redirectUrl: string | null;
      isTest: boolean;
      /** Set for a recorded real interview (Cookie validation, ADR 0075). */
      surveyId?: string;
      look?: Look;
      /** End page heading, countdown and labels (older servers send none). */
      end?: EndPageText & { delaySeconds: number; fallback: boolean };
      /** Thank you page of a complete (issue #264). */
      thanks?: {
        title?: string;
        content?: string;
        button?: { label: string; url: string };
        background?: { color?: string; textColor?: string; image?: string };
      };
    }
  | { state: 'unavailable'; message: string }
  | { state: 'password'; title: string; wrong: boolean; look?: Look }
  /** Captcha security check (ADR 0075). */
  | {
      state: 'captcha';
      title: string;
      prompt: string;
      answerLabel: string;
      continueLabel: string;
      wrongText: string;
      challenge: string;
      wrong: boolean;
      look?: Look;
    }
  /** Camera checks: consent, then a few seconds of looking on the device (ADR 0088). */
  | (CameraGateView & { look?: Look });

/**
 * Cookie validation (ADR 0075): once a real interview has ended, the browser keeps a cookie for the survey,
 * so a second visit with another respondent id can be turned away when the check is on.
 */
function rememberFinished(surveyId: string | undefined) {
  if (!surveyId) return;
  const name = `sc_done_${surveyId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`;
  document.cookie = `${name}=1; Max-Age=${180 * 24 * 3600}; Path=/; SameSite=Lax${window.location.protocol === 'https:' ? '; Secure' : ''}`;
}

/**
 * Browser traits for the same-device check (Milestone 12). Only coarse values every site can read; no
 * canvas, audio or font probing. The server keeps a keyed hash of them, never the values.
 */
function deviceTraits() {
  const n = navigator as Navigator & { deviceMemory?: number };
  return {
    screen: `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
    langs: (navigator.languages ?? [navigator.language]).join(',').slice(0, 100),
    platform: navigator.platform ?? '',
    cores: navigator.hardwareConcurrency ?? 0,
    memory: n.deviceMemory ?? 0,
    touch: navigator.maxTouchPoints ?? 0,
  };
}

/**
 * Readable device telemetry (ADR 0082) beside the traits: window size, pixel ratio, connection type and,
 * where the browser offers client hints (Chromium), the phone model and system version. Coarse values
 * every website can read; the server keeps them with the response for the device report and export.
 */
async function deviceTelemetry() {
  type Hints = { getHighEntropyValues?: (h: string[]) => Promise<{ model?: string; platformVersion?: string }> };
  const n = navigator as Navigator & { connection?: { effectiveType?: string }; userAgentData?: Hints };
  const out: Record<string, string | number> = {
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    pixelRatio: Math.round((window.devicePixelRatio || 1) * 100) / 100,
  };
  if (n.connection?.effectiveType) out.connection = n.connection.effectiveType.slice(0, 12);
  try {
    const high = await Promise.race([
      n.userAgentData?.getHighEntropyValues?.(['model', 'platformVersion']),
      new Promise<undefined>((r) => setTimeout(() => r(undefined), 300)),
    ]);
    if (high?.model) out.model = high.model.slice(0, 60);
    if (high?.platformVersion) out.platformVersion = high.platformVersion.slice(0, 30);
  } catch {
    // Client hints are optional.
  }
  return out;
}

/** SampCode is closed for everybody (ADR 0109); the message says why. */
class Closed extends Error {}

async function api<T>(path: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  const { code, message } = data as { code?: string; message?: string };
  if (res.status === 503 && code === 'APPLICATION_OFF') throw new Closed(message);
  return { status: res.status, data };
}

export function App() {
  const [token, setToken] = useState<string | null>(null);
  const [view, setView] = useState<State | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  /** One-question-at-a-time layouts: the question of the page on screen. */
  const [step, setStep] = useState(0);
  /** A page is being saved: blocks a second save (auto-advance and Next at the same time). */
  const saving = useRef(false);
  const submitRef = useRef<() => void>(() => undefined);
  const autoAdvance = useAutoAdvance(
    view?.state === 'in_progress' ? view.look.experience?.autoAdvance : undefined,
    () => submitRef.current(),
    view?.state === 'in_progress' ? `${view.page.id}:${step}` : 'none',
  );
  /** The respondent pressed Start on the welcome page (kept when the language changes). */
  const [started, setStarted] = useState(false);
  /** Section covers already shown (ADR 0105): going back to a page does not show its cover again. */
  const [covered, setCovered] = useState<ReadonlySet<string>>(new Set());

  const [look, setLook] = useState<Look | null>(null);
  /** Questions on this page whose video or audio has been played to the end. */
  const [played, setPlayed] = useState<ReadonlySet<string>>(new Set());
  const signals = usePageSignals();
  const { reset: resetSignals } = signals;
  /** Camera checks (ADR 0088): frames seen on the device since the last page was sent. */
  const cameraRef = useRef<FrameCollector | null>(null);
  const [cameraLive, setCameraLive] = useState(false);
  useEffect(() => () => cameraRef.current?.stop(), []);
  // Resuming an interview with camera consent (reload, or the session link): the camera starts again quietly
  // (the browser remembers the permission). If it cannot, the pages are sent without camera numbers.
  const resumeCamera = view?.state === 'in_progress' && !!view.camera;
  useEffect(() => {
    if (!resumeCamera || cameraRef.current) return;
    let cancelled = false;
    startCameraSampler()
      .then((sampler) => {
        if (cancelled) return sampler.stop();
        cameraRef.current = new FrameCollector(sampler, 500);
        setCameraLive(true);
      })
      .catch(() => undefined);
    return () => void (cancelled = true);
  }, [resumeCamera]);

  const show = useCallback(
    (s: State) => {
      setView(s);
      setErrors({});
      if (s.state !== 'unavailable' && s.look) {
        if (s.state === 'password' || s.state === 'captcha') document.title = s.title;
        if (s.state === 'camera') document.title = s.text.title;
        setLook(s.look);
        document.documentElement.lang = s.look.language;
        document.documentElement.dir = textDirection(s.look.language);
      }
      if (s.state === 'in_progress') {
        setStep(0);
        setAnswers(s.answers ?? {});
        setPlayed(new Set());
        resetSignals();
        document.title = s.survey.title;
        window.scrollTo({ top: 0 });
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.zx-card')?.focus());
      }
      // The camera stays on only while an interview with camera consent is in progress.
      if (s.state !== 'in_progress' || !s.camera) {
        cameraRef.current?.stop();
        cameraRef.current = null;
        setCameraLive(false);
      }
      if (s.state === 'finished') {
        if (!s.isTest) rememberFinished(s.surveyId);
        // The end page counts down and redirects itself.
        document.title = s.end?.title || document.title;
        window.scrollTo({ top: 0 });
      }
    },
    [resetSignals],
  );

  /** The open link's password, kept so a captcha after it can enter again with it. */
  const passwordRef = useRef<string | undefined>(undefined);
  /** Enter through an /s/ link; `password` when the open link asks for one, `captcha` to answer the check. */
  const enter = useCallback(
    async (surveyKey: string, password?: string, captcha?: { token: string; answer: string }, camera?: CameraAnswer) => {
      passwordRef.current = password ?? passwordRef.current;
      const pw = passwordRef.current;
      const query = Object.fromEntries(new URLSearchParams(window.location.search));
      // Coarse hints for device rules (iPads report a desktop user agent), whether automation software
      // drives the browser, and the traits behind the same-device check.
      const client = {
        touch: navigator.maxTouchPoints > 0,
        screenShortSide: Math.min(window.screen.width, window.screen.height),
        automation: navigator.webdriver === true,
        cookies: navigator.cookieEnabled,
        traits: deviceTraits(),
        telemetry: await deviceTelemetry(),
      };
      const { data } = await api<State & { token?: string }>(`/public/s/${surveyKey}/start`, {
        query,
        client,
        ...(pw !== undefined ? { password: pw } : {}),
        ...(captcha ? { captcha } : {}),
        ...(camera ? { camera } : {}),
      });
      if (data.state === 'in_progress' && data.token) {
        setToken(data.token);
        // Replace the entry URL (which carries the UID) with the private session URL.
        window.history.replaceState(null, '', `/r/${data.token}`);
      }
      show(data);
    },
    [show],
  );

  useEffect(() => {
    const path = window.location.pathname;
    const entry = path.match(/^\/s\/([A-Za-z0-9_-]+)\/?$/);
    const session = path.match(/^\/r\/([A-Za-z0-9_-]+)\/?$/);
    (async () => {
      if (entry) {
        await enter(entry[1]!);
      } else if (session) {
        setToken(session[1]!);
        const { status, data } = await api<State>(`/public/r/${session[1]}`);
        if (status === 404) setFatal('This survey session was not found.');
        else show(data);
      } else {
        setFatal('This survey link is not valid.');
      }
    })().catch((e) =>
      setFatal(e instanceof Closed ? e.message : 'We could not load the survey. Please check your connection and try again.'),
    );
  }, [show, enter]);

  const onChange = (id: string, v: AnswerValue) => {
    const next = { ...answers, [id]: v };
    setAnswers(next);
    setErrors((e) => ({ ...e, [id]: undefined }));
    if (view?.state === 'in_progress' && !busy)
      autoAdvance.request(
        readyToAutoAdvance(view.page.questions, next, view.context, id, isOneAtATime(view.look.theme) ? step : undefined) &&
          pendingMedia(view.page.questions, next, view.context, played).length === 0,
      );
  };

  const submit = async () => {
    if (!token || view?.state !== 'in_progress' || saving.current) return;
    autoAdvance.cancel();
    // One question at a time: go to the next question of the page first; the page is sent at its end.
    if (isOneAtATime(view.look.theme)) {
      const steps = focusSteps(view.page.questions, answers, view.context);
      const cur = steps[Math.min(step, steps.length - 1)];
      if (cur && cur.type !== 'info' && cur.required && isBlank(answers[cur.id])) {
        setErrors((e) => ({ ...e, [cur.id]: cur.requiredMessage || view.look.ui.fixErrors }));
        return;
      }
      if (step < steps.length - 1) {
        setStep(step + 1);
        window.scrollTo({ top: 0 });
        return;
      }
    }
    setBusy(true);
    saving.current = true;
    try {
      const payload = answersToSubmit(view.page.questions, answers, view.context);
      const { status, data } = await api<State & { errors?: Array<{ questionId: string; message: string }>; message?: string }>(
        `/public/r/${token}/answers`,
        {
          pageId: view.page.id,
          answers: payload,
          signals: { ...signals.read(), ...(cameraRef.current && view.camera ? { camera: cameraRef.current.take() } : {}) },
        },
      );
      if (status === 422 && data.errors) {
        setErrors(Object.fromEntries(data.errors.map((e) => [e.questionId, e.message])));
        if (isOneAtATime(view.look.theme)) {
          const steps = focusSteps(view.page.questions, answers, view.context);
          const first = steps.findIndex((q) => data.errors!.some((e) => e.questionId === q.id));
          if (first >= 0) setStep(first);
        }
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.zx-has-error input, .zx-has-error textarea')?.focus());
      } else if (status === 409) {
        const fresh = await api<State>(`/public/r/${token}`);
        show(fresh.data);
      } else if (status >= 400) {
        setFatal('Something went wrong. Please reload the page to continue.');
      } else show(data);
    } catch (e) {
      setFatal(e instanceof Closed ? e.message : 'We could not save your answers. Please check your connection and try again.');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  submitRef.current = () => void submit();

  const switchLanguage = async (language: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const current = answers;
      const { status, data } = await api<State>(`/public/r/${token}/language`, { language });
      if (status < 400) {
        show(data);
        // Keep what the respondent already entered on this page.
        if (data.state === 'in_progress') setAnswers((a) => ({ ...a, ...current }));
      }
    } finally {
      setBusy(false);
    }
  };

  const back = async () => {
    if (!token) return;
    autoAdvance.cancel();
    if (step > 0 && view?.state === 'in_progress' && isOneAtATime(view.look.theme)) {
      setStep(step - 1);
      return;
    }
    setBusy(true);
    try {
      show((await api<State>(`/public/r/${token}/back`, {})).data);
    } finally {
      setBusy(false);
    }
  };

  const photos: PhotoHandler = {
    take: async (questionId, photo) => {
      const form = new FormData();
      form.append('questionId', questionId);
      form.append('file', photo, 'photo.jpg');
      const res = await fetch(`/api/public/r/${token}/captures`, { method: 'POST', body: form });
      if (!res.ok) throw new Error(`Upload failed (${res.status})`);
      return ((await res.json()) as { ref: string }).ref;
    },
  };

  // Welcome page: before the first question of a fresh interview, until Start is pressed. Going back to
  // the first page, or resuming with answers on it, shows the questions directly.
  const showIntro =
    view?.state === 'in_progress' && !!view.survey.intro && view.isFirstPage && Object.keys(view.answers ?? {}).length === 0 && !started;
  const showCover = view?.state === 'in_progress' && !showIntro && !!view.page.section?.cover && !covered.has(view.page.id);
  const start = () => {
    setStarted(true);
    // Time on the first page (speeder checks) starts now, not when the welcome page opened.
    resetSignals();
    window.scrollTo({ top: 0 });
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.zx-card')?.focus());
  };
  const languageMenu =
    view?.state === 'in_progress' && view.look.languages.length > 1 ? (
      <div className="zx-lang">
        <select
          aria-label={view.look.ui.language}
          value={view.look.language}
          onChange={(e) => void switchLanguage(e.target.value)}
          disabled={busy}
        >
          {view.look.languages.map((l) => (
            <option key={l.tag} value={l.tag} lang={l.tag}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
    ) : null;

  const waiting = view?.state === 'in_progress' && pendingMedia(view.page.questions, answers, view.context, played).length > 0;

  return (
    <div className="zx-root">
      <style>{defaultThemeCss}</style>
      {look ? <style>{themeCss(look.theme, { allowed: ['desktop', 'tablet', 'mobile'], gridOnMobile: look.gridOnMobile })}</style> : null}
      <ExperienceProvider experience={look?.experience} theme={look?.theme}>
        <main className="zx-shell">
          {view?.state === 'in_progress' ? (
            <SurveySide theme={view.look.theme} title={view.survey.title} welcome={view.survey.welcome} />
          ) : null}
          {fatal ? (
            <div className="zx-card" role="alert">
              <p>{fatal}</p>
            </div>
          ) : !view ? (
            <div className="zx-card" aria-busy="true">
              <p>Loading…</p>
            </div>
          ) : view.state === 'password' ? (
            <PasswordGate
              title={view.title}
              wrong={view.wrong}
              busy={busy}
              onSubmit={async (pw) => {
                const key = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)/)?.[1];
                if (!key) return;
                setBusy(true);
                try {
                  await enter(key, pw);
                } catch {
                  setFatal('We could not load the survey. Please check your connection and try again.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : view.state === 'captcha' ? (
            <CaptchaGate
              key={view.challenge}
              view={view}
              busy={busy}
              onSubmit={async (answer) => {
                const key = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)/)?.[1];
                if (!key) return;
                setBusy(true);
                try {
                  await enter(key, undefined, { token: view.challenge, answer });
                } catch {
                  setFatal('We could not load the survey. Please check your connection and try again.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : view.state === 'camera' ? (
            <CameraGate
              key={view.challenge}
              view={view}
              busy={busy}
              onAnswer={async (answer, collector) => {
                const key = window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]+)/)?.[1];
                if (!key) return collector?.stop();
                cameraRef.current = collector;
                setCameraLive(!!collector);
                setBusy(true);
                try {
                  await enter(key, undefined, undefined, answer);
                } catch {
                  setFatal('We could not load the survey. Please check your connection and try again.');
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : view.state === 'unavailable' ? (
            <div className="zx-card">
              <p>{view.message}</p>
            </div>
          ) : view.state === 'finished' ? (
            <div className="zx-card" data-status={view.status}>
              {view.look?.theme.logo ? <SurveyHeader theme={view.look.theme} /> : null}
              {view.isTest ? <p className="zx-test-banner">Test response · status: {view.status}</p> : null}
              <SurveyEndPage
                status={view.status}
                title={view.thanks?.title || view.end?.title}
                message={view.message}
                redirectUrl={view.redirectUrl}
                delaySeconds={view.end?.delaySeconds ?? 1}
                {...(view.end ? { text: view.end } : {})}
                {...(view.thanks
                  ? {
                      body: view.thanks.content ? <RichContent html={view.thanks.content} testId="survey-thanks-content" /> : undefined,
                      link: view.thanks.button,
                      style: pageBackgroundStyle(view.thanks.background),
                    }
                  : {})}
              />
            </div>
          ) : showIntro && view.survey.intro ? (
            <div className="zx-card" tabIndex={-1} data-testid="survey-intro-card">
              {languageMenu}
              {view.isTest ? (
                <p className="zx-test-banner">Test mode: this response is flagged as a test and does not count toward quotas.</p>
              ) : null}
              <SurveyHeader theme={view.look.theme} />
              <SurveyIntroPage
                title={view.survey.intro.title || view.survey.title}
                text={view.survey.welcome}
                image={view.survey.welcomeImage}
                instructions={view.survey.intro.instructions}
                content={view.survey.intro.content}
                background={view.survey.intro.background}
                startLabel={view.survey.intro.startLabel || view.look.ui.start || 'Start survey'}
                onStart={start}
                disabled={busy}
              />
              <SurveyFooter theme={view.look.theme} />
            </div>
          ) : showCover ? (
            <div className="zx-card" tabIndex={-1} data-testid="section-cover-card">
              {languageMenu}
              <SurveyHeader
                theme={view.look.theme}
                progress={view.survey.showProgress ? view.progress : undefined}
                progressLabel="Progress"
              />
              <SectionCover
                title={view.page.title}
                description={view.page.description}
                image={view.page.image}
                icon={view.page.section?.icon}
                kicker={view.page.section?.kicker || view.look.ui.sectionKicker || 'Next section'}
                startLabel={view.look.ui.sectionStart || 'Continue'}
                onStart={() => {
                  setCovered((c) => new Set(c).add(view.page.id));
                  window.scrollTo({ top: 0 });
                }}
              />
              <SurveyFooter theme={view.look.theme} />
            </div>
          ) : (
            <form
              className="zx-card"
              {...signals.handlers}
              onKeyDownCapture={autoAdvance.onKeyDown}
              tabIndex={-1}
              onSubmit={(e) => {
                e.preventDefault();
                void submit();
              }}
              noValidate
            >
              {languageMenu}
              {view.camera && cameraLive ? (
                <p className="zx-camera-on" role="status" data-testid="camera-on">
                  <span aria-hidden="true">● </span>
                  {view.camera.on}
                </p>
              ) : null}
              {view.isTest ? (
                <p className="zx-test-banner">Test mode: this response is flagged as a test and does not count toward quotas.</p>
              ) : null}
              <SurveyHeader
                theme={view.look.theme}
                progress={view.survey.showProgress ? view.progress : undefined}
                progressLabel="Progress"
              />
              {(view.survey.welcome || view.survey.welcomeImage) && !view.survey.intro && (!isOneAtATime(view.look.theme) || step === 0) ? (
                <SurveyWelcome text={view.survey.welcome} image={view.survey.welcomeImage} />
              ) : null}
              <PageIntro
                title={view.page.title}
                description={view.page.description}
                image={view.page.image}
                icon={view.page.section?.icon}
              />
              <SurveyPage
                questions={view.page.questions}
                answers={answers}
                context={view.context}
                errors={errors}
                disabled={busy}
                onChange={onChange}
                onMediaPlayed={(id) => setPlayed((p) => new Set(p).add(id))}
                readAloud={view.look.readAloud}
                language={view.look.language}
                messages={view.look.ui}
                photos={photos}
                eyeTracking={eyeTrackingHost}
                focusIndex={isOneAtATime(view.look.theme) ? step : undefined}
              />
              <Honeypot inputRef={signals.honeypot} />
              {waiting ? <p className="zx-media-wait">{view.look.ui.playToEnd}</p> : null}
              {view.look.experience?.autoAdvance?.enabled ? (
                <AutoAdvanceNote
                  pending={autoAdvance.pending}
                  delayMs={autoAdvance.delayMs}
                  text={view.look.ui.autoAdvancing ?? 'Moving on to the next question…'}
                  stay={view.look.ui.stayHere ?? 'Stay here'}
                  onStay={autoAdvance.cancel}
                />
              ) : null}
              <div className="zx-actions">
                {(view.survey.allowBack && !view.isFirstPage) || (isOneAtATime(view.look.theme) && step > 0) ? (
                  <button type="button" className="zx-button zx-secondary" onClick={() => void back()} disabled={busy}>
                    {view.look.ui.back}
                  </button>
                ) : (
                  <span />
                )}
                <button type="submit" className="zx-button" disabled={busy || waiting}>
                  {busy ? view.look.ui.saving : view.look.ui.next}
                </button>
              </div>
              <SurveyFooter theme={view.look.theme} />
            </form>
          )}
        </main>
      </ExperienceProvider>
    </div>
  );
}

/** A password-protected open link: the visitor types the password the survey owner shared. */
function PasswordGate({ title, wrong, busy, onSubmit }: { title: string; wrong: boolean; busy: boolean; onSubmit: (pw: string) => void }) {
  const [pw, setPw] = useState('');
  return (
    <form
      className="zx-card zx-password"
      onSubmit={(e) => {
        e.preventDefault();
        if (pw) onSubmit(pw);
      }}
    >
      <h1 className="zx-title">{title}</h1>
      <p className="zx-help">This survey is protected. Enter the password you were given to begin.</p>
      <label className="zx-text" htmlFor="zx-survey-password">
        Password
      </label>
      <input
        id="zx-survey-password"
        className="zx-input"
        type="password"
        autoComplete="off"
        value={pw}
        onChange={(e) => setPw(e.target.value)}
        aria-invalid={wrong || undefined}
        aria-describedby={wrong ? 'zx-password-error' : undefined}
        autoFocus
      />
      {wrong ? (
        <p id="zx-password-error" className="zx-error" role="alert">
          That password is not right. Please try again.
        </p>
      ) : null}
      <div className="zx-actions">
        <span />
        <button type="submit" className="zx-button" disabled={busy || !pw}>
          Start survey
        </button>
      </div>
    </form>
  );
}

/** Captcha security check: a short sum before the first question (ADR 0075). */
function CaptchaGate({
  view,
  busy,
  onSubmit,
}: {
  view: Extract<State, { state: 'captcha' }>;
  busy: boolean;
  onSubmit: (answer: string) => void;
}) {
  const [answer, setAnswer] = useState('');
  return (
    <form
      className="zx-card zx-captcha"
      data-testid="captcha"
      onSubmit={(e) => {
        e.preventDefault();
        if (answer.trim()) onSubmit(answer.trim());
      }}
    >
      <h1 className="zx-title">{view.title}</h1>
      <p className="zx-help" id="zx-captcha-prompt">
        {view.prompt}
      </p>
      <label className="zx-text" htmlFor="zx-captcha-answer">
        {view.answerLabel}
      </label>
      <input
        id="zx-captcha-answer"
        className="zx-input"
        inputMode="numeric"
        autoComplete="off"
        value={answer}
        onChange={(e) => setAnswer(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
        aria-invalid={view.wrong || undefined}
        aria-describedby={view.wrong ? 'zx-captcha-prompt zx-captcha-error' : 'zx-captcha-prompt'}
        autoFocus
      />
      {view.wrong ? (
        <p id="zx-captcha-error" className="zx-error" role="alert">
          {view.wrongText}
        </p>
      ) : null}
      <div className="zx-actions">
        <span />
        <button type="submit" className="zx-button" disabled={busy || !answer.trim()}>
          {view.continueLabel}
        </button>
      </div>
    </form>
  );
}

/** No answer given yet (for the one-question-at-a-time step check; the server checks again). */
function isBlank(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === 'string') return v.trim() === '';
  if (typeof v === 'object') return Object.keys(v as object).length === 0;
  return false;
}
