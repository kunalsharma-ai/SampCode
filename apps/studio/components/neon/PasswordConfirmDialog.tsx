'use client';

import { ShieldAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '@/lib/api';

/**
 * ADR 0076: second confirmation for sensitive changes such as a member's role. Shows what will change and asks
 * for the signed-in person's own current password, which `onConfirm` sends to the API as `currentPassword`.
 * A wrong password keeps the dialog open with the error under the field; anything else closes it and is thrown
 * to `onError` (the dialog closes). Escape or Cancel closes without changing anything.
 */
export function PasswordConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  onError,
}: {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  /** Sends the change with the password. Resolve when saved; throw to show an error. */
  onConfirm: (currentPassword: string) => Promise<void>;
  onCancel: () => void;
  /** Any other failure: the caller shows it and closes the dialog. */
  onError: (err: unknown) => void;
}) {
  const titleId = useId();
  const bodyId = useId();
  const fieldId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setWrong(null);
    try {
      await onConfirm(password);
    } catch (err) {
      const code = err instanceof ApiError ? (err.body as { code?: string }).code : undefined;
      if (code === 'PASSWORD_CONFIRM_WRONG' || code === 'PASSWORD_CONFIRM_REQUIRED') {
        setWrong(err instanceof Error ? err.message : 'Your current password is incorrect');
        setPassword('');
        setBusy(false);
        input.current?.focus();
        return;
      }
      setBusy(false);
      onError(err);
    }
  };

  // A portal, so the dialog can be opened from inside a table row.
  return createPortal(
    <div className="nx-modal-backdrop nx-confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <form
        className="nx-modal nx-confirm panel stack"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? bodyId : undefined}
        data-testid="password-confirm-dialog"
        onSubmit={(e) => void submit(e)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
      >
        <div className="nx-confirm-head">
          <span className="nx-confirm-icon" aria-hidden="true">
            <ShieldAlert size={20} />
          </span>
          <h2 id={titleId}>{title}</h2>
        </div>
        {message ? (
          <div id={bodyId} className="nx-confirm-body">
            {message}
          </div>
        ) : null}
        <label htmlFor={fieldId} className="stack" style={{ gap: 4 }}>
          <span className="small">Your current password</span>
          <input
            ref={input}
            id={fieldId}
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={wrong ? true : undefined}
            data-testid="confirm-password"
          />
        </label>
        {wrong ? (
          <p className="error-text small" role="alert" style={{ margin: 0 }}>
            {wrong}
          </p>
        ) : null}
        <div className="nx-confirm-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!password || busy}>
            {busy ? 'Checking…' : confirmLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
