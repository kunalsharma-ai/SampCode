'use client';
/**
 * The welcome after signing in. Since the greeting redesign (Kunal 2026-12-31, ADR 0095) this is the entry point of
 * the whole greeting system (components/greetings): the shell mounts it, and it hands over to GreetingHost.
 *
 * - The sign-in page leaves a flag in sessionStorage (`markIntroPending`); the next page takes it, so the
 *   full-screen welcome plays once per sign-in and never while moving between pages.
 * - The person can switch the full-screen welcome off in Settings > Application view settings > Greetings
 *   (`Appearance.intro`), and choose cinematic, light or no greetings at all.
 * - Automated browsers (end-to-end tests: `navigator.webdriver` or a headless browser) get no greetings, so nothing
 *   ever covers them, unless a test asks for them (GreetingHost ALLOW_AUTOMATED_KEY).
 * - Visual only: it sits above the page while the page loads behind it; nothing waits for it.
 */
import { useEffect, useState } from 'react';
import { GreetingHost } from '@/components/greetings/GreetingHost';

const FLAG = 'sampcode.intro.pending';

/** Called by the sign-in and sign-up forms just before they leave the page. */
export function markIntroPending() {
  try {
    // A fresh sign-in starts a fresh greeting session (new visit, new data).
    for (const k of Object.keys(sessionStorage)) if (k.startsWith('sampcode.greetings.')) sessionStorage.removeItem(k);
    sessionStorage.setItem(FLAG, '1');
  } catch {
    // Private mode: no welcome this time.
  }
}

function takeIntroFlag(): boolean {
  try {
    const on = sessionStorage.getItem(FLAG) === '1';
    sessionStorage.removeItem(FLAG);
    return on;
  } catch {
    return false;
  }
}

// Taken once per page load (every page renders its own shell).
let loginFlag: boolean | null = null;

export function WelcomeIntro(_props: { name?: string; organization?: string }) {
  const [login, setLogin] = useState<boolean | null>(loginFlag);
  useEffect(() => {
    loginFlag ??= takeIntroFlag();
    setLogin(loginFlag);
  }, []);
  return login === null ? null : <GreetingHost login={login} />;
}
