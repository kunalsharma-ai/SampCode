'use client';
/**
 * Greetings (ADR 0095): the three ways a greeting appears.
 *
 *   GreetingStage   full screen, right after signing in (about 5 seconds; Skip, Escape or Enter end it). Takes the
 *                   focus to its Skip button and gives it back when it closes.
 *   GreetingCard    a small card in the bottom corner on ordinary pages. Never takes the focus, announced politely
 *                   to screen readers, closes by itself after a few seconds (paused while pointed at or focused).
 *   GreetingRibbon  an inline strip inside a page (survey created / launched): pushes content down, covers nothing.
 *
 * Loaded on demand (next/dynamic) only when a greeting is due, with its stylesheet, so pages pay nothing otherwise.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { BrandWordmark } from '@/components/neon/Brand';
import type { Greeting } from '@/lib/greetings/types';
import { GreetingVisual } from './GreetingVisual';
import './greetings.css';

function GreetingLines({ lines, compact }: { lines: string[]; compact?: boolean }) {
  return (
    <div className={`gs-lines${compact ? ' compact' : ''}`} data-testid="greeting-lines">
      {lines.map((l, i) => (
        <p key={i} style={{ ['--i' as string]: i }}>
          <b aria-hidden="true">✓</b> {l}
        </p>
      ))}
    </div>
  );
}

function Badge({ badge }: { badge: NonNullable<Greeting['badge']> }) {
  return (
    <div className="gs-badge" data-testid="greeting-badge">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient id="gs-badge-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fde68a" />
            <stop offset=".5" stopColor="#f59e0b" />
            <stop offset="1" stopColor="#b45309" />
          </linearGradient>
        </defs>
        <polygon
          points="50,4 61,14 76,12 80,27 93,35 88,50 93,65 80,73 76,88 61,86 50,96 39,86 24,88 20,73 7,65 12,50 7,35 20,27 24,12 39,14"
          fill="url(#gs-badge-g)"
        />
        <circle cx="50" cy="50" r="32" fill="rgb(0 0 0 / 0.18)" />
      </svg>
      <span className="gs-badge-value">{badge.value}</span>
      <span className="gs-badge-label">{badge.label}</span>
    </div>
  );
}

function Action({ g, onAct, className }: { g: Greeting; onAct: (g: Greeting) => void; className: string }) {
  if (!g.action) return null;
  if (g.action.href)
    return (
      <Link href={g.action.href} className={className} onClick={() => onAct(g)} data-testid="greeting-action">
        {g.action.label}
      </Link>
    );
  return (
    <button type="button" className={className} onClick={() => onAct(g)} data-testid="greeting-action">
      {g.action.label}
    </button>
  );
}

/** Seconds on screen: longer when there is something to read or click. */
function stageMs(g: Greeting) {
  if (g.action || g.lines?.length) return 7000;
  if (g.category === 'achievement' || g.category === 'occasion') return 6000;
  return 5200;
}

