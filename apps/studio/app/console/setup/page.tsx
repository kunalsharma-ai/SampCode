'use client';
/** First set-up: a studio super admin names the Console's first owner. Closed once there is one. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Mail, UserRound } from 'lucide-react';
import { ConsoleGate, GateForm } from '@/components/console/ConsoleGate';
import { AuthField } from '@/components/neon/AuthField';
import { ErrorNote } from '@/components/Shell';
import { api, type Me } from '@/lib/api';

export default function ConsoleSetup() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [f, setF] = useState({ name: '', email: '' });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const load = async () => {
      const status = await api<{ ready: boolean }>('/console/status');
      setReady(status.ready);
      if (status.ready) return;
      // Signed out of the studio: lib/api goes to its sign-in and comes back here.
      const m = await api<Me>('/auth/me');
      setMe(m);
      setF({ name: m.name, email: m.email });
    };
    load().catch(setError);
  }, []);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api<{ url: string }>('/super/console', { body: f });
      const link = new URL(url);
      // The owner sets the password right here; the link is not shown because it works for whoever has it.
      window.location.href = `${link.pathname}${link.hash}`;
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  const box = (title: string, text: string, href: string, label: string) => (
    <section className="panel stack nx-auth-card">
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <Link href={href} className="btn primary">
        {label}
      </Link>
    </section>
  );
  return (
    <ConsoleGate>
      {ready ? (
        box('The Console is set up', 'It already has an owner. They can give you access.', '/console/login', 'Sign in')
      ) : me && !me.superAdmin ? (
        box('Super admin only', 'A super admin of the studio sets up the Console.', '/', 'Back to the studio')
      ) : me ? (
        <GateForm
          title="Set up the Console"
          intro="Make yourself the first owner. Next you choose a password for the Console; your studio sign-in stays as it is."
          error={error}
          busy={busy}
          submit="Continue"
          onSubmit={submit}
        >
          <AuthField label="Your name" icon={UserRound} required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <AuthField
            label="Email"
            icon={Mail}
            type="email"
            required
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </GateForm>
      ) : (
        <section className="panel nx-auth-card">{error ? <ErrorNote error={error} /> : <p className="muted">Loading…</p>}</section>
      )}
    </ConsoleGate>
  );
}
