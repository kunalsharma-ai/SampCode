'use client';
/**
 * 2026-12-31 redesign: the line at the top of the dashboard: a greeting for the time of day, today's date
 * and a one-line summary built only from the dashboard's own numbers (nothing is shown before they load).
 */
import { useEffect, useState } from 'react';

export function partOfDay(hour: number): string {
  if (hour < 5) return 'Working late';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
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
  // Rendered after mount so server and browser agree (the time zone is the browser's).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);
  const first = name?.trim().split(/\s+/)[0];
  const facts: string[] = [];
  if (live !== undefined) facts.push(`${live.toLocaleString()} live ${live === 1 ? 'survey' : 'surveys'}`);
  if (startsLast7 !== undefined)
    facts.push(`${startsLast7.toLocaleString()} ${startsLast7 === 1 ? 'response' : 'responses'} started this week`);
  if (inReview) facts.push(`${inReview.toLocaleString()} waiting for review`);
  return (
    <div className="au-greet" data-testid="dashboard-greeting">
      <p className="au-greet-hello">
        {now ? partOfDay(now.getHours()) : 'Welcome'}
        {first ? (
          <>
            , <span className="au-aurora-text">{first}</span>
          </>
        ) : null}
      </p>
      <p className="au-greet-sub muted small">
        {now ? now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) : '\u00a0'}
        {facts.length ? ` · ${facts.join(' · ')}` : ''}
      </p>
    </div>
  );
}
