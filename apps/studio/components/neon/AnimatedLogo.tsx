/**
 * 2026-12-31 redesign: the animated SampCode mark. The same two interlocking chevrons and white core as
 * public/brand/sampcode-icon.svg, drawn inline so each part can move: the chevrons glide together, the core
 * lights up and an aurora ring turns around them. Motion is CSS (aurora.css `.au-mark*`) and stops when the
 * Animation setting is off or the device asks for reduced motion.
 *
 *   reveal  plays once (sign-in page, welcome animation)
 *   loop    keeps breathing (full-screen loading)
 *   still   no movement (small places)
 *
 * Greeting variants (ADR 0095; their CSS is in components/greetings/greetings.css, loaded with the greetings):
 *   orbit   the ring keeps circling (daily greeting, plan)
 *   pulse   a heartbeat glow (milestones)
 *   burst   the chevrons fly apart and snap together (occasions, launches)
 *   trace   the outline is drawn, then filled (welcome back, first visit, new survey)
 */
import { useId } from 'react';
import { BrandWordmark } from './Brand';

export function AnimatedMark({
  size = 64,
  mode = 'reveal',
  ring = true,
  className,
}: {
  size?: number;
  mode?: 'reveal' | 'loop' | 'still' | 'orbit' | 'pulse' | 'burst' | 'trace';
  ring?: boolean;
  className?: string;
}) {
  const id = `m${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <svg
      className={`au-mark au-mark-${mode}${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="-14 -14 92 92"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22D3EE" />
          <stop offset="1" stopColor="#6366F1" />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6366F1" />
          <stop offset="1" stopColor="#A855F7" />
        </linearGradient>
        <linearGradient id={`${id}h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".55" />
          <stop offset=".55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--q-accent-3, #22d3ee)" />
          <stop offset=".5" stopColor="var(--q-accent, #6366f1)" />
          <stop offset="1" stopColor="var(--q-accent-2, #a855f7)" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop offset="0" stopColor="#a5b4fc" stopOpacity=".7" />
          <stop offset="1" stopColor="#6366f1" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle className="au-mark-glow" cx="32" cy="32" r="40" fill={`url(#${id}g)`} />
      {ring ? (
        <circle
          className="au-mark-ring"
          cx="32"
          cy="32"
          r="38"
          fill="none"
          stroke={`url(#${id}r)`}
          strokeWidth="2.4"
          strokeLinecap="round"
          pathLength="100"
        />
      ) : null}
      <g className="au-mark-l">
        <polygon points="26,8 6,32 26,56 38,56 18,32 38,8" fill={`url(#${id}a)`} />
        <polygon points="26,8 6,32 26,56 38,56 18,32 38,8" fill={`url(#${id}h)`} />
      </g>
      <g className="au-mark-r">
        <polygon points="38,8 58,32 38,56 26,56 46,32 26,8" fill={`url(#${id}b)`} opacity=".82" />
        <polygon points="38,8 58,32 38,56 26,56 46,32 26,8" fill={`url(#${id}h)`} opacity=".6" />
      </g>
      <polygon className="au-mark-core" points="32,25 39,32 32,39 25,32" fill="#fff" />
    </svg>
  );
}

/**
 * Full-screen loading: only where the whole page is genuinely waiting (first load of a route). Small
 * waits keep their skeletons and spinners.
 */
export function BrandLoader({ label = 'Loading SampCode' }: { label?: string }) {
  return (
    <div className="au-loader" role="status" aria-live="polite" data-testid="brand-loader">
      <AnimatedMark size={96} mode="loop" />
      <BrandWordmark className="au-loader-word" />
      <span className="au-loader-bar" aria-hidden="true" />
      <span className="sr-only">{label}…</span>
    </div>
  );
}
