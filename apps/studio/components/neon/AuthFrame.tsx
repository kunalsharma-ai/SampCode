'use client';
/**
 * Frame for the signed-out pages (sign in, create an organization, forgot and reset password).
 * 2026-12-31 redesign: an animated brand story on the left (logo reveal, "Write. Run. Ship." and what each
 * step means in SampCode, a theme-coloured 3D scene), the form card on the right, and a small toolbar at
 * the top right for light/dark, the signature themes and Help (sign-in questions from the Support FAQ).
 * Purely visual: every form inside keeps its own behaviour and calls.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BarChart3, CircleHelp, FlaskConical, Globe2, Moon, PenLine, Play, Rocket, Sun, X } from 'lucide-react';
import { FilmButton } from '@/components/showcase/FilmButton';
import { PRESETS, SIGNATURE_PRESET_IDS } from '@zapx/quantum';
import { BrandWordmark } from '@/components/neon/Brand';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { Scene3D } from '@/components/neon/Scene3D';
import { useTheme } from '@/lib/theme/ThemeProvider';
import type { FaqItem } from '@/lib/supportFaq';

const STORY = [
  {
    icon: PenLine,
    word: 'Write',
    text: 'Build surveys visually, import a questionnaire or draft one with AI. Logic, quotas and translations included.',
  },
  {
    icon: FlaskConical,
    word: 'Run',
    text: 'Test in the QA lab, protect entry with security checks, then field online, by phone or face to face.',
  },
  {
    icon: BarChart3,
    word: 'Ship',
    text: 'Watch fieldwork live, review quality, then deliver tables, reports, exports and invoices.',
  },
];

const ROTATING = [
  'AI survey programming',
  'QA lab & logic checks',
  'Security checks at entry',
  'Online, phone & CAPI fieldwork',
  'Analysis & exports',
];

/**
 * Sign-in questions shown in the Help panel (from lib/supportFaq.ts, so the wording stays in one place). The FAQ
 * text is loaded when the panel opens, which keeps the sign-in page itself light and quick to start.
 */
const HELP_IDS = ['sign-in', 'create-account', 'forgot-password', 'first-survey', 'themes', 'contact-support'];

function AuthHelp({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [items, setItems] = useState<FaqItem[] | null>(null);
  useEffect(() => {
    let live = true;
    void import('@/lib/supportFaq').then(({ FAQS }) => {
      if (live) setItems(HELP_IDS.map((id) => FAQS.find((f) => f.id === id)).filter((f): f is FaqItem => !!f));
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="au-help-scrim" onClick={onClose}>
      <aside
        className="au-help-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        data-testid="auth-help"
      >
        <header className="au-help-head">
          <span className="au-help-icon" aria-hidden="true">
            <CircleHelp size={20} />
          </span>
          <h2 id={titleId}>Help &amp; FAQ</h2>
          <button ref={closeRef} type="button" className="nx-icon-btn" onClick={onClose} aria-label="Close help">
            <X size={18} />
          </button>
        </header>
        <p className="muted small">
          Common questions about signing in and getting started. After you sign in, Support Assistance in the menu has the full FAQ, chat
          with the support team and tickets.
        </p>
        <div className="au-help-list" aria-busy={!items}>
          {!items ? <p className="muted small">Loading…</p> : null}
          {(items ?? []).map((f, i) => (
            <details key={f.id} className="au-help-item" open={i === 0}>
              <summary>{f.question}</summary>
              <p>{f.answer}</p>
              {f.steps.length ? (
                <ol>
                  {f.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              ) : null}
              {f.tip ? <p className="muted small">{f.tip}</p> : null}
            </details>
          ))}
        </div>
      </aside>
    </div>
  );
}

/** Light/dark, the eight signature themes and Help, at the top right of every signed-out page. */
function AuthToolbar() {
  const { appearance, resolved, update } = useTheme();
  const [help, setHelp] = useState(false);
  const dark = resolved.scheme === 'dark';
  return (
    <div className="au-auth-toolbar">
      <div className="au-auth-dots" role="radiogroup" aria-label="Theme">
        {SIGNATURE_PRESET_IDS.map((id) => {
          const p = PRESETS[id];
          const on = appearance.preset === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={p.name}
              title={p.name}
              className={`au-theme-dot${on ? ' on' : ''}`}
              style={{ background: `linear-gradient(135deg, ${p.accents[0]}, ${p.accents[2]} 55%, ${p.accents[1]})` }}
              onClick={() => update({ preset: id })}
            />
          );
        })}
      </div>
      <button
        type="button"
        className="nx-icon-btn"
        onClick={() => update({ mode: dark ? 'light' : 'dark' })}
        aria-label={dark ? 'Switch to light pages' : 'Switch to dark pages'}
        title={dark ? 'Light pages' : 'Dark pages'}
        data-testid="auth-mode"
      >
        {dark ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
      </button>
      <button type="button" className="au-auth-help-btn" onClick={() => setHelp(true)} data-testid="auth-help-open">
        <CircleHelp size={16} aria-hidden /> Help
      </button>
      {help ? <AuthHelp onClose={() => setHelp(false)} /> : null}
    </div>
  );
}

function RotatingLine() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % ROTATING.length), 2600);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="au-rotator" aria-hidden="true">
      <span key={i} className="au-rotator-item">
        {ROTATING[i]}
      </span>
    </span>
  );
}

export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="nx-auth au-auth">
      <div className="au-auth-bg" aria-hidden="true">
        <span className="au-blob b1" />
        <span className="au-blob b2" />
        <span className="au-blob b3" />
        <span className="au-auth-grid" />
      </div>
      <AuthToolbar />
      <section className="nx-auth-story au-auth-story">
        <div className="au-auth-logo">
          <AnimatedMark size={64} mode="reveal" />
          <span className="au-auth-logo-text">
            <BrandWordmark className="au-auth-word" />
            <span className="au-auth-by">by Sampledge</span>
          </span>
        </div>
        <h2 className="au-auth-hero">
          <span className="au-word w1">Write.</span> <span className="au-word w2">Run.</span> <span className="au-word w3">Ship.</span>
        </h2>
        <p className="au-auth-lead">
          The survey platform for market research teams: <RotatingLine />
          <span className="sr-only">AI survey programming, QA, security checks, fieldwork, analysis and exports.</span>
        </p>
        <div className="au-auth-scene" aria-hidden="true">
          <Scene3D kind="auth" size={420} />
        </div>
        <ol className="au-auth-steps">
          {STORY.map(({ icon: Icon, word, text }, i) => (
            <li key={word} style={{ ['--i' as string]: i }}>
              <span className="au-step-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span>
                <strong>{word}</strong>
                <span className="muted small">{text}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="au-auth-foot muted small">
          <Rocket size={14} aria-hidden /> One workspace from the first question to the final report.
        </p>
        {/* Kunal 2027-01-02: the film and the public website, one click from every signed-out page. */}
        <div className="au-auth-film">
          <FilmButton className="au-auth-film-btn">
            <Play size={15} aria-hidden /> Watch the 30-second film
          </FilmButton>
          <a className="au-auth-film-btn" href="/why-sampcode">
            <Globe2 size={15} aria-hidden /> Why SampCode?
          </a>
        </div>
      </section>
      <section className="nx-auth-form au-auth-form">{children}</section>
    </main>
  );
}

/** The SampCode mark and name at the top of each signed-out form card. */
export function AuthBrand() {
  return (
    <div className="nx-auth-brand au-auth-brand">
      <AnimatedMark size={36} mode="still" ring={false} />
      <BrandWordmark />
    </div>
  );
}
