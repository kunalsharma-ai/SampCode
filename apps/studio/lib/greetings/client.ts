'use client';
/**
 * Greetings (ADR 0094): browser-side helpers. What was shown lately (localStorage, per member), once-per-session
 * flags (sessionStorage), the one request per session for greeting data, and the "is this a good moment?" checks.
 */
import { api } from '@/lib/api';
import { EMPTY_HISTORY, type History } from './engine';
import type { GreetingData, GreetingPrefs } from './types';

const historyKey = (userId: string) => `sampcode.greetings.history.${userId}`;
const sessionKey = (userId: string) => `sampcode.greetings.session.${userId}`;
const DATA_KEY = (userId: string) => `sampcode.greetings.data.${userId}`;
const EVENT_KEY = 'sampcode.greetings.event';

export function readHistory(userId: string): History {
  try {
    const v = JSON.parse(localStorage.getItem(historyKey(userId)) ?? 'null') as History | null;
    return v && typeof v === 'object' && v.shown && Array.isArray(v.recent) ? v : EMPTY_HISTORY;
  } catch {
    return EMPTY_HISTORY;
  }
}

export function writeHistory(userId: string, h: History) {
  try {
    localStorage.setItem(historyKey(userId), JSON.stringify(h));
  } catch {
    // Storage full or private mode: greetings may repeat, nothing else breaks.
  }
}

/** Whether this browser session already had its greeting. */
export function sessionGreeted(userId: string): boolean {
  try {
    return sessionStorage.getItem(sessionKey(userId)) === '1';
  } catch {
    return true;
  }
}
export function markSessionGreeted(userId: string) {
  try {
    sessionStorage.setItem(sessionKey(userId), '1');
  } catch {
    // Ignore.
  }
}

/**
 * The greeting data: asked once per browser session (the server counts that as a visit), then kept for the
 * session so other pages (the survey ribbons) can use it without asking again.
 */
let inflight: Promise<GreetingData | null> | null = null;
export function loadGreetingData(userId: string): Promise<GreetingData | null> {
  try {
    const cached = sessionStorage.getItem(DATA_KEY(userId));
    if (cached) return Promise.resolve(JSON.parse(cached) as GreetingData);
  } catch {
    // Fall through.
  }
  inflight ??= api<GreetingData>('/me/greetings')
    .then((d) => {
      try {
        sessionStorage.setItem(DATA_KEY(userId), JSON.stringify(d));
      } catch {
        // Ignore.
      }
      return d;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Keep the cached copy in step after the member changes their preferences. */
export function updateCachedPrefs(userId: string, prefs: GreetingPrefs) {
  try {
    const cached = sessionStorage.getItem(DATA_KEY(userId));
    if (!cached) return;
    const d = JSON.parse(cached) as GreetingData;
    sessionStorage.setItem(DATA_KEY(userId), JSON.stringify({ ...d, prefs }));
  } catch {
    // Ignore.
  }
}

/** Milestones congratulated: tell the server so they are never celebrated again, on any device. */
export function markMilestonesSeen(userId: string, milestones: string[]) {
  if (!milestones.length) return;
  void api('/me/greetings/seen', { method: 'POST', body: { milestones } }).catch(() => undefined);
  try {
    const cached = sessionStorage.getItem(DATA_KEY(userId));
    if (cached) {
      const d = JSON.parse(cached) as GreetingData;
      d.context.milestones = d.context.milestones.filter((m) => !milestones.includes(m));
      sessionStorage.setItem(DATA_KEY(userId), JSON.stringify(d));
    }
  } catch {
    // Ignore.
  }
}

/** After a new survey or a first launch, so "first ever" stays true only once in this session. */
export function bumpCachedCounts(userId: string, key: 'surveys' | 'published') {
  try {
    const cached = sessionStorage.getItem(DATA_KEY(userId));
    if (!cached) return;
    const d = JSON.parse(cached) as GreetingData;
    d.context.counts[key] += 1;
    sessionStorage.setItem(DATA_KEY(userId), JSON.stringify(d));
  } catch {
    // Ignore.
  }
}

// ---- Survey events: left by the page that made or launched the survey, picked up by the survey page ----

export interface SurveyEvent {
  kind: 'survey_created' | 'survey_launched';
  surveyId: string;
  name: string;
  at: number;
}

export function leaveSurveyEvent(e: Omit<SurveyEvent, 'at'>) {
  try {
    sessionStorage.setItem(EVENT_KEY, JSON.stringify({ ...e, at: Date.now() }));
  } catch {
    // Ignore.
  }
  window.dispatchEvent(new CustomEvent('sampcode:greeting-event'));
}

/** The survey event for this survey, taken once (and only within two minutes of happening). */
export function takeSurveyEvent(surveyId: string): SurveyEvent | null {
  try {
    const e = JSON.parse(sessionStorage.getItem(EVENT_KEY) ?? 'null') as SurveyEvent | null;
    if (!e || e.surveyId !== surveyId) return null;
    sessionStorage.removeItem(EVENT_KEY);
    return Date.now() - e.at < 120_000 ? e : null;
  } catch {
    return null;
  }
}

// ---- Is this a good moment? ----

const TYPING_QUIET_MS = 4000;
let lastKey = 0;
if (typeof window !== 'undefined') window.addEventListener('keydown', () => (lastKey = Date.now()), { capture: true, passive: true });

/** Someone is typing, or a text field or code editor has the focus. */
export function isTyping(): boolean {
  if (Date.now() - lastKey < TYPING_QUIET_MS) return true;
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) return false;
  if (el.isContentEditable || el.closest('.cm-editor')) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const t = (el as HTMLInputElement).type;
    return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file'].includes(t);
  }
  return false;
}

/** A pop-up or menu is open (a greeting never covers one). */
export function dialogOpen(): boolean {
  return !!document.querySelector('[aria-modal="true"], .nx-modal-backdrop, dialog[open], [role="menu"]');
}

/**
 * Pages where a corner greeting would get in the way: every survey workspace (Build, JSON, Programmer, Design…),
 * the phone dialer and full-screen previews. Greetings wait until the member opens another page.
 */
export function busyPage(path: string): boolean {
  return /^\/surveys\/[^/]+/.test(path) || path.startsWith('/calls') || path.startsWith('/projects/');
}

export function automatedBrowser(): boolean {
  return typeof navigator !== 'undefined' && (navigator.webdriver || /HeadlessChrome/.test(navigator.userAgent));
}
