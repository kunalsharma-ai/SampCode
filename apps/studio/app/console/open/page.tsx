'use client';
/** Opened by the Master Console: trades the one-time code after "#" for a Console session. Nobody signs in here. */
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ConsoleGate } from '@/components/console/ConsoleGate';
import { ErrorNote } from '@/components/Shell';
import { consoleApi } from '@/lib/console';

export default function ConsoleOpen() {
  const [error, setError] = useState<unknown>(null);
  const started = useRef(false);
  useEffect(() => {
    // The code works once, so it is sent once.
    if (started.current) return;
    started.current = true;
    const code = window.location.hash.slice(1);
    window.history.replaceState(null, '', window.location.pathname);
    void consoleApi('/open', { body: { code } }).then(() => window.location.replace('/console'), setError);
  }, []);
  return (
    <ConsoleGate>
      <section className="panel stack nx-auth-card" aria-live="polite">
        {error ? (
          <>
            <h1>Open it once more</h1>
            <ErrorNote error={error} />
            <p className="muted small">
              If you have a password for this Console, you can also <Link href="/console/login">sign in here</Link>.
            </p>
          </>
        ) : (
          <h1>Opening the Console…</h1>
        )}
      </section>
    </ConsoleGate>
  );
}
