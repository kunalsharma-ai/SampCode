/**
 * Greetings (Kunal 2026-12-31, ADR 0095): what an organization's greeting manager stores, and how it is
 * checked. Kept on `Tenant.greetingSettings` (JSON). The studio keeps the built-in message library and the
 * visual styles (apps/studio/lib/greetings); the API stores only the organization's own choices:
 *
 *   - per category: on/off, which roles get it, the visual style, how often (daily and welcome-back);
 *   - the organization's own messages (add, edit, archive), optionally limited to a time of day and dates;
 *   - built-in messages an administrator hid;
 *   - special occasions (festivals, company days) with their dates, look and words.
 *
 * Keep CATEGORIES, STYLES and OCCASION_THEMES in step with apps/studio/lib/greetings/types.ts.
 */
import { randomUUID } from 'node:crypto';
import type { RoleName } from '../auth/auth.types';

export const CATEGORIES = [
  'login',
  'first_time',
  'daily',
  'welcome_back',
  'achievement',
  'occasion',
  'survey_created',
  'survey_launched',
  'plan',
] as const;
export type GreetingCategory = (typeof CATEGORIES)[number];

export const STYLES = ['aurora', 'sky', 'terminal', 'blueprint', 'trophy', 'festival', 'launch', 'constellation'] as const;
export type GreetingStyle = (typeof STYLES)[number];

export const OCCASION_THEMES = ['fireworks', 'lanterns', 'confetti', 'aurora'] as const;
export type OccasionTheme = (typeof OCCASION_THEMES)[number];

export const TIMES = ['any', 'morning', 'afternoon', 'evening', 'night'] as const;
export type GreetingTime = (typeof TIMES)[number];

export const FREQUENCIES = ['session', 'day', 'week'] as const;
export type GreetingFrequency = (typeof FREQUENCIES)[number];

const ROLES: RoleName[] = ['ADMIN', 'PROGRAMMER', 'VIEWER', 'INTERVIEWER'];

export interface CategorySettings {
  enabled: boolean;
  roles: RoleName[];
  /** null: the category's own look. */
  style: GreetingStyle | null;
  frequency: GreetingFrequency;
  /** Built-in message ids an administrator hid. */
  hiddenBuiltIns: string[];
}

export interface GreetingMessage {
  id: string;
  category: GreetingCategory;
  title: string;
  subtitle: string;
  time: GreetingTime;
  /** YYYY-MM-DD, inclusive; empty: no limit. */
  startsOn: string;
  endsOn: string;
  archived: boolean;
  updatedAt: string;
}

export interface Occasion {
  id: string;
  name: string;
  /** YYYY-MM-DD, inclusive. With `yearly`, only month and day count. */
  startsOn: string;
  endsOn: string;
  yearly: boolean;
  theme: OccasionTheme;
  title: string;
  subtitle: string;
  roles: RoleName[];
  archived: boolean;
  updatedAt: string;
}

export interface GreetingSettings {
  categories: Record<GreetingCategory, CategorySettings>;
  messages: GreetingMessage[];
  occasions: Occasion[];
  /** Built-in occasions: New Year's Eve and Day, and account and organization anniversaries. */
  builtInOccasions: boolean;
  /** Days away before "welcome back" is used. */
  welcomeBackDays: number;
}

export const MAX_MESSAGES = 200;
export const MAX_OCCASIONS = 50;
const TITLE_MAX = 120;
const SUBTITLE_MAX = 240;

/** Who gets each category unless the organization says otherwise. */
const DEFAULT_ROLES: Record<GreetingCategory, RoleName[]> = {
  login: [...ROLES],
  first_time: ['ADMIN', 'PROGRAMMER', 'INTERVIEWER', 'VIEWER'],
  daily: [...ROLES],
  welcome_back: ['ADMIN', 'PROGRAMMER', 'INTERVIEWER'],
  achievement: ['ADMIN', 'PROGRAMMER'],
  occasion: [...ROLES],
  survey_created: ['ADMIN', 'PROGRAMMER'],
  survey_launched: ['ADMIN', 'PROGRAMMER'],
  plan: ['ADMIN'],
};

