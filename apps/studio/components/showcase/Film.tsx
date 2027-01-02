'use client';
/**
 * The SampCode film (Kunal 2027-01-02: "cinematic animated film on the website and when somebody comes to the login").
 *
 *   variant "full"   about 30 s, seven scenes: brand, Write, Test, Protect, Field, Ship, finale. Opened from the
 *                    website and the sign-in page. Pause, replay and close; the finale waits for the viewer.
 *   variant "intro"  about 5 s brand reveal that greets a first visit (IntroGate), closes by itself.
 *
 * Built from HTML, SVG and CSS only (film.css, loaded with this file): no video file, no canvas, no library.
 * Only the current scene is in the page, so memory stays flat; every animation is a CSS keyframe that runs on
 * the compositor. Reduced motion: scenes change with a plain fade and nothing moves inside them.
 * Keyboard: Escape closes, Space pauses, arrow keys move between scenes. Focus goes to the Skip button and back
 * to where it was when the film closes.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Check,
  FileSpreadsheet,
  FileText,
  Globe2,
  Monitor,
  Pause,
  PhoneCall,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Sparkles,
  TabletSmartphone,
  X,
} from 'lucide-react';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { BrandWordmark } from '@/components/neon/Brand';
import './film.css';

interface Scene {
  id: string;
  ms: number;
  render: () => ReactNode;
}

function Title({ word, line }: { word: string; line: string }) {
  return (
    <div className="fm-title">
      <p className="fm-word">{word}</p>
      <p className="fm-line">{line}</p>
    </div>
  );
}

const BrandScene = ({ short }: { short?: boolean }) => (
  <div className="fm-scene fm-brand">
    <div className="fm-brand-mark">
      <AnimatedMark size={short ? 112 : 128} mode="reveal" />
      <span className="fm-flare" aria-hidden="true" />
    </div>
    <p className="fm-brand-name">
      <BrandWordmark />
    </p>
    <p className="fm-brand-by">by Sampledge</p>
    <p className="fm-brand-tag">
      <span>Write.</span> <span>Run.</span> <span>Ship.</span>
    </p>
  </div>
);

const SCENES: Scene[] = [
  { id: 'brand', ms: 4200, render: () => <BrandScene /> },
  {
    id: 'write',
    ms: 4400,
    render: () => (
      <div className="fm-scene fm-split">
        <Title word="Write." line="Build visually, paste survey code, or draft the questionnaire with AI." />
        <div className="fm-card fm-editor" aria-hidden="true">
          <div className="fm-card-bar">
            <i />
            <i />
            <i />
            <span>Build · Coffee habits 2027</span>
          </div>
          {['Q1 · How old are you?', 'Q2 · Which brand do you buy most often?', 'Q3 · How likely are you to recommend it?'].map((q, i) => (
            <div key={q} className="fm-q" style={{ ['--i' as string]: i }}>
              <span className="fm-q-dot" />
              {q}
            </div>
          ))}
          <div className="fm-ai">
            <Sparkles size={14} /> <span className="fm-typing">Drafting 6 more questions from your brief</span>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'test',
    ms: 4200,
    render: () => (
      <div className="fm-scene fm-split">
        <Title word="Test." line="The QA lab follows every path and fills test data before launch." />
        <div className="fm-flow" aria-hidden="true">
          {['Welcome', 'Screener', 'Brand', 'Rating', 'Thank you'].map((n, i) => (
            <div key={n} className="fm-node" style={{ ['--i' as string]: i }}>
              <span className="fm-node-dot">
                <Check size={14} />
              </span>
              <span>{n}</span>
            </div>
          ))}
          <span className="fm-flow-line" />
        </div>
      </div>
    ),
  },
  {
    id: 'protect',
    ms: 4400,
    render: () => (
      <div className="fm-scene fm-split">
        <Title word="Protect." line="Eleven security checks guard every entry before question one." />
        <div className="fm-guard" aria-hidden="true">
          <div className="fm-ring">
            {Array.from({ length: 11 }, (_, i) => (
              <span key={i} className="fm-ring-dot" style={{ ['--i' as string]: i, ['--a' as string]: `${(360 / 11) * i}deg` }} />
            ))}
            <span className="fm-shield">
              <ShieldCheck size={56} />
            </span>
          </div>
          <ul className="fm-guard-list">
            {['Duplicate detection', 'Geolocation', 'Browser fingerprinting', 'TOR detection'].map((c, i) => (
              <li key={c} style={{ ['--i' as string]: i }}>
                <Check size={13} /> {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
    ),
  },
  {
    id: 'field',
    ms: 4400,
    render: () => (
      <div className="fm-scene fm-split">
        <Title word="Field." line="Online, by phone and face to face, in one or many countries." />
        <div className="fm-modes" aria-hidden="true">
          {[
            { I: Monitor, t: 'Online' },
            { I: PhoneCall, t: 'Phone' },
            { I: TabletSmartphone, t: 'Face to face' },
            { I: Globe2, t: 'Multi-country' },
          ].map(({ I, t }, i) => (
            <div key={t} className="fm-mode" style={{ ['--i' as string]: i }}>
              <span className="fm-mode-icon">
                <I size={26} />
              </span>
              {t}
            </div>
          ))}
          <div className="fm-live">
            <span className="fm-live-dot" /> Completes arriving live
            <span className="fm-live-bar">
              <span />
            </span>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'ship',
    ms: 4400,
    render: () => (
      <div className="fm-scene fm-split">
        <Title word="Ship." line="Live results, crosstabs, SPSS and Excel exports, and the invoice." />
        <div className="fm-ship" aria-hidden="true">
          <div className="fm-card fm-chart">
            <div className="fm-card-bar">
              <BarChart3 size={14} /> <span>Brand bought most often</span>
            </div>
            <div className="fm-bars">
              {[78, 54, 41, 22].map((h, i) => (
                <span key={i} style={{ ['--h' as string]: `${h}%`, ['--i' as string]: i }} />
              ))}
            </div>
          </div>
          <div className="fm-files">
            {[
              { I: FileSpreadsheet, t: 'data.sav' },
              { I: FileSpreadsheet, t: 'tables.xlsx' },
              { I: FileText, t: 'invoice.pdf' },
            ].map(({ I, t }, i) => (
              <span key={t} className="fm-file" style={{ ['--i' as string]: i }}>
                <I size={18} /> {t}
              </span>
            ))}
          </div>
        </div>
      </div>
    ),
  },
  {
    id: 'finale',
    ms: 0,
    render: () => (
      <div className="fm-scene fm-finale">
        <AnimatedMark size={92} mode="loop" />
        <p className="fm-finale-tag">
          <span>Write.</span> <span>Run.</span> <span>Ship.</span>
        </p>
        <p className="fm-finale-line">SampCode: survey software for market research, in one secure workspace.</p>
      </div>
    ),
  },
];

const INTRO: Scene[] = [{ id: 'brand', ms: 4800, render: () => <BrandScene short /> }];

/**
 * The player is rendered into <body> (a portal): a button inside an animated or transformed block would otherwise
 * become the containing block of the fixed player and squeeze it into the page.
 */
