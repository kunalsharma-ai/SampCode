'use client';
import { useEffect, useState } from 'react';
import { CLOSED_EVENT } from '@/lib/api';

const CHECK_MS = 10_000;

/**
 * SampCode was closed or put under maintenance while this page was open (ADR 0109). Shown over the page instead of leaving
 * it, so that nothing typed is lost; it goes away by itself when SampCode is open again.
 */
export function ServiceNotice() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const closed = (e: Event) => {
      // The Console stays open in every state.
      if (!window.location.pathname.startsWith('/console')) setMessage((e as CustomEvent<string>).detail);
    };
    window.addEventListener(CLOSED_EVENT, closed);
    return () => window.removeEventListener(CLOSED_EVENT, closed);
  }, []);
  const shown = message !== null;
  useEffect(() => {
    if (!shown) return;
    const check = setInterval(async () => {
      const res = await fetch('/api/public/service-state').catch(() => null);
      if (res?.ok && !((await res.json()) as { maintenance: string | null }).maintenance) setMessage(null);
    }, CHECK_MS);
    return () => clearInterval(check);
  }, [shown]);
  if (!shown) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="service-notice-title"
      data-testid="service-notice"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10_000,
        display: 'grid',
        placeItems: 'center',
        padding: 24,
        background: 'rgb(0 0 0 / 60%)',
      }}
    >
      <section className="panel stack" style={{ maxWidth: 480 }}>
        <h1 id="service-notice-title">SampCode is not available</h1>
        <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{message}</p>
        <p className="muted small">Keep this page open. It continues by itself as soon as SampCode is back.</p>
      </section>
    </div>
  );
}
