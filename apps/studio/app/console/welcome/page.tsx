'use client';
/** Opened from a Console setup link: choose a password. The link's secret is after "#", so it never reaches a server log. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CircleCheck, KeyRound, LockKeyhole } from 'lucide-react';
import { ConsoleGate, GateForm } from '@/components/console/ConsoleGate';
import { AuthField, passwordStrength } from '@/components/neon/AuthField';
import { consoleApi } from '@/lib/console';

export default function ConsoleWelcome() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => {
    setToken(window.location.hash.slice(1));
    // Out of the address bar and the browser history.
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const submit = async () => {
    const same = again.length === password.length && again.startsWith(password);
    if (!same) return setError(new Error('The two passwords are not the same.'));
    setBusy(true);
    setError(null);
    await consoleApi<{ email: string }>('/welcome', { body: { token, password } }).then((r) => setEmail(r.email), setError);
    setBusy(false);
  };
  const strength = passwordStrength(password);
  return (
    <ConsoleGate>
      {email ? (
        <section className="panel stack nx-auth-card" role="status">
          <h1>
            <CircleCheck size={24} aria-hidden="true" /> You are ready
          </h1>
          <p className="muted">Your password is set. Sign in with {email}.</p>
          <Link href="/console/login" className="btn primary">
            Sign in to the Console
          </Link>
        </section>
      ) : token === '' ? (
        <section className="panel stack nx-auth-card">
          <h1>Open the link from your invitation</h1>
          <p className="muted">This page needs the whole link. If it has run out, ask a Console owner for a new one.</p>
          <Link href="/console/login">Go to sign in</Link>
        </section>
      ) : (
        <GateForm
          title="Choose your password"
          intro="For the SampCode Console only. At least 10 characters."
          error={error}
          busy={busy || token === null}
          submit="Save password"
          onSubmit={submit}
        >
          <AuthField
            label="New password"
            icon={LockKeyhole}
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={password ? `Strength: ${strength.word}` : undefined}
          />
          <AuthField
            label="Type it again"
            icon={KeyRound}
            type="password"
            required
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            state={again ? (again === password ? 'valid' : 'invalid') : 'idle'}
          />
        </GateForm>
      )}
    </ConsoleGate>
  );
}
