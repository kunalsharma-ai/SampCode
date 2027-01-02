'use client';
/**
 * The opening greeting of the website and the sign-in page: a short cinematic brand reveal (about 5 s) that plays
 * once per browser, above the page while the page is already usable behind it. Skip (button, Escape or a click
 * outside the centre) ends it at once, and it is remembered either way, so it never plays twice.
 *
 * Never plays: when the visitor asks for reduced motion, for automated browsers (tests, crawlers) unless a test
 * sets localStorage `sampcode.film.allowAutomated` = '1', or when storage is unavailable (it could not be
 * remembered). The player's code loads only when it will play.
 */
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';

const Film = dynamic(() => import('./Film').then((m) => m.Film), { ssr: false });

export const INTRO_SEEN_KEY = 'sampcode.film.intro.seen';
export const FILM_AUTOMATED_KEY = 'sampcode.film.allowAutomated';

function shouldPlay(): boolean {
  try {
    if (localStorage.getItem(INTRO_SEEN_KEY) === '1') return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    const automated = navigator.webdriver || /HeadlessChrome|bot|crawl|spider|Lighthouse/i.test(navigator.userAgent);
    if (automated && localStorage.getItem(FILM_AUTOMATED_KEY) !== '1') return false;
    return true;
  } catch {
    return false;
  }
}

export function markIntroSeen() {
  try {
    localStorage.setItem(INTRO_SEEN_KEY, '1');
  } catch {
    // Private mode: nothing to remember.
  }
}

export function IntroGate() {
  const [play, setPlay] = useState(false);
  useEffect(() => {
    if (shouldPlay()) setPlay(true);
  }, []);
  if (!play) return null;
  return (
    <Film
      variant="intro"
      onClose={() => {
        markIntroSeen();
        setPlay(false);
      }}
    />
  );
}
