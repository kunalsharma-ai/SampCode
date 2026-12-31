'use client';
/**
 * Kunal 2026-12-30: a customizable dashboard. Every information card can be shown or hidden, and the cards
 * in the main column can be made narrower or wider (a 12-column grid). The welcome banner ("Build,
 * program, test & launch surveys smarter with AI") and the Surveys list also have their own X, so everyday
 * users can close them and focus on the survey status. "Customize" on the dashboard brings any card back,
 * and "Reset to default" undoes every change. Remembered per user in this browser (localStorage), like the
 * left menu layout.
 */
import { useCallback, useEffect, useState } from 'react';

/** small = a third, half, large = two thirds, full = the whole main column. */
export type CardWidth = 'small' | 'half' | 'large' | 'full';
export const WIDTH_LABEL: Record<CardWidth, string> = { small: 'Small (1/3)', half: 'Half', large: 'Large (2/3)', full: 'Full width' };
export const WIDTH_SPAN: Record<CardWidth, number> = { small: 4, half: 6, large: 8, full: 12 };

export interface DashboardCard {
  id: string;
  label: string;
  /** main = the wide left column; rail = the narrow right column (show/hide only, its width is fixed). */
  area: 'main' | 'rail';
  width: CardWidth;
  /** Widths the card can take, narrowest first; a card's content needs some room. */
  widths: CardWidth[];
  /** Off on the default dashboard (Customize shows it). */
  hidden?: boolean;
}

const WIDE: CardWidth[] = ['half', 'large', 'full'];
const ANY: CardWidth[] = ['small', 'half', 'large', 'full'];

/**
 * In page order. Kunal 2026-12-31 (dashboard master prompt: "a premium research control centre, not a collection of
 * information cards"): the default dashboard is the command centre (header with quick actions, performance band,
 * activity, attention, recent surveys, timeline). Every older card is still here, off by default, and comes back
 * with one tick under Customize, so nothing is removed.
 */
export const DASHBOARD_CARDS: DashboardCard[] = [
  { id: 'command', label: 'Greeting and quick actions', area: 'main', width: 'full', widths: ['full'] },
  { id: 'band', label: 'Business performance', area: 'main', width: 'full', widths: ['full'] },
  { id: 'activity', label: 'Survey activity', area: 'main', width: 'large', widths: ['large', 'full'] },
  { id: 'attention', label: 'Needs attention', area: 'main', width: 'small', widths: ['small', 'half', 'full'] },
  { id: 'surveys', label: 'Recent surveys', area: 'main', width: 'large', widths: ['large', 'full'] },
  { id: 'timeline', label: 'Activity timeline', area: 'main', width: 'small', widths: ['small', 'half', 'full'] },
  // Kunal 2026-12-31 (ease of use): big plain-language tasks.
  { id: 'start', label: 'What would you like to do today?', area: 'main', width: 'full', widths: ['large', 'full'], hidden: true },
  { id: 'glance', label: 'At a glance', area: 'main', width: 'full', widths: ['large', 'full'], hidden: true },
  { id: 'next', label: 'Your surveys, and what to do next', area: 'main', width: 'full', widths: ['large', 'full'], hidden: true },
  { id: 'welcome', label: 'Welcome banner', area: 'main', width: 'full', widths: ['large', 'full'], hidden: true },
  { id: 'kpis', label: 'Key numbers', area: 'main', width: 'full', widths: WIDE, hidden: true },
  { id: 'status', label: 'Surveys by status', area: 'main', width: 'full', widths: WIDE, hidden: true },
  { id: 'journey', label: 'Survey journey', area: 'main', width: 'full', widths: WIDE, hidden: true },
  { id: 'trend', label: 'Survey performance', area: 'main', width: 'large', widths: WIDE, hidden: true },
  { id: 'funnel', label: 'Respondent journey', area: 'main', width: 'small', widths: ANY, hidden: true },
  { id: 'statusMix', label: 'Response overview', area: 'main', width: 'small', widths: ANY, hidden: true },
  { id: 'devices', label: 'Device distribution', area: 'main', width: 'small', widths: ANY, hidden: true },
  { id: 'reach', label: 'Global reach', area: 'main', width: 'small', widths: ANY, hidden: true },
  { id: 'capabilities', label: 'Create, program, test & launch', area: 'main', width: 'full', widths: WIDE, hidden: true },
  { id: 'copilot', label: 'AI Copilot', area: 'rail', width: 'full', widths: ['full'], hidden: true },
  { id: 'recent', label: 'Recent surveys (side box)', area: 'rail', width: 'full', widths: ['full'], hidden: true },
];
const BY_ID = new Map(DASHBOARD_CARDS.map((c) => [c.id, c]));

type Overrides = Record<string, { hidden?: boolean; width?: CardWidth }>;

const key = (userId?: string) => `sampcode.dashboard.layout${userId ? `.${userId}` : ''}`;

/** Drops unknown cards and widths a card can't take, so an old or edited entry can't break the page. */
function clean(raw: unknown): Overrides {
  const out: Overrides = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const card = BY_ID.get(id);
    if (!card || !v || typeof v !== 'object') continue;
    const { hidden, width } = v as { hidden?: unknown; width?: unknown };
    const entry: Overrides[string] = {};
    // Only a choice that differs from the card's default is kept (a default-off card can be switched on).
    if (typeof hidden === 'boolean' && hidden !== !!card.hidden) entry.hidden = hidden;
    if (typeof width === 'string' && card.widths.includes(width as CardWidth) && width !== card.width) entry.width = width as CardWidth;
    if (entry.hidden !== undefined || entry.width) out[id] = entry;
  }
  return out;
}

function read(userId?: string): Overrides | null {
  try {
    const raw = window.localStorage.getItem(key(userId));
    return raw === null ? null : clean(JSON.parse(raw));
  } catch {
    return null;
  }
}

function save(layout: Overrides, userId?: string) {
  try {
    const raw = JSON.stringify(layout);
    // The per-user entry is the real one; the plain entry is read before the user is known, so a closed
    // card does not flash on every page load.
    if (userId) window.localStorage.setItem(key(userId), raw);
    window.localStorage.setItem(key(), raw);
  } catch {
    // Private mode or storage full: the choice lasts for this page only.
  }
}

export function useDashboardLayout(userId?: string) {
  const [layout, setLayout] = useState<Overrides>({});
  useEffect(() => {
    // A user without their own entry (a new user) gets the default dashboard, welcome banner included.
    setLayout((userId ? read(userId) : read()) ?? {});
  }, [userId]);

  const update = useCallback(
    (id: string, change: { hidden?: boolean; width?: CardWidth }) => {
      setLayout((prev) => {
        const next = clean({ ...prev, [id]: { ...prev[id], ...change } });
        save(next, userId);
        return next;
      });
    },
    [userId],
  );
  const reset = useCallback(() => {
    setLayout({});
    save({}, userId);
  }, [userId]);

  const shown = useCallback((id: string) => !(layout[id]?.hidden ?? BY_ID.get(id)?.hidden ?? false), [layout]);
  const width = useCallback((id: string): CardWidth => layout[id]?.width ?? BY_ID.get(id)?.width ?? 'full', [layout]);
  return {
    shown,
    width,
    setShown: (id: string, on: boolean) => update(id, { hidden: !on }),
    setWidth: (id: string, w: CardWidth) => update(id, { width: w }),
    reset,
    /** How many cards differ from the default dashboard (shown as a count on the Customize button). */
    changed: Object.keys(layout).length,
  };
}
