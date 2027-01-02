'use client';
/** Set a new password from a one-time reset link (/reset-password?token=…). */
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { AuthBrand, AuthFrame } from '@/components/neon/AuthFrame';
import { OidcMark, useOidcOptions } from '@/components/neon/OidcButtons';

const noSubscribe = () => () => {};
/**
 * The link's ?token=, read in the browser (null while the page is still being prepared). No Suspense boundary is
 * needed, so the form is hydrated in one pass and a quick click never leaves a hidden second copy behind.
 */
function useResetToken(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => new URLSearchParams(window.location.search).get('token') ?? '',
    () => null,
  );
}

function ResetForm() {
  const token = useResetToken();
  const [form, setForm] = useState({ password: '', repeat: '' });
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const oidc = useOidcOptions();

  const withAccount = async () => {
    setError(null);
    setBusy(true);
    try {
      window.location.href = (await api<{ url: string }>('/auth/oidc/invitation', { body: { token: token ?? '' } })).url;
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (form.password !== form.repeat) {
      setError(new Error('The passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      await api('/auth/reset-password', { body: { token: token ?? '', password: form.password } });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel stack nx-auth-card" onSubmit={submit}>
      <AuthBrand />
      <h1>Set a new password</h1>
      {token === '' ? (
        <p className="error-text" role="alert">
          This link is incomplete. Open the full link from the email, or ask for a new one.
        </p>
      ) : done ? (
        <p role="status">Your password was changed and you were signed out everywhere. Sign in with the new password.</p>
      ) : (
        <>
          {oidc ? (
            <div className="au-auth-oidc">
              <button type="button" className="au-auth-oidc-btn" disabled={busy} onClick={() => void withAccount()}>
                <OidcMark /> Continue with Sampledge account
              </button>
              <span className="muted small">You then need no SampCode password. An older one stops working.</span>
              <span className="au-auth-or muted small">or choose a password</span>
            </div>
          ) : null}
          <label className="field">
            New password (at least 10 characters)
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          <label className="field">
            Repeat new password
            <input
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              value={form.repeat}
              onChange={(e) => setForm({ ...form, repeat: e.target.value })}
            />
          </label>
          <ErrorNote error={error} />
          <button className="primary" disabled={busy}>
            {busy ? 'Please wait…' : 'Set password'}
          </button>
        </>
      )}
      <Link href={done ? '/login' : '/forgot-password'} className="link">
        {done ? 'Sign in' : 'Ask for a new link'}
      </Link>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthFrame>
      <ResetForm />
    </AuthFrame>
  );
}
