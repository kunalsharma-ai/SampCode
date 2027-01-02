'use client';
/**
 * The first time someone comes with a Sampledge account whose email already has a SampCode account (ADR 0103): the
 * SampCode password, once, links the two.
 */
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Loader2, LockKeyhole, Mail } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { AuthField } from '@/components/neon/AuthField';
import { AuthBrand, AuthFrame } from '@/components/neon/AuthFrame';
import { api } from '@/lib/api';

export default function FinishSignIn() {
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [lost, setLost] = useState<unknown>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ email: string }>('/auth/oidc/pending').then((p) => setEmail(p.email), setLost);
  }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { next } = await api<{ next: string }>('/auth/oidc/link', { body: { password } });
      window.location.href = next;
    } catch (err) {
      setError(err);
      setAttempts((n) => n + 1);
      setBusy(false);
    }
  };
  return (
    <AuthFrame>
      <form className="panel stack nx-auth-card au-auth-card" onSubmit={submit} aria-busy={!email && !lost}>
        <AuthBrand />
        {email ? (
          <>
            <div className="au-auth-card-head">
              <h1>Confirm it is you</h1>
              <p className="muted small">
                You already have a SampCode account with this email. Enter its password once. After that, your Sampledge account signs you
                in directly.
              </p>
            </div>
            <AuthField label="Email" icon={Mail} type="email" readOnly value={email} state="valid" />
            <AuthField
              label="SampCode password"
              icon={LockKeyhole}
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              state={error ? 'invalid' : 'idle'}
              shake={attempts}
            />
            <div className={error ? 'au-auth-error' : undefined}>
              <ErrorNote error={error} />
            </div>
            <button className="primary au-auth-submit" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 size={18} className="au-spin" aria-hidden /> Please wait…
                </>
              ) : (
                <>
                  Continue <ArrowRight size={17} aria-hidden />
                </>
              )}
            </button>
          </>
        ) : lost ? (
          <>
            <h1>Start again</h1>
            <ErrorNote error={lost} />
          </>
        ) : (
          <div className="nx-skeleton" style={{ height: 220 }} />
        )}
        {email || lost ? (
          <div className="au-auth-links">
            {email ? (
              <Link href="/forgot-password" className="link">
                Forgot your password?
              </Link>
            ) : null}
            <Link href="/login" className="link">
              Back to sign in
            </Link>
          </div>
        ) : null}
      </form>
    </AuthFrame>
  );
}