export function GreetingStage({
  greeting: g,
  calm,
  onDone,
  onAct,
}: {
  greeting: Greeting;
  calm: boolean;
  onDone: () => void;
  onAct: (g: Greeting) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const skipRef = useRef<HTMLButtonElement>(null);
  const ms = calm ? (g.action ? 4500 : 1800) : stageMs(g);
  const finish = useCallback(() => {
    setLeaving(true);
    setTimeout(onDone, calm ? 150 : 650);
  }, [calm, onDone]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    skipRef.current?.focus({ preventScroll: true });
    const t = setTimeout(finish, ms);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || (e.key === 'Enter' && document.activeElement === skipRef.current)) {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      if (before && before !== document.body && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [finish, ms]);

  const name = g.title;
  return (
    <div
      className={`au-intro gs-stage gs-${g.style} gs-cat-${g.category}${calm ? ' calm' : ''}${leaving ? ' leaving' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="gs-stage-title"
      aria-describedby="gs-stage-sub"
      data-testid="welcome-intro"
      data-category={g.category}
      data-style={g.style}
      style={{ ['--gs-ms' as string]: `${ms}ms` }}
    >
      <GreetingVisual style={g.style} part={g.part} theme={g.theme} />
      <div className="au-intro-stage gs-stage-body">
        <div className="au-intro-mark gs-mark">
          {g.badge ? <Badge badge={g.badge} /> : <AnimatedMark size={calm ? 92 : 124} mode={calm ? 'still' : g.logo} />}
        </div>
        <div className="au-intro-brand">
          <BrandWordmark />
        </div>
        <p className="au-intro-when">{g.eyebrow}</p>
        <h1 className="au-intro-title gs-title" id="gs-stage-title">
          {name}
        </h1>
        {g.subtitle ? (
          <p className="au-intro-msg gs-sub" id="gs-stage-sub">
            {g.subtitle}
          </p>
        ) : (
          <p className="au-intro-words" id="gs-stage-sub" aria-label="Write. Run. Ship.">
            <span>Write.</span>
            <span>Run.</span>
            <span>Ship.</span>
          </p>
        )}
        {g.lines?.length ? <GreetingLines lines={g.lines} /> : null}
        <Action g={g} onAct={(x) => (onAct(x), finish())} className="gs-stage-action" />
      </div>
      <button ref={skipRef} type="button" className="au-intro-skip" onClick={finish} data-testid="intro-skip">
        {g.category === 'login' ? 'Skip intro' : 'Continue'}
      </button>
      <span className="au-intro-progress gs-progress" aria-hidden="true" />
    </div>
  );
}

const CARD_MS = 8000;

export function GreetingCard({
  greeting: g,
  calm,
  onDone,
  onAct,
}: {
  greeting: Greeting;
  calm: boolean;
  onDone: () => void;
  onAct: (g: Greeting) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const ms = g.action || g.lines?.length ? CARD_MS + 3000 : CARD_MS;
  const finish = useCallback(() => {
    setLeaving(true);
    setTimeout(onDone, calm ? 120 : 420);
  }, [calm, onDone]);

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(finish, ms);
    return () => clearTimeout(t);
  }, [paused, finish, ms]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) finish();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finish]);

  return (
    <aside
      className={`gs-card gs-${g.style} gs-cat-${g.category}${calm ? ' calm' : ''}${leaving ? ' leaving' : ''}${paused ? ' paused' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Greeting"
      data-testid="greeting-card"
      data-category={g.category}
      data-style={g.style}
      style={{ ['--gs-ms' as string]: `${ms}ms` }}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <GreetingVisual style={g.style} part={g.part} theme={g.theme} />
      <div className="gs-card-body">
        <div className="gs-card-mark">
          {g.badge ? <Badge badge={g.badge} /> : <AnimatedMark size={44} mode={calm ? 'still' : g.logo} ring={!calm} />}
        </div>
        <div className="gs-card-text">
          <p className="gs-card-eyebrow">{g.eyebrow}</p>
          <p className="gs-card-title">{g.title}</p>
          {g.subtitle ? <p className="gs-card-sub">{g.subtitle}</p> : null}
          {g.lines?.length ? <GreetingLines lines={g.lines} compact /> : null}
          <Action g={g} onAct={(x) => (onAct(x), finish())} className="gs-card-action" />
        </div>
      </div>
      <button type="button" className="gs-close" onClick={finish} aria-label="Close greeting" data-testid="greeting-close">
        <X size={16} aria-hidden="true" />
      </button>
      <span className="gs-card-progress" aria-hidden="true" />
    </aside>
  );
}

export function GreetingRibbon({
  greeting: g,
  calm,
  onDone,
  extra,
}: {
  greeting: Greeting;
  calm: boolean;
  onDone: () => void;
  extra?: ReactNode;
}) {
  const [leaving, setLeaving] = useState(false);
  const finish = useCallback(() => {
    setLeaving(true);
    setTimeout(onDone, calm ? 100 : 380);
  }, [calm, onDone]);
  useEffect(() => {
    const t = setTimeout(finish, 12_000);
    return () => clearTimeout(t);
  }, [finish]);
  return (
    <div
      className={`gs-ribbon gs-${g.style} gs-cat-${g.category}${calm ? ' calm' : ''}${leaving ? ' leaving' : ''}`}
      role="status"
      aria-live="polite"
      data-testid="greeting-ribbon"
      data-category={g.category}
    >
      <GreetingVisual style={g.style} part={g.part} theme={g.theme} />
      <div className="gs-ribbon-body">
        <AnimatedMark size={34} mode={calm ? 'still' : g.logo} ring={false} />
        <p className="gs-ribbon-text">
          <strong>{g.title}</strong>
          {g.subtitle ? <span> {g.subtitle}</span> : null}
        </p>
        {extra}
        <button type="button" className="gs-close" onClick={finish} aria-label="Close message" data-testid="greeting-ribbon-close">
          <X size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
