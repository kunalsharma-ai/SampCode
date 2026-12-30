'use client';

import { Info, Lightbulb, MapPin, Target, Wrench } from 'lucide-react';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { HELP, type HelpEntry, type HelpKey } from '@/lib/help';

/**
 * The small neon "i" next to a feature, page section, tab or question type. Hovering (mouse) shows a
 * preview; clicking or tapping pins it open. The card explains, in plain language, what the feature is
 * for, how to use it and where or when to use it. All text lives in `lib/help.ts`.
 *
 *   <h2>Quotas <InfoTip k="section.quotas" /></h2>
 *
 * The button's accessible name is just "Help" (plus the topic as its description), so it never
 * changes how tests or screen readers find the heading or button it sits next to. The card is
 * rendered in a portal with fixed positioning, so panels with `overflow: hidden` never clip it.
 * Escape, a click outside or the close of the page closes it; focus goes back to the button.
 *
 * `demo` adds a live demo beside the text (question types: how the type looks to respondents). It is
 * only built while the card is open. The card always stays inside the screen: it opens below or above
 * the icon, whichever fits, and scrolls inside itself when the screen is too short. Clicking or
 * tapping inside a hover card pins it, so the demo can be tried without it closing.
 */
export function InfoTip({
  k,
  entry: custom,
  label,
  size = 15,
  demo,
  trigger,
  intro,
}: {
  k?: HelpKey;
  /** Text to show instead of a `lib/help.ts` entry (e.g. a question library type's description). */
  entry?: HelpEntry;
  /** Visible text after the icon. */ label?: string;
  size?: number;
  /** Extra text at the top of the card, above "What it is for" (a page header's description). */
  intro?: ReactNode;
  /** A live demo shown next to the text (built only while open). */
  demo?: () => ReactNode;
  /**
   * Use this button instead of the "i" (Kunal, 2026-12-16: the question type cards of the "New question"
   * picker). Resting the mouse on it shows the card; clicking it does its own action.
   */
  trigger?: {
    className?: string;
    ariaLabel: string;
    onClick: () => void;
    children: ReactNode;
    testId?: string;
    /** false: resting the mouse on it shows nothing (the picker's "Preview on hover" switch is off). */
    hover?: boolean;
  };
}) {
  const entry = custom ?? (k ? HELP[k] : undefined);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [open, setOpen] = useState<false | 'hover' | 'pinned'>(false);

  const body = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean; maxHeight: number } | null>(null);
  const wide = !!demo;

  const place = useCallback(() => {
    const b = btn.current?.getBoundingClientRect();
    if (!b) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 10;
    const edge = 8;
    const w = Math.min(wide ? 780 : 360, vw - 24);
    const cap = wide ? vh - 2 * edge : Math.min(vh * 0.7, 520);
    const h = Math.min(card.current?.scrollHeight ?? 260, cap);
    const left = Math.max(12, Math.min(b.left + b.width / 2 - w / 2, vw - w - 12));
    const below = vh - b.bottom - gap - edge;
    const above = b.top - gap - edge;
    if (h <= below) setPos({ top: b.bottom + gap, left, above: false, maxHeight: below });
    else if (h <= above) setPos({ top: b.top - gap - h, left, above: true, maxHeight: above });
    else if (Math.max(below, above) >= 320) {
      // Neither side fits the whole card: use the roomier side and scroll inside the card.
      if (below >= above) setPos({ top: b.bottom + gap, left, above: false, maxHeight: below });
      else setPos({ top: edge, left, above: true, maxHeight: above });
    } else {
      // A very short screen: cover the icon rather than leave the screen.
      setPos({ top: Math.max(edge, vh - edge - h), left, above: false, maxHeight: vh - 2 * edge });
    }
  }, [wide]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // The demo changes size as it is used (next page, errors): keep the card on the screen.
  useEffect(() => {
    if (!open || !body.current || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => place());
    ro.observe(body.current);
    return () => ro.disconnect();
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // A hover timer still running (the mouse rests on the button) would open the card again.
        clearTimeout(hoverTimer.current);
        setOpen(false);
        btn.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btn.current?.contains(t) && !card.current?.contains(t)) {
        clearTimeout(hoverTimer.current);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  if (!entry) return null;

  const hoverIn = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(hoverTimer.current);
    // On a big trigger (a whole card) wait a little longer, so moving the mouse across cards does not flash cards.
    hoverTimer.current = setTimeout(() => setOpen((o) => o || 'hover'), trigger ? 400 : 180);
  };
  const hoverOut = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setOpen((o) => (o === 'hover' ? false : o)), 220);
  };

  return (
    <>
      {trigger ? (
        <button
          ref={btn}
          type="button"
          className={trigger.className}
          aria-label={trigger.ariaLabel}
          aria-description={trigger.hover === false ? undefined : `Rest the mouse here to see what ${entry.title} is, with a live demo`}
          aria-expanded={trigger.hover === false ? undefined : !!open}
          aria-controls={open ? id : undefined}
          data-testid={trigger.testId}
          onClick={() => {
            clearTimeout(hoverTimer.current);
            setOpen(false);
            trigger.onClick();
          }}
          onPointerEnter={trigger.hover === false ? undefined : hoverIn}
          onPointerLeave={trigger.hover === false ? undefined : hoverOut}
        >
          {trigger.children}
        </button>
      ) : (
        <button
          ref={btn}
          type="button"
          className={`nx-info${label ? ' with-label' : ''}`}
          aria-label={label ? undefined : 'Help'}
          aria-description={`About ${entry.title}`}
          aria-expanded={!!open}
          aria-controls={open ? id : undefined}
          data-help={k ?? 'custom'}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            // The click decides; a pending hover open must not reopen a card the click closed.
            clearTimeout(hoverTimer.current);
            setOpen((o) => (o === 'pinned' ? false : 'pinned'));
          }}
          onPointerEnter={hoverIn}
          onPointerLeave={hoverOut}
        >
          <Info size={size} aria-hidden="true" />
          {label ? <span>{label}</span> : null}
        </button>
      )}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={card}
              id={id}
              role="dialog"
              aria-modal="false"
              aria-labelledby={`${id}-t`}
              className={`nx-info-card${pos?.above ? ' above' : ''}${wide ? ' with-demo' : ''}`}
              style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, maxHeight: pos?.maxHeight }}
              onPointerEnter={hoverIn}
              onPointerLeave={hoverOut}
              onPointerDown={() => setOpen((o) => (o === 'hover' ? 'pinned' : o))}
            >
              <div className="nx-info-body" ref={body}>
                <div className="nx-info-title" id={`${id}-t`}>
                  <span className="nx-info-badge" aria-hidden="true">
                    <Info size={14} />
                  </span>
                  {entry.title}
                </div>
                <div className="nx-info-split">
                  <div className="nx-info-text">
                    {intro ? (
                      <p className="nx-info-intro" data-testid="help-intro">
                        {intro}
                      </p>
                    ) : null}
                    <div className="nx-info-row">
                      <Target size={14} aria-hidden="true" />
                      <div>
                        <strong>What it is for</strong>
                        <p>{entry.what}</p>
                      </div>
                    </div>
                    <div className="nx-info-row">
                      <Wrench size={14} aria-hidden="true" />
                      <div>
                        <strong>How to use it</strong>
                        {entry.how.length === 1 ? (
                          <p>{entry.how[0]}</p>
                        ) : (
                          <ol>
                            {entry.how.map((s) => (
                              <li key={s}>{s}</li>
                            ))}
                          </ol>
                        )}
                      </div>
                    </div>
                    <div className="nx-info-row">
                      <MapPin size={14} aria-hidden="true" />
                      <div>
                        <strong>Where and when to use it</strong>
                        <p>{entry.where}</p>
                      </div>
                    </div>
                    {entry.tip ? (
                      <div className="nx-info-row tip">
                        <Lightbulb size={14} aria-hidden="true" />
                        <p>{entry.tip}</p>
                      </div>
                    ) : null}
                  </div>
                  {demo ? <div className="nx-info-demo">{demo()}</div> : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
