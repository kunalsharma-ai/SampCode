'use client';
/**
 * "Continue with Sampledge account" on the sign-in page (ADR 0103), or the buttons switched on in the SampCode Console
 * or the Master Console. They are links, because the browser leaves for the sign-in server. Nothing shows while it is off.
 */
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { markIntroPending } from '@/components/neon/WelcomeIntro';

export interface OidcOptions {
  buttons: Array<{ id: string; name: string }>;
  /** Where "Create an account" leads: the one registration form on the Sampledge website, once that is live. */
  registerUrl: string | null;
}

/** Null while it is off, not known yet, or cannot be read: signing in with a password never depends on this. */
export function useOidcOptions() {
  const [options, setOptions] = useState<OidcOptions | null>(null);
  useEffect(() => {
    api<OidcOptions>('/auth/oidc/options').then(
      (o) => setOptions(o.buttons.length ? o : null),
      () => undefined,
    );
  }, []);
  return options;
}

export const OidcMark = () => (
  <span className="au-auth-oidc-mark" aria-hidden="true">
    S
  </span>
);

export function OidcButtons({ options, disabled }: { options: OidcOptions | null; disabled: boolean }) {
  const [next, setNext] = useState('/');
  useEffect(() => setNext(new URLSearchParams(window.location.search).get('next') ?? '/'), []);
  if (!options) return null;
  return (
    <div className="au-auth-oidc" data-testid="oidc-buttons">
      <span className="au-auth-or muted small">or</span>
      {options.buttons.map((b) => (
        <a
          key={b.id}
          className="au-auth-oidc-btn"
          aria-disabled={disabled || undefined}
          href={`/api/auth/oidc/start?${new URLSearchParams({ ...(b.id ? { button: b.id } : {}), next })}`}
          onClick={(e) => (disabled ? e.preventDefault() : markIntroPending())}
        >
          {b.id ? (
            <span className="au-auth-oidc-mark" aria-hidden="true">
              {b.name[0]!.toUpperCase()}
            </span>
          ) : (
            <OidcMark />
          )}
          Continue with {b.name}
        </a>
      ))}
    </div>
  );
}
