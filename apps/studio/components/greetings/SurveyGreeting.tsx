'use client';
/**
 * Greetings (ADR 0095): the inline strip on a survey's page right after it was created or published for the first
 * time. It sits in the page's flow (pushes content down, covers no editor control), never takes the focus, and
 * folds away by itself after a few seconds or with its X. A member's very first survey or launch gets the milestone
 * wording and a soft celebration sound (when sounds are on).
 */
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState } from 'react';
import { useMe } from '@/lib/useMe';
import { useTheme } from '@/lib/theme/ThemeProvider';
import { eventGreeting, remember } from '@/lib/greetings/engine';
import { bumpCachedCounts, loadGreetingData, markMilestonesSeen, readHistory, takeSurveyEvent, writeHistory } from '@/lib/greetings/client';
import type { Greeting, GreetingPrefs } from '@/lib/greetings/types';

const GreetingRibbon = dynamic(() => import('./GreetingViews').then((m) => m.GreetingRibbon), { ssr: false });

export function SurveyGreeting({ surveyId }: { surveyId: string }) {
  const me = useMe();
  const { resolved } = useTheme();
  const [shown, setShown] = useState<{ g: Greeting; prefs: GreetingPrefs | null } | null>(null);

  const check = useCallback(async () => {
    if (!me) return;
    const e = takeSurveyEvent(surveyId);
    if (!e) return;
    const data = await loadGreetingData(me.id);
    const now = new Date();
    const g = eventGreeting(e.kind, e.name, data, readHistory(me.id), now);
    bumpCachedCounts(me.id, e.kind === 'survey_launched' ? 'published' : 'surveys');
    if (!g) return;
    writeHistory(me.id, remember(readHistory(me.id), g, now));
    if (g.milestones?.length) markMilestonesSeen(me.id, g.milestones);
    setShown({ g, prefs: data?.prefs ?? null });
    if (data?.prefs.sound && g.sound) void import('@/lib/greetings/sound').then((s) => s.playGreetingSound(g.sound!, data.prefs.volume));
  }, [me, surveyId]);

  useEffect(() => {
    void check();
    const on = () => void check();
    window.addEventListener('sampcode:greeting-event', on);
    return () => window.removeEventListener('sampcode:greeting-event', on);
  }, [check]);

  if (!shown) return null;
  const calm = resolved.attrs['data-q-motion'] !== 'full' || shown.prefs?.level === 'light';
  return <GreetingRibbon key={shown.g.key} greeting={shown.g} calm={calm} onDone={() => setShown(null)} />;
}