export function defaultSettings(): GreetingSettings {
  return {
    categories: Object.fromEntries(
      CATEGORIES.map((c) => [
        c,
        {
          enabled: true,
          roles: [...DEFAULT_ROLES[c]],
          style: null,
          frequency: c === 'welcome_back' ? 'session' : 'day',
          hiddenBuiltIns: [],
        } satisfies CategorySettings as CategorySettings,
      ]),
    ) as unknown as Record<GreetingCategory, CategorySettings>,
    messages: [],
    occasions: [],
    builtInOccasions: true,
    welcomeBackDays: 3,
  };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  (list as readonly unknown[]).includes(v) ? (v as T) : fallback;
const roles = (v: unknown, fallback: RoleName[]) => (Array.isArray(v) ? ROLES.filter((r) => v.includes(r)) : [...fallback]);
const date = (v: unknown) => (typeof v === 'string' && DATE.test(v) && !Number.isNaN(Date.parse(v)) ? v : '');

/** Stored or sent settings, read tolerantly: unknown keys dropped, missing values from the defaults. */
export function sanitizeSettings(raw: unknown): GreetingSettings {
  const base = defaultSettings();
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const cats = (v.categories && typeof v.categories === 'object' ? v.categories : {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  for (const c of CATEGORIES) {
    const s = cats[c];
    if (!s || typeof s !== 'object') continue;
    base.categories[c] = {
      enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
      roles: roles(s.roles, DEFAULT_ROLES[c]),
      style: s.style === null || s.style === undefined ? null : oneOf(s.style, STYLES, 'aurora'),
      frequency: oneOf(s.frequency, FREQUENCIES, base.categories[c].frequency),
      hiddenBuiltIns: Array.isArray(s.hiddenBuiltIns)
        ? [...new Set(s.hiddenBuiltIns.filter((x): x is string => typeof x === 'string' && x.length <= 60))].slice(0, 300)
        : [],
    };
  }
  const now = new Date().toISOString();
  base.messages = (Array.isArray(v.messages) ? v.messages : []).slice(0, MAX_MESSAGES).flatMap((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    const title = str(o.title, TITLE_MAX);
    if (!title) return [];
    return [
      {
        id: typeof o.id === 'string' && /^[\w-]{1,60}$/.test(o.id) ? o.id : randomUUID(),
        category: oneOf(o.category, CATEGORIES, 'daily'),
        title,
        subtitle: str(o.subtitle, SUBTITLE_MAX),
        time: oneOf(o.time, TIMES, 'any'),
        startsOn: date(o.startsOn),
        endsOn: date(o.endsOn),
        archived: o.archived === true,
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
      },
    ];
  });
  base.occasions = (Array.isArray(v.occasions) ? v.occasions : []).slice(0, MAX_OCCASIONS).flatMap((m) => {
    const o = (m ?? {}) as Record<string, unknown>;
    const name = str(o.name, 60);
    const startsOn = date(o.startsOn);
    if (!name || !startsOn) return [];
    const endsOn = date(o.endsOn) || startsOn;
    return [
      {
        id: typeof o.id === 'string' && /^[\w-]{1,60}$/.test(o.id) ? o.id : randomUUID(),
        name,
        startsOn,
        endsOn: endsOn < startsOn && o.yearly !== true ? startsOn : endsOn,
        yearly: o.yearly === true,
        theme: oneOf(o.theme, OCCASION_THEMES, 'fireworks'),
        title: str(o.title, TITLE_MAX) || name,
        subtitle: str(o.subtitle, SUBTITLE_MAX),
        roles: roles(o.roles, ROLES),
        archived: o.archived === true,
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
      },
    ];
  });
  base.builtInOccasions = typeof v.builtInOccasions === 'boolean' ? v.builtInOccasions : true;
  const days = Number(v.welcomeBackDays);
  base.welcomeBackDays = Number.isInteger(days) && days >= 1 && days <= 60 ? days : 3;
  return base;
}

/** Problems with settings an administrator sends (empty: fine). */
export function validateSettings(raw: unknown): Array<{ path: string; message: string }> {
  const issues: Array<{ path: string; message: string }> = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [{ path: '', message: 'Send the greeting settings as an object' }];
  const v = raw as Record<string, unknown>;
  if (v.categories !== undefined && (typeof v.categories !== 'object' || v.categories === null || Array.isArray(v.categories)))
    issues.push({ path: 'categories', message: 'categories must be an object' });
  else
    for (const k of Object.keys((v.categories ?? {}) as object))
      if (!(CATEGORIES as readonly string[]).includes(k)) issues.push({ path: `categories.${k}`, message: 'Unknown greeting category' });
  if (v.messages !== undefined) {
    if (!Array.isArray(v.messages)) issues.push({ path: 'messages', message: 'messages must be a list' });
    else {
      if (v.messages.length > MAX_MESSAGES) issues.push({ path: 'messages', message: `Up to ${MAX_MESSAGES} messages` });
      v.messages.forEach((m, i) => {
        const o = (m ?? {}) as Record<string, unknown>;
        if (typeof o.title !== 'string' || !o.title.trim()) issues.push({ path: `messages.${i}.title`, message: 'Write the greeting' });
        else if (o.title.trim().length > TITLE_MAX) issues.push({ path: `messages.${i}.title`, message: `Up to ${TITLE_MAX} characters` });
        if (typeof o.subtitle === 'string' && o.subtitle.trim().length > SUBTITLE_MAX)
          issues.push({ path: `messages.${i}.subtitle`, message: `Up to ${SUBTITLE_MAX} characters` });
        if (!(CATEGORIES as readonly unknown[]).includes(o.category))
          issues.push({ path: `messages.${i}.category`, message: 'Pick a category' });
        for (const k of ['startsOn', 'endsOn'] as const)
          if (o[k] && !date(o[k])) issues.push({ path: `messages.${i}.${k}`, message: 'Use a date like 2027-01-31' });
        if (date(o.startsOn) && date(o.endsOn) && date(o.endsOn) < date(o.startsOn))
          issues.push({ path: `messages.${i}.endsOn`, message: 'The end date is before the start date' });
      });
    }
  }
  if (v.occasions !== undefined) {
    if (!Array.isArray(v.occasions)) issues.push({ path: 'occasions', message: 'occasions must be a list' });
    else {
      if (v.occasions.length > MAX_OCCASIONS) issues.push({ path: 'occasions', message: `Up to ${MAX_OCCASIONS} occasions` });
      v.occasions.forEach((m, i) => {
        const o = (m ?? {}) as Record<string, unknown>;
        if (typeof o.name !== 'string' || !o.name.trim()) issues.push({ path: `occasions.${i}.name`, message: 'Name the occasion' });
        if (!date(o.startsOn)) issues.push({ path: `occasions.${i}.startsOn`, message: 'Pick the date' });
        if (o.endsOn && !date(o.endsOn)) issues.push({ path: `occasions.${i}.endsOn`, message: 'Use a date like 2027-01-31' });
        if (o.yearly !== true && date(o.startsOn) && date(o.endsOn) && date(o.endsOn) < date(o.startsOn))
          issues.push({ path: `occasions.${i}.endsOn`, message: 'The end date is before the start date' });
      });
    }
  }
  if (v.welcomeBackDays !== undefined) {
    const d = Number(v.welcomeBackDays);
    if (!Number.isInteger(d) || d < 1 || d > 60) issues.push({ path: 'welcomeBackDays', message: 'Between 1 and 60 days' });
  }
  return issues;
}

/** What one member receives: categories they get, live messages and occasions for their role. */
export function settingsFor(s: GreetingSettings, role: RoleName) {
  const categories = Object.fromEntries(
    CATEGORIES.map((c) => {
      const cs = s.categories[c];
      return [
        c,
        { enabled: cs.enabled && cs.roles.includes(role), style: cs.style, frequency: cs.frequency, hiddenBuiltIns: cs.hiddenBuiltIns },
      ];
    }),
  );
  return {
    categories,
    messages: s.messages.filter((m) => !m.archived).map(({ archived: _a, updatedAt: _u, ...m }) => m),
    occasions: s.occasions
      .filter((o) => !o.archived && o.roles.includes(role))
      .map(({ archived: _a, updatedAt: _u, roles: _r, ...o }) => o),
    builtInOccasions: s.builtInOccasions,
    welcomeBackDays: s.welcomeBackDays,
  };
}

// ---- The member's own greeting preferences (User.preferences.greetings) --------------------------------

export const LEVELS = ['cinematic', 'light', 'off'] as const;
export type GreetingLevel = (typeof LEVELS)[number];

export interface GreetingPrefs {
  /** cinematic: full welcome after sign-in and animated cards; light: small calm cards only; off: none. */
  level: GreetingLevel;
  /** Sounds are off until the member turns them on. */
  sound: boolean;
  /** 0-100. */
  volume: number;
}

/** Bookkeeping kept next to the preferences (never sent back as settings). */
export interface GreetingState {
  lastVisitAt?: string;
  /** Milestone ids already celebrated (or already reached when greetings arrived, so never celebrated late). */
  celebrated?: string[];
  /** Plan code last seen, to greet a new plan once. */
  plan?: string;
}

export function sanitizePrefs(raw: unknown): GreetingPrefs {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const vol = Number(v.volume);
  return {
    level: oneOf(v.level, LEVELS, 'cinematic'),
    sound: v.sound === true,
    volume: Number.isFinite(vol) ? Math.max(0, Math.min(100, Math.round(vol))) : 40,
  };
}

/** Milestones, in order, from real counts only. */
export const MILESTONES: Array<{ id: string; reached: (c: MilestoneCounts) => boolean }> = [
  { id: 'first_survey', reached: (c) => c.surveys >= 1 },
  { id: 'first_launch', reached: (c) => c.published >= 1 },
  { id: 'first_complete', reached: (c) => c.completes >= 1 },
  { id: 'completes_100', reached: (c) => c.completes >= 100 },
  { id: 'completes_1000', reached: (c) => c.completes >= 1_000 },
  { id: 'completes_10000', reached: (c) => c.completes >= 10_000 },
  { id: 'completes_100000', reached: (c) => c.completes >= 100_000 },
  { id: 'published_10', reached: (c) => c.published >= 10 },
  { id: 'published_50', reached: (c) => c.published >= 50 },
];
export interface MilestoneCounts {
  surveys: number;
  published: number;
  completes: number;
}
export const MILESTONE_IDS = new Set(MILESTONES.map((m) => m.id));
