'use client';
/**
 * 2026-12-31 redesign: the short cinematic welcome right after signing in (about 5 seconds).
 *
 * - Shown once per sign-in: the sign-in page leaves a flag in sessionStorage (`markIntroPending`); the shell
 *   plays the welcome on the next page and clears the flag, so moving between pages never shows it again.
 * - Skip button (and Escape or Enter) ends it at once. The person can switch it off in Settings >
 *   Application view settings > Welcome animation (`Appearance.intro`).
 * - Reduced motion or Animation "off": a calm 1.6-second fade with the same words, no movement.
 * - Automated browsers (end-to-end tests: `navigator.webdriver` or a headless browser) skip it so they are never covered.
 * - Visual only: it sits above the page while the page loads behind it; nothing waits for it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatedMark } from './AnimatedLogo';
import { BrandWordmark } from './Brand';
import { useTheme } from '@/lib/theme/ThemeProvider';

const FLAG = 'sampcode.intro.pending';

/** Called by the sign-in and sign-up forms just before they leave the page. */
export function markIntroPending() {
  try {
    sessionStorage.setItem(FLAG, '1');
  } catch {
    // Private mode: no welcome this time.
  }
}

function takeIntroFlag(): boolean {
  try {
    const on = sessionStorage.getItem(FLAG) === '1';
    sessionStorage.removeItem(FLAG);
    return on;
  } catch {
    return false;
  }
}

function moment(d: Date): string {
  const h = d.getHours();
  const part = h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night';
  return `${d.toLocaleDateString(undefined, { weekday: 'long' })} ${part}`;
}

const FULL_MS = 5200;
const CALM_MS = 1600;

export function WelcomeIntro({ name, organization }: { name?: string; organization?: string }) {
  const { appearance, resolved } = useTheme();
  const [show, setShow] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [when, setWhen] = useState('');
  const skipRef = useRef<HTMLButtonElement>(null);
  const calm = resolved.attrs['data-q-motion'] !== 'full';

  useEffect(() => {
    // Decide once, after the account's settings are known (name present means signed in).
    if (!name) return;
    if (!takeIntroFlag()) return;
    if (appearance.intro === false) return;
    if (typeof navigator !== 'undefined' && (navigator.webdriver || /HeadlessChrome/.test(navigator.userAgent))) return;
    setWhen(moment(new Date()));
    setShow(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const finish = useCallback(() => {
    setLeaving(true);
    setTimeout(() => setShow(false), calm ? 150 : 650);
  }, [calm]);

  useEffect(() => {
    if (!show) return;
    skipRef.current?.focus({ preventScroll: true });
    const t = setTimeout(finish, calm ? CALM_MS : FULL_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [show, calm, finish]);

  if (!show) return null;
  const first = name?.trim().split(/\s+/)[0] ?? '';
  return (
    <div
      className={`au-intro${calm ? ' calm' : ''}${leaving ? ' leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to SampCode"
      data-testid="welcome-intro"
    >
      <div className="au-intro-sky" aria-hidden="true">
        <span className="au-intro-aurora a1" />
        <span className="au-intro-aurora a2" />
        <span className="au-intro-aurora a3" />
        <span className="au-intro-grid" />
        {Array.from({ length: 18 }, (_, i) => (
          <span key={i} className="au-intro-spark" style={{ ['--i' as string]: i }} />
        ))}
      </div>
      <div className="au-intro-stage">
        <div className="au-intro-mark">
          <AnimatedMark size={calm ? 96 : 132} mode={calm ? 'still' : 'reveal'} />
        </div>
        <div className="au-intro-brand">
          <BrandWordmark />
        </div>
        <p className="au-intro-when">
          {when}
          {organization ? ` · ${organization}` : ''}
        </p>
        <h1 className="au-intro-title">
          {first ? (
            <>
              <span className="au-intro-name">{first}</span>, your research studio is ready.
            </>
          ) : (
            'Your research studio is ready.'
          )}
        </h1>
        <p className="au-intro-words" aria-label="Write. Run. Ship.">
          <span>Write.</span>
          <span>Run.</span>
          <span>Ship.</span>
        </p>
        <p className="au-intro-msg">Program, test, field and analyse every survey in one place.</p>
      </div>
      <button ref={skipRef} type="button" className="au-intro-skip" onClick={finish} data-testid="intro-skip">
        Skip intro
      </button>
      <span className="au-intro-progress" aria-hidden="true" />
    </div>
  );
}
