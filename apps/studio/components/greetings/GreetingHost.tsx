'use client';
/**
 * Greetings (ADR 0094): decides when a greeting appears. Mounted by the shell (through WelcomeIntro). Every page
 * renders its own shell, so the decision and the greeting on screen live in this module, not in the component:
 * moving to another page neither restarts nor cuts off a greeting.
 *
 *   - Right after signing in: the full-screen welcome (when the member allows it), with the greeting that fits:
 *     first visit, occasion, milestone, welcome back, plan change, or the sign-in welcome.
 *   - Later sessions: at most one small corner card per browser session, and only at a good moment: never on a
 *     survey workspace (Build, JSON, Programmer…) or the phone dialer, never while typing, never over a pop-up or
 *     menu, never in a background tab. If no good moment comes within three minutes, it is dropped.
 *   - The greeting data is asked once per session, after the page is idle, so it never delays the studio.
 *   - The views (and their stylesheet) are loaded only when a greeting is actually shown.
 *   - Settings > Greetings shows any greeting on demand (Preview) through the `sampcode:greeting-preview` event.
 */
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { Me } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { can } from '@/lib/permissions';
import { decide, remember } from '@/lib/greetings/engine';
import {
  automatedBrowser,
  busyPage,
  dialogOpen,
  isTyping,
  loadGreetingData,
  markMilestonesSeen,
  markSessionGreeted,
  readHistory,
  sessionGreeted,
  writeHistory,
} from '@/lib/greetings/client';
import type { Greeting, GreetingPrefs } from '@/lib/greetings/types';

const GreetingStage = dynamic(() => import('./GreetingViews').then((m) => m.GreetingStage), { ssr: false });
const GreetingCard = dynamic(() => import('./GreetingViews').then((m) => m.GreetingCard), { ssr: false });
const CreateSurveyDialog = dynamic(() => import('@/components/neon/CreateSurvey').then((m) => m.CreateSurveyDialog), { ssr: false });

const WAIT_STEP_MS = 1500;
const GIVE_UP_MS = 180_000;

/** Tests and screenshots: automated browsers get greetings only when this is set in localStorage. */
export const ALLOW_AUTOMATED_KEY = 'sampcode.greetings.allowAutomated';

// ---- Module state (one per page load) ----
type Shown = { g: Greeting; prefs: GreetingPrefs } | null;
let current: Shown = null;
let startedFor: string | null = null;
let currentPath = '/';
const listeners = new Set<(s: Shown) => void>();
function publish(s: Shown) {
  current = s;
  for (const l of listeners) l(s);
}

function present(g: Greeting, prefs: GreetingPrefs, userId: string, record = true) {
  if (record) {
    writeHistory(userId, remember(readHistory(userId), g, new Date()));
    if (g.milestones?.length) markMilestonesSeen(userId, g.milestones);
  }
  publish({ g, prefs });
  if (prefs.sound && g.sound) void import('@/lib/greetings/sound').then((s) => s.playGreetingSound(g.sound!, prefs.volume));
}

function idle(fn: () => void) {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(fn, { timeout: 2500 });
  else setTimeout(fn, 1200);
}

function start(me: Me, login: boolean, stageAllowed: boolean) {
  if (startedFor === me.id) return;
  startedFor = me.id;
  let allowAutomated = false;
  try {
    allowAutomated = localStorage.getItem(ALLOW_AUTOMATED_KEY) === '1';
  } catch {
    // Ignore.
  }
  if (automatedBrowser() && !allowAutomated) return;
  if (!login && sessionGreeted(me.id)) return;
  const run = async () => {
    const data = await loadGreetingData(me.id);
    if (!data || startedFor !== me.id) return;
    markSessionGreeted(me.id);
    const g = decide({
      data,
      now: new Date(),
      login,
      stageAllowed,
      history: readHistory(me.id),
      // The dashboard greets inline every day; no extra card there.
      skipDaily: currentPath === '/',
    });
    if (!g) return;
    if (g.action?.create && !can(me, 'survey.create')) delete g.action;
    if (g.variant === 'stage') return present(g, data.prefs, me.id);
    const since = Date.now();
    const attempt = () => {
      if (startedFor !== me.id || Date.now() - since > GIVE_UP_MS) return;
      if (current || document.hidden || busyPage(currentPath) || isTyping() || dialogOpen()) {
        setTimeout(attempt, WAIT_STEP_MS);
        return;
      }
      present(g, data.prefs, me.id);
    };
    // A moment after the page settles, so the card never lands while the page is still drawing.
    setTimeout(attempt, 900);
  };
  if (login) void run();
  else idle(() => void run());
}

export function GreetingHost({ login }: { login: boolean }) {
  const me = useMe();
  const { appearance, resolved } = useTheme();
  const path = usePathname() ?? '/';
  currentPath = path;
  const [shown, setShown] = useState<Shown>(current);
  const [creating, setCreating] = useState(false);
  const motionCalm = resolved.attrs['data-q-motion'] !== 'full';

  useEffect(() => {
    listeners.add(setShown);
    setShown(current);
    return () => void listeners.delete(setShown);
  }, []);

  useEffect(() => {
    if (me) start(me, login, appearance.intro !== false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id]);

  // Previews from Settings > Greetings.
  useEffect(() => {
    const onPreview = (e: Event) => {
      const d = (e as CustomEvent<{ greeting: Greeting; prefs: GreetingPrefs }>).detail;
      if (d?.greeting && me) present(d.greeting, d.prefs, me.id, false);
    };
    window.addEventListener('sampcode:greeting-preview', onPreview);
    return () => window.removeEventListener('sampcode:greeting-preview', onPreview);
  }, [me]);

  const done = useCallback(() => publish(null), []);
  const act = useCallback((g: Greeting) => {
    if (g.action?.create) setCreating(true);
  }, []);

  const calm = !!shown && (motionCalm || shown.prefs.level === 'light');
  return (
    <>
      {shown?.g.variant === 'stage' ? <GreetingStage key={shown.g.key} greeting={shown.g} calm={calm} onDone={done} onAct={act} /> : null}
      {shown?.g.variant === 'card' ? <GreetingCard key={shown.g.key} greeting={shown.g} calm={calm} onDone={done} onAct={act} /> : null}
      {creating ? <CreateSurveyDialog open mode="blank" onClose={() => setCreating(false)} /> : null}
    </>
  );
}
