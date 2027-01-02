'use client';
/** Frame of the Console's signed-out pages: sign in, choose a password, first set-up. */
import type { FormEvent, ReactNode } from 'react';
import { ArrowRight, Loader2, ShieldCheck } from 'lucide-react';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { BrandWordmark } from '@/components/neon/Brand';
import { ModeToggle } from '@/components/neon/ModeToggle';
import { ErrorNote } from '@/components/Shell';

const INSIDE = ['Clients and their plans', 'Users and support', 'Email and invitations', 'Every change on record'];

export function ConsoleGate({ children }: { children: ReactNode }) {
  return (
    <main className="cs-gate">
      <div className="cs-gate-mode">
        <ModeToggle />
      </div>
      <section className="cs-gate-story">
        <span className="cs-hero-orb a" aria-hidden="true" />
        <span className="cs-hero-orb b" aria-hidden="true" />
        <div className="cs-gate-brand">
          <AnimatedMark size={72} mode="reveal" />
          <div>
            <BrandWordmark className="cs-gate-word" />
            <span className="cs-badge">Console</span>
          </div>
        </div>
        <p className="cs-gate-lead">Run SampCode from one place.</p>
        <ul>
          {INSIDE.map((t) => (
            <li key={t}>
              <ShieldCheck size={17} aria-hidden="true" /> {t}
            </li>
          ))}
        </ul>
      </section>
      <section className="cs-gate-form">{children}</section>
    </main>
  );
}

export function GateForm({
  title,
  intro,
  error,
  busy,
  submit,
  onSubmit,
  children,
}: {
  title: string;
  intro: ReactNode;
  error: unknown;
  busy: boolean;
  submit: string;
  onSubmit: () => Promise<void>;
  children: ReactNode;
}) {
  return (
    <form
      className="panel stack nx-auth-card"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (!busy) void onSubmit();
      }}
    >
      <div>
        <h1>{title}</h1>
        <p className="muted small">{intro}</p>
      </div>
      {children}
      <ErrorNote error={error} />
      <button className="primary au-auth-submit" disabled={busy}>
        {busy ? (
          <>
            <Loader2 size={18} className="au-spin" aria-hidden /> Please wait…
          </>
        ) : (
          <>
            {submit} <ArrowRight size={17} aria-hidden />
          </>
        )}
      </button>
    </form>
  );
}
