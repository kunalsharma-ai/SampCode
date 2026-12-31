'use client';
/**
 * 2026-12-31 redesign: the line at the top of the dashboard: a greeting for the time of day, today's date
 * and a one-line summary built only from the dashboard's own numbers (nothing is shown before they load).
 *
 * Greetings (ADR 0094): this is the dashboard's inline daily greeting (so no extra corner card appears here). A small
 * sun or moon for the time of day, and a short line of the day from the greeting library (the organization's own
 * daily messages included; the same line all day).
 */
import { useEffect, useState } from 'react';
import { useMe } from '@/lib/useMe';
import { dailyLine } from '@/lib/greetings/engine';
import { loadGreetingData } from '@/lib/greetings/client';
import './dash-greeting.css';

export function partOfDay(hour: number): string {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function TimeIcon({ hour }: { hour: number }) {
  const night = hour < 5 || hour >= 20;
  return (
    <span className={`dg-time ${night ? 'night' : hour < 12 ? 'morning' : hour < 17 ? 'day' : 'evening'}`} aria-hidden="true">
      <span className="dg-orb" />
      {night ? (
        <>
          <i className="dg-star s1" />
          <i className="dg-star s2" />
        </>
      ) : (
        <span className="dg-rays" />
      )}
    </span>
  );
}

export function DashGreeting({
  name,
  live,
  startsLast7,
  inReview,
}: {
  name?: string;
  live?: number;
  startsLast7?: number;
  inReview?: number;
}) {
  const me = useMe();
  // Rendered after mount so server and browser agree (the time zone is the browser's).
  const [now, setNow] = useState<Date | null>(null);
  const [line, setLine] = useState<string | null>(null);
  useEffect(() => setNow(new Date()), []);
  useEffect(() => {
    if (!me) return;
    let alive = true;
    setLine(dailyLine(null, new Date(), me.id));
    void loadGreetingData(me.id).then((d) => alive && d && setLine(dailyLine(d, new Date(), me.id)));
    return () => {
      alive = false;
    };
  }, [me]);
  const first = name?.trim().split(/\s+/)[0];
  const facts: string[] = [];
  if (live !== undefined) facts.push(`${live.toLocaleString()} live ${live === 1 ? 'survey' : 'surveys'}`);
  if (startsLast7 !== undefined)
    facts.push(`${startsLast7.toLocaleString()} ${startsLast7 === 1 ? 'response' : 'responses'} started this week`);
  if (inReview) facts.push(`${inReview.toLocaleString()} waiting for review`);
  return (
    <div className="au-greet" data-testid="dashboard-greeting">
      <p className="au-greet-hello">
        {now ? <TimeIcon hour={now.getHours()} /> : null}
        {now ? partOfDay(now.getHours()) : 'Welcome'}
        {first ? (
          <>
            , <span className="au-aurora-text">{first}</span>
          </>
        ) : null}
      </p>
      {line ? (
        <p className="dg-line" data-testid="dashboard-greeting-line">
          {line}
        </p>
      ) : null}
      <p className="au-greet-sub muted small">
        {now ? now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '\u00a0'}
        {facts.length ? ` · ${facts.join(' · ')}` : ''}
      </p>
    </div>
  );
}