export function Film(props: { variant?: 'full' | 'intro'; onClose: () => void }) {
  return typeof document === 'undefined' ? null : createPortal(<Player {...props} />, document.body);
}

function Player({ variant = 'full', onClose }: { variant?: 'full' | 'intro'; onClose: () => void }) {
  const scenes = variant === 'intro' ? INTRO : SCENES;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [round, setRound] = useState(0);
  const skipRef = useRef<HTMLButtonElement>(null);
  const started = useRef(0);
  const left = useRef(scenes[0]?.ms ?? 0);
  const last = index === scenes.length - 1;
  const current = scenes[index] ?? scenes[0]!;

  const close = useCallback(() => onClose(), [onClose]);

  // Focus: the Skip button while open, then back to what had focus. The page behind does not scroll.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    skipRef.current?.focus();
    return () => {
      document.documentElement.style.overflow = overflow;
      before?.focus?.();
    };
  }, []);

  // Scene timer (paused keeps the time left).
  useEffect(() => {
    left.current = current.ms;
  }, [index, round, current.ms]);
  useEffect(() => {
    if (paused || !current.ms) return;
    started.current = performance.now();
    const t = setTimeout(() => {
      if (last) close();
      else setIndex((i) => i + 1);
    }, left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(0, left.current - (performance.now() - started.current));
    };
  }, [paused, index, round, current.ms, last, close]);

  // A hidden tab pauses the film.
  useEffect(() => {
    const onVis = () => document.hidden && setPaused(true);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const go = (i: number) => {
    setIndex(Math.max(0, Math.min(scenes.length - 1, i)));
    setPaused(false);
  };
  const replay = () => {
    setIndex(0);
    setRound((r) => r + 1);
    setPaused(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (variant === 'full' && e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      } else if (variant === 'full' && e.key === 'ArrowRight') go(index + 1);
      else if (variant === 'full' && e.key === 'ArrowLeft') go(index - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div
      className={`fm fm-${variant}${paused ? ' is-paused' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={variant === 'intro' ? 'Welcome to SampCode' : 'The SampCode film'}
      data-testid={variant === 'intro' ? 'film-intro' : 'film'}
      onClick={variant === 'intro' ? close : undefined}
    >
      <div className="fm-bg" aria-hidden="true">
        <span className="fm-aurora a1" />
        <span className="fm-aurora a2" />
        <span className="fm-aurora a3" />
        <span className="fm-stars" />
        <span className="fm-grain" />
      </div>
      <div className="fm-top">
        {variant === 'full' ? (
          <ol className="fm-progress" aria-label="Scenes">
            {scenes.map((s, i) => (
              <li key={s.id} className={i < index ? 'done' : i === index ? 'now' : undefined}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-label={`Scene ${i + 1} of ${scenes.length}`}
                  aria-current={i === index ? 'step' : undefined}
                >
                  <span style={i === index && s.ms ? { animationDuration: `${s.ms}ms` } : undefined} key={`${i}-${round}-${index}`} />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <span />
        )}
        <button ref={skipRef} type="button" className="fm-skip" onClick={close} data-testid="film-skip">
          {last && variant === 'full' ? (
            <>
              <X size={16} aria-hidden="true" /> Close
            </>
          ) : (
            <>
              Skip <SkipForward size={16} aria-hidden="true" />
            </>
          )}
        </button>
      </div>
      <div className="fm-stage" key={`${index}-${round}`} onClick={(e) => variant === 'intro' && e.stopPropagation()}>
        {current.render()}
      </div>
      {variant === 'full' ? (
        <div className="fm-bottom">
          {last ? (
            <>
              <button type="button" className="fm-ctl" onClick={replay}>
                <RotateCcw size={16} aria-hidden="true" /> Watch again
              </button>
              <button type="button" className="fm-ctl fm-ctl-primary" onClick={close}>
                Explore SampCode
              </button>
            </>
          ) : (
            <button type="button" className="fm-ctl" onClick={() => setPaused((p) => !p)} aria-pressed={paused}>
              {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />} {paused ? 'Play' : 'Pause'}
            </button>
          )}
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {variant === 'intro' ? 'Welcome to SampCode. Write, run, ship.' : `Scene ${index + 1} of ${scenes.length}`}
      </p>
    </div>
  );
}
