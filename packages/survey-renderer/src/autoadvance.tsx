/**
 * Auto-advance (ADR 0103): after a respondent picks an answer, move on without pressing Next, but only when
 * that is safe. Eligible questions: single choice shown as a list or cards, and rating / NPS scales. Never
 * multiple choice, grids, ranking, text, dropdowns (arrow keys change a select) or anything else that needs
 * more than one action. The host still saves through its normal Next path, so validation, logic and
 * double-submit guards stay the same.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnswerValue, Answers } from '@zapx/survey-schema';
import { visibleOnPage, type DisplayQuestion } from './index';

export interface AutoAdvanceSettings {
  enabled: boolean;
  delayMs: number;
}

/** Question types that may move on by themselves once answered. */
export function autoAdvanceEligible(q: DisplayQuestion): boolean {
  if (q.type === 'single') return !q.display || q.display === 'list' || q.display === 'cards';
  if (q.type === 'scale') return true;
  return false;
}

const blank = (v: AnswerValue | undefined) =>
  v === undefined ||
  v === null ||
  v === '' ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

/**
 * Whether picking an answer to `changedId` completes what is on screen: the changed question is eligible and
 * every question in view (the whole page, or the one-at-a-time step) is eligible and answered. Info blocks
 * don't count. Any other question type in view keeps the Next button in charge.
 */
export function readyToAutoAdvance(
  questions: DisplayQuestion[],
  answers: Answers,
  context: Answers,
  changedId: string,
  focusIndex?: number,
): boolean {
  const all = visibleOnPage(questions, answers, context);
  const inView = focusIndex === undefined ? all : all.slice(Math.min(focusIndex, all.length - 1), Math.min(focusIndex, all.length - 1) + 1);
  const asked = inView.filter((q) => q.type !== 'info');
  const changed = asked.find((q) => q.id === changedId);
  if (!changed || !autoAdvanceEligible(changed)) return false;
  return asked.every((q) => autoAdvanceEligible(q) && !blank(answers[q.id]));
}

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Timer + guards for auto-advance. `request()` after an answer change starts (or restarts) the pause;
 * a change made with the arrow keys (moving through a radio group) never starts it, so keyboard users can
 * look around and press Enter or Next themselves. `cancel()` stops it (Stay here, Back, a new page).
 * `resetKey` changes with the page / step and cancels any pending move.
 */
export function useAutoAdvance(settings: AutoAdvanceSettings | undefined, onAdvance: () => void, resetKey: unknown) {
  const [pending, setPending] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrowAt = useRef(0);
  const advance = useRef(onAdvance);
  advance.current = onAdvance;

  const cancel = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setPending(false);
  }, []);

  useEffect(() => cancel, [cancel]);
  useEffect(() => cancel(), [resetKey, cancel]);

  const request = useCallback(
    (ready: boolean) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!settings?.enabled || !ready || Date.now() - arrowAt.current < 400) {
        setPending(false);
        return;
      }
      setPending(true);
      timer.current = setTimeout(
        () => {
          timer.current = null;
          setPending(false);
          advance.current();
        },
        Math.max(200, Math.min(3000, settings.delayMs)),
      );
    },
    [settings?.enabled, settings?.delayMs],
  );

  /** Put on the form: notes arrow-key moves so they don't auto-advance. */
  const onKeyDown = useCallback((e: { key: string }) => {
    if (ARROWS.has(e.key)) arrowAt.current = Date.now();
  }, []);

  return { pending, request, cancel, onKeyDown, delayMs: settings?.delayMs ?? 700 };
}

/** The quiet note shown while waiting, with a Stay here button. Screen readers hear it politely. */
export function AutoAdvanceNote({
  pending,
  delayMs,
  text,
  stay,
  onStay,
}: {
  pending: boolean;
  delayMs: number;
  text: string;
  stay: string;
  onStay: () => void;
}) {
  return (
    <div className="zx-auto-note" role="status" aria-live="polite" data-testid="auto-advance-note">
      <style>{AUTO_ADVANCE_CSS}</style>
      {pending ? (
        <>
          <span className="zx-auto-bar" style={{ animationDuration: `${delayMs}ms` }} aria-hidden="true" />
          <span className="zx-auto-text">{text}</span>
          <button type="button" className="zx-auto-stay" onClick={onStay} data-testid="auto-advance-stay">
            {stay}
          </button>
        </>
      ) : null}
    </div>
  );
}

export const AUTO_ADVANCE_CSS = `
.zx-auto-note{min-height:1.75rem;display:flex;align-items:center;gap:.6rem;flex-wrap:wrap;font-size:.875rem;color:var(--zx-muted,#5b6475);margin-top:.5rem}
.zx-auto-bar{position:relative;display:inline-block;width:56px;height:4px;border-radius:999px;background:color-mix(in srgb,var(--zx-accent,#3f5bd8) 18%,transparent);overflow:hidden;flex:none}
.zx-auto-bar::after{content:"";position:absolute;inset:0;background:var(--zx-accent,#3f5bd8);transform-origin:left;animation:zx-auto-fill linear forwards;animation-duration:inherit}
.zx-auto-stay{background:none;border:0;padding:.25rem .4rem;font:inherit;color:var(--zx-accent,#3f5bd8);text-decoration:underline;cursor:pointer;border-radius:6px}
.zx-auto-stay:focus-visible{outline:2px solid var(--zx-accent,#3f5bd8);outline-offset:2px}
@keyframes zx-auto-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media (prefers-reduced-motion:reduce){.zx-auto-bar::after{animation:none;transform:scaleX(1);opacity:.6}}
`;
