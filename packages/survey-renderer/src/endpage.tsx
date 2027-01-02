/**
 * The interactive end page a respondent sees when the survey ends (ADR 0060): one look per outcome
 * (complete, terminate, over quota, security and the rest), a countdown ring before the redirect, and
 * "Continue now" / "Stay on this page" buttons. When no end link is set the server sends the Sampledge
 * site as the redirect, with a five-second countdown.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { BrandedEndFoot, BrandedEndTop, useExperience } from './experience';

export type EndStatus =
  'complete' | 'terminate' | 'quota_full' | 'quality_fail' | 'security_reject' | 'duplicate' | 'partial' | 'technical_error';

export interface EndPageText {
  title: string;
  /** Countdown line with {site} and {n}, e.g. "Taking you to {site} in {n} s". */
  redirecting: string;
  continueLabel: string;
  stayLabel: string;
  paused: string;
}

export const DEFAULT_END_TEXT: EndPageText = {
  title: '',
  redirecting: 'Taking you to {site} in {n} s',
  continueLabel: 'Continue now',
  stayLabel: 'Stay on this page',
  paused: 'Redirect paused.',
};

type Tone = 'success' | 'warning' | 'quota' | 'security' | 'neutral' | 'error';

const TONE: Record<EndStatus, Tone> = {
  complete: 'success',
  terminate: 'warning',
  quota_full: 'quota',
  quality_fail: 'neutral',
  security_reject: 'security',
  duplicate: 'security',
  partial: 'neutral',
  technical_error: 'error',
};

/** Short status names for the chip (the code a vendor or tester sees in reports). */
const CHIP: Record<EndStatus, string> = {
  complete: 'Complete',
  terminate: 'Terminate',
  quota_full: 'Over quota',
  quality_fail: 'Quality',
  security_reject: 'Security',
  duplicate: 'Duplicate',
  partial: 'Expired',
  technical_error: 'Error',
};

function asStatus(s: string): EndStatus {
  return (s in TONE ? s : 'terminate') as EndStatus;
}

