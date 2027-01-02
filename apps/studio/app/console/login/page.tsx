'use client';
/** Sign in to the SampCode Console, with a second step for those who use it. Separate from the studio's sign-in. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LockKeyhole, Mail, Smartphone } from 'lucide-react';
import { ConsoleGate, GateForm } from '@/components/console/ConsoleGate';
import { AuthField } from '@/components/neon/AuthField';
import { consoleApi, isConsolePath } from '@/lib/console';

export default function ConsoleLogin() {
  const [f, setF] = useState({ email: '', password: '', code: '' });
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(
    () =>
      void consoleApi<{ ready: boolean }>('/status').then(
        (s) => setReady(s.ready),
        () => undefined,
      ),
    [],
  );
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { codeNeeded } = await consoleApi<{ codeNeeded: boolean }>('/login', {
        body: { email: f.email, password: f.password, ...(step === 'code' ? { code: f.code } : {}) },
      });
      if (!codeNeeded) {
        const next = new URLSearchParams(window.location.search).get('next');
        window.location.href = isConsolePath(next) && next !== '/console/login' ? next! : '/console';
        return;
      }
      setStep('code');
    } catch (e) {
      setError(e);
      setF((cur) => ({ ...cur, code: '' }));
    }
    setBusy(false);
  };
  return (
    <ConsoleGate>
      <GateForm
        title={step === 'code' ? 'One more step' : 'Sign in to the Console'}
        intro={step === 'code' ? 'Type the code from your authenticator app.' : 'For SampCode administrators.'}
        error={error}
        busy={busy}
        submit={step === 'code' ? 'Continue' : 'Sign in'}
        onSubmit={submit}
      >
        {step === 'password' ? (
          <>
            <AuthField label="Email" icon={Mail} type="email" required autoComplete="username" value={f.email} onChange={set('email')} />
            <AuthField
              label="Password"
              icon={LockKeyhole}
              type="password"
              required
              autoComplete="current-password"
              value={f.password}
              onChange={set('password')}
            />
            <p className="muted small" style={{ margin: 0 }}>
              {ready ? (
                'Forgot your password? A Console owner can send you a new link.'
              ) : (
                <>
                  The Console has no owner yet. A studio super admin can <Link href="/console/setup">set it up</Link>.
                </>
              )}
            </p>
          </>
        ) : (
          <AuthField
            label="6-digit code"
            icon={Smartphone}
            required
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            value={f.code}
            onChange={set('code')}
          />
        )}
      </GateForm>
    </ConsoleGate>
  );
}
