'use client';
/**
 * 2026-12-31 redesign: input for the signed-out forms with an icon, a clear label, and visible states:
 * red with a message and an alert icon when something is wrong, green with a tick when it is right. The
 * colour is never the only signal (icon + text). Password fields get a show/hide button.
 */
import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Eye, EyeOff, type LucideIcon } from 'lucide-react';

export type FieldState = 'idle' | 'valid' | 'invalid';

export function AuthField({
  label,
  icon: Icon,
  state = 'idle',
  message,
  hint,
  shake,
  type = 'text',
  children,
  ...input
}: {
  label: string;
  icon: LucideIcon;
  state?: FieldState;
  /** Shown under the field: the problem when invalid, a confirmation when valid. */
  message?: ReactNode;
  /** Neutral help under the field when there is no message. */
  hint?: ReactNode;
  /** Changes to replay the error shake (e.g. a counter of failed attempts). */
  shake?: number;
  children?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const noteId = `${id}-note`;
  const [reveal, setReveal] = useState(false);
  const isPassword = type === 'password';
  const note = message ?? hint;
  return (
    <div className={`au-field is-${state}`} data-state={state}>
      <label htmlFor={id} className="au-field-label">
        {label}
      </label>
      {/* Two class names with the same shake, so a new failed attempt replays it without remounting the input. */}
      <div className={`au-field-box${state === 'invalid' && shake ? ` shake-${shake % 2 ? 'a' : 'b'}` : ''}`}>
        <Icon size={17} className="au-field-icon" aria-hidden="true" />
        <input
          id={id}
          type={isPassword && reveal ? 'text' : type}
          aria-invalid={state === 'invalid' || undefined}
          aria-describedby={note ? noteId : undefined}
          {...input}
        />
        {state === 'valid' ? <CircleCheck size={17} className="au-field-mark good" aria-hidden="true" /> : null}
        {state === 'invalid' ? <CircleAlert size={17} className="au-field-mark bad" aria-hidden="true" /> : null}
        {isPassword ? (
          <button
            type="button"
            className="au-field-eye"
            onClick={() => setReveal((r) => !r)}
            aria-pressed={reveal}
            // Not "password" in the name, so label lookups for the field itself stay unique.
            aria-label={reveal ? 'Hide characters' : 'Show characters'}
            title={reveal ? 'Hide' : 'Show what you typed'}
          >
            {reveal ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
          </button>
        ) : null}
      </div>
      {note ? (
        <p id={noteId} className={`au-field-note${message ? ` ${state}` : ''}`} role={state === 'invalid' && message ? 'alert' : undefined}>
          {note}
        </p>
      ) : null}
      {children}
    </div>
  );
}

/** 0-4 score with a word, for the sign-up strength bar. Length 10+ is required by the server. */
export function passwordStrength(p: string): { score: 0 | 1 | 2 | 3 | 4; word: string } {
  if (!p) return { score: 0, word: '' };
  if (p.length < 10) return { score: 1, word: 'Too short (10 characters or more)' };
  let s = 1;
  if (p.length >= 14) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  const score = Math.min(4, s) as 1 | 2 | 3 | 4;
  return { score, word: ['', 'Weak', 'Fair', 'Good', 'Strong'][score]! };
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