/** The host to show in the countdown line ("www.sampledge.com"), never the query string with the UID. */
export function displayHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function Icon({ status }: { status: EndStatus }) {
  const common = {
    className: 'zx-end-glyph',
    viewBox: '0 0 48 48',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 3.5,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
  switch (status) {
    case 'complete':
      return (
        <svg {...common}>
          <path className="zx-end-draw" pathLength={1} d="M13 25l7.5 7.5L35 17" />
        </svg>
      );
    case 'terminate':
      // An open hand: "thank you, that is all".
      return (
        <svg {...common}>
          <path
            className="zx-end-draw"
            pathLength={1}
            d="M17 25V13.5a2.5 2.5 0 0 1 5 0V23m0-11.5a2.5 2.5 0 0 1 5 0V23m0-9a2.5 2.5 0 0 1 5 0v10m0-5.5a2.5 2.5 0 0 1 5 0V29c0 6.6-5.4 12-12 12h-1.6a11 11 0 0 1-8.7-4.3l-5.5-7.1a2.6 2.6 0 0 1 3.9-3.4L17 29"
          />
        </svg>
      );
    case 'quota_full':
      // A gauge at its maximum.
      return (
        <svg {...common}>
          <path className="zx-end-draw" pathLength={1} d="M9 33a15 15 0 1 1 30 0" />
          <path className="zx-end-draw zx-end-draw-late" pathLength={1} d="M24 33l10-9" />
          <circle cx="24" cy="33" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'security_reject':
    case 'duplicate':
    case 'quality_fail':
      // A shield: the quality or security checks ended the survey.
      return (
        <svg {...common}>
          <path className="zx-end-draw" pathLength={1} d="M24 7l14 5v10c0 9.5-5.9 16.4-14 19-8.1-2.6-14-9.5-14-19V12z" />
          {status === 'duplicate' ? (
            <path className="zx-end-draw zx-end-draw-late" pathLength={1} d="M19 25a5 5 0 0 1 9-3m1 4a5 5 0 0 1-9 3m8-9v3h-3m-5 9v-3h3" />
          ) : (
            <>
              <path className="zx-end-draw zx-end-draw-late" pathLength={1} d="M24 17v9" />
              <circle cx="24" cy="31.5" r="2" fill="currentColor" stroke="none" />
            </>
          )}
        </svg>
      );
    case 'partial':
      return (
        <svg {...common}>
          <circle className="zx-end-draw" pathLength={1} cx="24" cy="24" r="15" />
          <path className="zx-end-draw zx-end-draw-late" pathLength={1} d="M24 15v9l6 4" />
        </svg>
      );
    case 'technical_error':
      return (
        <svg {...common}>
          <path className="zx-end-draw" pathLength={1} d="M24 8L41 38H7z" />
          <path className="zx-end-draw zx-end-draw-late" pathLength={1} d="M24 19v9" />
          <circle cx="24" cy="33" r="2" fill="currentColor" stroke="none" />
        </svg>
      );
  }
}

/** A short burst of confetti for completes (CSS only; hidden for people who ask for reduced motion). */
function Confetti() {
  const pieces = Array.from({ length: 22 }, (_, i) => i);
  return (
    <div className="zx-end-confetti" aria-hidden="true">
      {pieces.map((i) => (
        <span
          key={i}
          style={{
            ['--i' as string]: i,
            ['--a' as string]: `${(i * 360) / pieces.length}deg`,
            ['--d' as string]: `${-70 - (i % 3) * 22}px`,
            ['--t' as string]: `${300 + ((i * 7) % 5) * 30}ms`,
          }}
        />
      ))}
    </div>
  );
}

export function SurveyEndPage({
  status: rawStatus,
  title,
  message,
  redirectUrl,
  delaySeconds,
  text = DEFAULT_END_TEXT,
  onRedirect = (url) => window.location.replace(url),
  body,
  link,
  style,
}: {
  status: string;
  title?: string;
  message: string;
  redirectUrl: string | null;
  delaySeconds: number;
  text?: EndPageText;
  onRedirect?: (url: string) => void;
  /** Thank you page (issue #264): designed content shown in place of the message. */
  body?: ReactNode;
  /** Thank you page button to a web page (opens in a new tab, so the end link still runs). */
  link?: { label: string; url: string };
  /** Thank you page background. */
  style?: CSSProperties;
}) {
  const status = asStatus(rawStatus);
  const experience = useExperience();
  const total = redirectUrl ? Math.max(0, Math.round(delaySeconds)) : 0;
  const [left, setLeft] = useState(total);
  const [paused, setPaused] = useState(false);
  const gone = useRef(false);

  const go = () => {
    if (!redirectUrl || gone.current) return;
    gone.current = true;
    onRedirect(redirectUrl);
  };

  useEffect(() => {
    setLeft(total);
    setPaused(false);
    gone.current = false;
  }, [redirectUrl, total]);

  useEffect(() => {
    if (!redirectUrl || paused) return;
    if (left <= 0) {
      go();
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
    // go() reads only refs and props that are already dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, paused, redirectUrl]);

  const tone = TONE[status];
  const site = redirectUrl ? displayHost(redirectUrl) : '';
  const fraction = total > 0 ? left / total : 0;
  const R = 20;
  const C = 2 * Math.PI * R;

  return (
    <section
      className={`zx-end${style ? ' zx-page-bg' : ''}`}
      style={style}
      data-tone={tone}
      data-status={status}
      data-testid="survey-end"
      aria-labelledby="zx-end-title"
    >
      {experience ? <BrandedEndTop e={experience} /> : null}
      <div className="zx-end-hero">
        <div className="zx-end-badge">
          <span className="zx-end-pulse" aria-hidden="true" />
          <span className="zx-end-pulse zx-end-pulse-2" aria-hidden="true" />
          <Icon status={status} />
          {status === 'complete' ? <Confetti /> : null}
        </div>
      </div>
      <span className="zx-end-chip" data-testid="survey-end-status">
        {CHIP[status]}
      </span>
      <h1 className="zx-end-title" id="zx-end-title">
        {title || CHIP[status]}
      </h1>
      {body ? <div className="zx-end-body">{body}</div> : <p className="zx-end-message">{message}</p>}
      {link ? (
        <a className="zx-button zx-end-link" href={link.url} target="_blank" rel="noopener noreferrer" data-testid="survey-thanks-link">
          {link.label}
        </a>
      ) : null}
      {redirectUrl ? (
        <div className="zx-end-redirect" data-testid="survey-end-redirect">
          <div className="zx-end-timer" role="timer" aria-live="off">
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <circle className="zx-end-track" cx="24" cy="24" r={R} />
              <circle className="zx-end-progress" cx="24" cy="24" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - fraction)} />
            </svg>
            <span data-testid="survey-end-seconds">{paused ? '❚❚' : left}</span>
          </div>
          <p className="zx-end-countdown" aria-live="polite">
            {paused ? text.paused : text.redirecting.replace('{site}', site).replace('{n}', String(left))}
          </p>
          <div className="zx-end-actions">
            <button type="button" className="zx-button zx-end-go" onClick={go} data-testid="survey-end-continue">
              {text.continueLabel}
            </button>
            {!paused ? (
              <button type="button" className="zx-end-stay" onClick={() => setPaused(true)} data-testid="survey-end-stay">
                {text.stayLabel}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {experience ? <BrandedEndFoot e={experience} /> : null}
    </section>
  );
}

export const ENDPAGE_CSS = `
.zx-end{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;padding:8px 4px 4px;--zx-tone:#16a34a;}
.zx-end[data-tone=warning]{--zx-tone:#d97706;}
.zx-end[data-tone=quota]{--zx-tone:#7c3aed;}
.zx-end[data-tone=security]{--zx-tone:#dc2626;}
.zx-end[data-tone=neutral]{--zx-tone:#64748b;}
.zx-end[data-tone=error]{--zx-tone:#ea580c;}
.zx-end-hero{position:relative;padding:18px 0 14px;}
.zx-end-badge{position:relative;width:96px;height:96px;border-radius:50%;display:grid;place-items:center;color:var(--zx-tone);
  background:color-mix(in srgb,var(--zx-tone) 14%,var(--zx-card,#fff));box-shadow:0 0 0 1px color-mix(in srgb,var(--zx-tone) 30%,transparent),0 18px 40px -18px var(--zx-tone);
  animation:zx-end-pop .55s cubic-bezier(.2,1.4,.4,1) both;}
.zx-end-glyph{width:60px;height:60px;position:relative;z-index:1;}
.zx-end-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:zx-end-draw .6s .25s ease forwards;}
.zx-end-draw-late{animation-delay:.7s;}
.zx-end-pulse{position:absolute;inset:0;border-radius:50%;border:2px solid var(--zx-tone);opacity:0;animation:zx-end-pulse 2.4s .5s ease-out infinite;}
.zx-end-pulse-2{animation-delay:1.7s;}
.zx-end-confetti{position:absolute;left:50%;top:50%;width:0;height:0;}
.zx-end-confetti span{position:absolute;width:8px;height:12px;border-radius:2px;opacity:0;
  background:hsl(calc(var(--i) * 47) 85% 55%);transform:rotate(var(--a)) translateY(0);animation:zx-end-confetti 1.2s var(--t) cubic-bezier(.15,.7,.3,1) forwards;}
.zx-end-chip{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:999px;font-size:.78rem;font-weight:700;letter-spacing:.04em;text-transform:uppercase;
  color:var(--zx-tone);background:color-mix(in srgb,var(--zx-tone) 12%,transparent);}
.zx-end-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor;}
.zx-end-title{font-size:1.6rem;font-weight:750;line-height:1.2;margin:2px 0 0;color:var(--zx-text);animation:zx-end-rise .5s .2s ease both;}
.zx-end-message{color:var(--zx-muted);margin:0;max-width:46ch;white-space:pre-line;animation:zx-end-rise .5s .3s ease both;}
.zx-end-body{max-width:60ch;width:100%;text-align:left;animation:zx-end-rise .5s .3s ease both;}
.zx-end-link{display:inline-flex;align-items:center;justify-content:center;text-decoration:none;margin-top:4px;}
.zx-end-redirect{margin-top:14px;padding:16px;border-radius:var(--zx-radius,12px);width:100%;max-width:420px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:10px;
  background:color-mix(in srgb,var(--zx-tone) 6%,var(--zx-card,#fff));border:1px solid color-mix(in srgb,var(--zx-tone) 22%,var(--zx-border,#d9deea));animation:zx-end-rise .5s .45s ease both;}
.zx-end-timer{position:relative;width:56px;height:56px;}
.zx-end-timer svg{width:100%;height:100%;transform:rotate(-90deg);}
.zx-end-track{fill:none;stroke:color-mix(in srgb,var(--zx-tone) 18%,transparent);stroke-width:4;}
.zx-end-progress{fill:none;stroke:var(--zx-tone);stroke-width:4;stroke-linecap:round;transition:stroke-dashoffset 1s linear;}
.zx-end-timer span{position:absolute;inset:0;display:grid;place-items:center;font-weight:750;font-size:1.15rem;color:var(--zx-text);font-variant-numeric:tabular-nums;}
.zx-end-countdown{margin:0;color:var(--zx-muted);font-size:.95rem;}
.zx-end-actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 14px;align-items:center;}
.zx-end-go{min-width:150px;}
.zx-end-stay{background:none;border:0;padding:6px 4px;font:inherit;font-size:.9rem;color:var(--zx-muted);text-decoration:underline;text-underline-offset:3px;cursor:pointer;}
.zx-end-stay:hover{color:var(--zx-text);}
@keyframes zx-end-pop{from{transform:scale(.4);opacity:0}to{transform:scale(1);opacity:1}}
@keyframes zx-end-draw{to{stroke-dashoffset:0}}
@keyframes zx-end-pulse{0%{transform:scale(1);opacity:.55}100%{transform:scale(1.7);opacity:0}}
@keyframes zx-end-rise{from{transform:translateY(8px);opacity:0}to{transform:none;opacity:1}}
@keyframes zx-end-confetti{0%{opacity:1;transform:rotate(var(--a)) translateY(0) rotate(0)}100%{opacity:0;transform:rotate(var(--a)) translateY(var(--d)) rotate(260deg)}}
@media (prefers-reduced-motion:reduce){.zx-end-draw{stroke-dashoffset:0}.zx-end-confetti,.zx-end-pulse{display:none}}
`;
