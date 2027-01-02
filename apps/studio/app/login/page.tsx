'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Building2, CircleCheck, KeyRound, Loader2, LockKeyhole, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { AuthBrand, AuthFrame } from '@/components/neon/AuthFrame';
import { AuthField, EMAIL_RE, passwordStrength, type FieldState } from '@/components/neon/AuthField';
import { markIntroPending } from '@/components/neon/WelcomeIntro';
import { IntroGate } from '@/components/showcase/IntroGate';
import { OidcButtons, useOidcOptions } from '@/components/neon/OidcButtons';

type Mode = 'login' | 'register';
type Key = 'email' | 'password' | 'name' | 'organization' | 'confirm';

/**
 * Sign in and create an organization. 2026-12-31 redesign: same fields, same calls (/auth/login,
 * /auth/register, /auth/sso/start) and same redirects; the form now shows each field's state (green tick
 * when it looks right, red with a reason when not), a strength bar and a repeat check for new passwords
 * (checked here only; the server keeps its own rules), and a green confirmation before the page changes.
 */
/** The address's query (?next=, ?sso_error=), read in the browser only. */
const query = () => new URLSearchParams(window.location.search);

function LoginForm() {
  const [mode, setMode] = useState<Mode>('login');
  const [form, setForm] = useState({ email: '', password: '', name: '', organization: '', confirm: '' });
  const [touched, setTouched] = useState<Partial<Record<Key, boolean>>>({});
  const [error, setError] = useState<unknown>(null);
  const [badCredentials, setBadCredentials] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const oidc = useOidcOptions();
  // A failed single sign-on comes back here with ?sso_error=.
  useEffect(() => {
    const ssoError = query().get('sso_error');
    if (ssoError) setError(new Error(ssoError));
  }, []);
  const set = (k: Key) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm({ ...form, [k]: e.target.value });
    if (k === 'email' || k === 'password') setBadCredentials(false);
  };
  const touch = (k: Key) => () => setTouched((t) => ({ ...t, [k]: true }));

  const strength = passwordStrength(form.password);
  const emailOk = EMAIL_RE.test(form.email.trim());
  const stateOf = (k: Key): FieldState => {
    if (badCredentials && (k === 'email' || k === 'password')) return 'invalid';
    if (!touched[k]) return 'idle';
    const v = form[k].trim();
    switch (k) {
      case 'email':
        return !v ? 'idle' : emailOk ? 'valid' : 'invalid';
      case 'password':
        if (mode === 'login') return 'idle';
        return !form.password ? 'idle' : form.password.length >= 10 ? 'valid' : 'invalid';
      case 'confirm':
        return !form.confirm ? 'idle' : form.confirm === form.password ? 'valid' : 'invalid';
      default:
        return v ? 'valid' : 'idle';
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || done) return;
    if (mode === 'register' && form.confirm !== form.password) {
      setTouched((t) => ({ ...t, confirm: true }));
      setAttempts((n) => n + 1);
      return;
    }
    setBusy(true);
    setError(null);
    setBadCredentials(false);
    try {
      if (mode === 'login') await api('/auth/login', { body: { email: form.email, password: form.password } });
      else
        await api('/auth/register', {
          body: { organization: form.organization, name: form.name, email: form.email, password: form.password },
        });
      setDone(true);
      markIntroPending();
      const next = query().get('next');
      // A short green confirmation, then the next page.
      setTimeout(() => {
        window.location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
      }, 450);
    } catch (err) {
      setError(err);
      if (mode === 'login' && err instanceof ApiError && err.status === 401) setBadCredentials(true);
      setAttempts((n) => n + 1);
      setBusy(false);
    }
  };

  /** Single sign-on: the organization is found from the email domain, then the browser goes to its provider. */
  const sso = async () => {
    setError(null);
    if (!EMAIL_RE.test(form.email)) {
      setTouched((t) => ({ ...t, email: true }));
      setError(new Error('Enter your work email first.'));
      return;
    }
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>('/auth/sso/start', { body: { email: form.email, next: query().get('next') ?? '/' } });
      markIntroPending();
      window.location.href = url;
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  const switchMode = () => {
    setMode(mode === 'login' ? 'register' : 'login');
    setTouched({});
    setError(null);
    setBadCredentials(false);
  };

  return (
    <form className={`panel stack nx-auth-card au-auth-card${done ? ' is-done' : ''}`} onSubmit={submit}>
      <AuthBrand />
      <div className="au-auth-card-head">
        <h1>{mode === 'login' ? 'Sign in' : 'Create an organization'}</h1>
        <p className="muted small">
          {mode === 'login'
            ? 'Welcome to your survey workspace. Sign in with your SampCode account.'
            : 'Start a SampCode workspace for your team. You will be its administrator.'}
        </p>
      </div>
      {mode === 'register' ? (
        <>
          <AuthField
            label="Organization"
            icon={Building2}
            required
            autoComplete="organization"
            value={form.organization}
            onChange={set('organization')}
            onBlur={touch('organization')}
            state={stateOf('organization')}
          />
          <AuthField
            label="Your name"
            icon={UserRound}
            required
            autoComplete="name"
            value={form.name}
            onChange={set('name')}
            onBlur={touch('name')}
            state={stateOf('name')}
          />
        </>
      ) : null}
      <AuthField
        label="Email"
        icon={Mail}
        type="email"
        required
        autoComplete="username"
        value={form.email}
        onChange={set('email')}
        onBlur={touch('email')}
        state={stateOf('email')}
        shake={attempts}
        message={
          badCredentials
            ? undefined
            : stateOf('email') === 'invalid'
              ? 'Enter an email like name@company.com.'
              : stateOf('email') === 'valid'
                ? 'Looks good.'
                : undefined
        }
      />
      <AuthField
        label="Password"
        icon={LockKeyhole}
        type="password"
        required
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        value={form.password}
        onChange={set('password')}
        onBlur={touch('password')}
        state={stateOf('password')}
        shake={attempts}
        message={!badCredentials && mode === 'register' && stateOf('password') === 'invalid' ? 'Use at least 10 characters.' : undefined}
      >
        {mode === 'register' && form.password ? (
          <div className={`au-strength s${strength.score}`} aria-live="polite">
            <span className="au-strength-bars" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <span className="small">Strength: {strength.word}</span>
          </div>
        ) : null}
      </AuthField>
      {mode === 'register' ? (
        <AuthField
          label="Type it again"
          icon={KeyRound}
          type="password"
          required
          autoComplete="new-password"
          value={form.confirm}
          onChange={set('confirm')}
          onBlur={touch('confirm')}
          state={stateOf('confirm')}
          shake={attempts}
          hint="Repeat the password to make sure it is typed right."
          message={
            stateOf('confirm') === 'invalid'
              ? 'The two passwords are not the same.'
              : stateOf('confirm') === 'valid'
                ? 'They match.'
                : undefined
          }
        />
      ) : null}
      {/* The full server message (e.g. common password, sign-up closed) stays visible as before. */}
      <div className={error ? 'au-auth-error' : undefined}>
        <ErrorNote error={error} />
      </div>
      <button className={`primary au-auth-submit${done ? ' is-done' : ''}`} disabled={busy || done}>
        {done ? (
          <>
            <CircleCheck size={18} aria-hidden /> {mode === 'login' ? 'Signed in' : 'Account created'}
          </>
        ) : busy ? (
          <>
            <Loader2 size={18} className="au-spin" aria-hidden /> Please wait…
          </>
        ) : (
          <>
            {mode === 'login' ? 'Sign in' : 'Create account'} <ArrowRight size={17} aria-hidden />
          </>
        )}
      </button>
      {done ? (
        <p className="au-auth-success" role="status">
          <CircleCheck size={16} aria-hidden />{' '}
          {mode === 'login' ? 'Signed in. Opening your workspace…' : 'Welcome aboard. Opening your workspace…'}
        </p>
      ) : null}
      {mode === 'login' ? (
        <button type="button" className="au-auth-sso" onClick={sso} disabled={busy || done}>
          <ShieldCheck size={16} aria-hidden /> Sign in with SSO
        </button>
      ) : null}
      {mode === 'login' ? <OidcButtons options={oidc} disabled={busy || done} /> : null}
      <div className="au-auth-links">
        {mode === 'login' ? (
          <Link href="/forgot-password" className="link">
            Forgot your password?
          </Link>
        ) : null}
        {mode === 'login' && oidc?.registerUrl ? (
          <a className="link" href={oidc.registerUrl}>
            New here? Create an account
          </a>
        ) : (
          <button type="button" className="link" onClick={switchMode}>
            {mode === 'login' ? 'New here? Create an organization' : 'Have an account? Sign in'}
          </button>
        )}
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    // No Suspense boundary: the form is sent with the page and hydrated in one pass, so a quick click never
    // leaves a second, hidden copy of the form behind (seen in end-to-end runs with a streamed boundary).
    <AuthFrame>
      {/* The opening greeting: a short brand film once per browser (shared with the website). */}
      <IntroGate />
      <LoginForm />
    </AuthFrame>
  );
}
