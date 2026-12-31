/**
 * Greetings (ADR 0095): which greeting to show, if any. Pure functions (no browser objects), so the rules are easy
 * to follow and to test:
 *
 *   - at most one greeting when a session starts; the order of importance is first visit, special occasion,
 *     milestone, welcome back, plan change, then the sign-in welcome or the daily greeting;
 *   - a category the organization switched off (or not meant for the member's role) is skipped;
 *   - the daily greeting at most once a day (or week / session, as the greeting manager says); an occasion once a
 *     day; a milestone once ever (the server remembers); recent messages are not repeated;
 *   - every fact comes from the server's real data; a message whose placeholder has no value is not used.
 */
import { LIBRARY, MILESTONE_BADGES, type LibraryMessage } from './library';
import {
  DEFAULT_STYLE,
  type CustomMessage,
  type Greeting,
  type GreetingCategory,
  type GreetingData,
  type GreetingSound,
  type LogoMotion,
  type OccasionTheme,
  type PartOfDay,
} from './types';

export interface History {
  /** Last day (YYYY-MM-DD, local) each category or occasion was shown: `daily`, `occasion:new_year`… */
  shown: Record<string, string>;
  /** Message ids shown lately, newest last. */
  recent: string[];
}
export const EMPTY_HISTORY: History = { shown: {}, recent: [] };
const RECENT_MAX = 24;

export function partOfDay(hour: number): PartOfDay {
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

const pad = (n: number) => String(n).padStart(2, '0');
export const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthDay = (d: Date) => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Fill {placeholders}; null when one has no value (the message is then not used). */
export function fill(template: string, vars: Record<string, string | undefined>): string | null {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_m, k: string) => {
    const v = vars[k];
    if (v === undefined || v === '') {
      missing = true;
      return '';
    }
    return v;
  });
  return missing ? null : out;
}

export interface ActiveOccasion {
  id: string;
  /** Built-in occasion kind (nye, new_year, account_anniversary, org_anniversary); undefined for the organization's own. */
  kind?: string;
  name: string;
  theme: OccasionTheme;
  title?: string;
  subtitle?: string;
  years?: number;
}

function anniversary(createdAt: string, now: Date): number | null {
  const c = new Date(createdAt);
  if (Number.isNaN(c.getTime())) return null;
  const years = now.getFullYear() - c.getFullYear();
  return years >= 1 && monthDay(c) === monthDay(now) ? years : null;
}

/** Occasions happening today, from real dates only. */
export function activeOccasions(data: GreetingData, now: Date): ActiveOccasion[] {
  const out: ActiveOccasion[] = [];
  const md = monthDay(now);
  const today = localDay(now);
  for (const o of data.settings.occasions) {
    let on: boolean;
    if (o.yearly) {
      const from = o.startsOn.slice(5);
      const to = (o.endsOn || o.startsOn).slice(5);
      on = from <= to ? md >= from && md <= to : md >= from || md <= to;
    } else on = today >= o.startsOn && today <= (o.endsOn || o.startsOn);
    if (on) out.push({ id: o.id, name: o.name, theme: o.theme, title: o.title, subtitle: o.subtitle });
  }
  if (data.settings.builtInOccasions) {
    if (md === '12-31') out.push({ id: `nye-${now.getFullYear()}`, kind: 'nye', name: 'New Year’s Eve', theme: 'fireworks' });
    if (md === '01-01' || md === '01-02')
      out.push({ id: `new-year-${now.getFullYear()}`, kind: 'new_year', name: 'New Year', theme: 'fireworks' });
    const a = anniversary(data.context.accountCreatedAt, now);
    if (a) out.push({ id: `account-${a}`, kind: 'account_anniversary', name: 'SampCode anniversary', theme: 'confetti', years: a });
    const g = anniversary(data.context.organizationCreatedAt, now);
    if (g && data.context.role === 'ADMIN')
      out.push({ id: `org-${g}`, kind: 'org_anniversary', name: 'Organization anniversary', theme: 'lanterns', years: g });
  }
  return out;
}

interface Candidate {
  id: string;
  title: string;
  subtitle: string;
}

/** Messages of a category for now: built-ins (minus hidden ones) and the organization's own. */
function pool(
  data: GreetingData,
  category: GreetingCategory,
  part: PartOfDay,
  now: Date,
  filter?: (m: LibraryMessage) => boolean,
): Candidate[] {
  const hidden = new Set(data.settings.categories[category]?.hiddenBuiltIns ?? []);
  const timeOk = (t?: string) => !t || t === 'any' || t === part;
  const today = localDay(now);
  const builtIn = LIBRARY[category]
    .filter((m) => !hidden.has(m.id) && timeOk(m.time) && (!filter || filter(m)))
    .map((m) => ({ id: m.id, title: m.title, subtitle: m.subtitle ?? '' }));
  const own = data.settings.messages
    .filter(
      (m: CustomMessage) =>
        m.category === category && timeOk(m.time) && (!m.startsOn || today >= m.startsOn) && (!m.endsOn || today <= m.endsOn),
    )
    .map((m) => ({ id: `custom-${m.id}`, title: m.title, subtitle: m.subtitle }));
  return [...own, ...builtIn];
}

/** A message whose words can be filled, preferring ones not shown lately. */
function choose(cands: Candidate[], vars: Record<string, string | undefined>, history: History, rand: () => number) {
  const usable = cands.flatMap((c) => {
    const title = fill(c.title, vars);
    const subtitle = c.subtitle ? fill(c.subtitle, vars) : '';
    return title !== null && subtitle !== null ? [{ id: c.id, title, subtitle }] : [];
  });
  if (!usable.length) return null;
  const fresh = usable.filter((c) => !history.recent.includes(c.id));
  const list = fresh.length ? fresh : usable;
  // The organization's own messages first when there are fresh ones.
  const own = list.filter((c) => c.id.startsWith('custom-'));
  const from = own.length && rand() < 0.7 ? own : list;
  return from[Math.floor(rand() * from.length) % from.length] ?? null;
}

export function varsFor(data: GreetingData | null, now: Date, extra: Record<string, string | undefined> = {}) {
  const c = data?.context;
  const first = c?.name?.trim().split(/\s+/)[0];
  return {
    name: first || undefined,
    org: c?.organization || undefined,
    weekday: now.toLocaleDateString(undefined, { weekday: 'long' }),
    survey: c?.lastSurvey?.name,
    days: c?.daysAway ? String(c.daysAway) : undefined,
    count: c?.responsesSince ? c.responsesSince.toLocaleString() : undefined,
    plan: c?.plan.name,
    from: c?.plan.changed?.from,
    ...extra,
  };
}

const LOGO: Record<string, LogoMotion> = {
  aurora: 'reveal',
  sky: 'orbit',
  terminal: 'trace',
  blueprint: 'trace',
  trophy: 'pulse',
  festival: 'burst',
  launch: 'burst',
  constellation: 'orbit',
};

const EYEBROW: Record<PartOfDay, string> = { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night' };

function frame(
  data: GreetingData,
  category: GreetingCategory,
  msg: { id: string; title: string; subtitle: string },
  now: Date,
  variant: Greeting['variant'],
  sound: GreetingSound | null,
  extra: Partial<Greeting> = {},
): Greeting {
  const style = data.settings.categories[category]?.style ?? DEFAULT_STYLE[category];
  const part = partOfDay(now.getHours());
  return {
    key: `${category}:${msg.id}:${now.getTime()}`,
    category,
    style,
    variant,
    eyebrow: `${now.toLocaleDateString(undefined, { weekday: 'long' })} ${EYEBROW[part]}${data.context.organization ? ` · ${data.context.organization}` : ''}`,
    title: msg.title,
    subtitle: msg.subtitle,
    part,
    logo: LOGO[style] ?? 'reveal',
    sound,
    messageId: msg.id,
    ...extra,
  };
}

function due(history: History, key: string, frequency: 'session' | 'day' | 'week', now: Date): boolean {
  const last = history.shown[key];
  if (!last || frequency === 'session') return true;
  if (frequency === 'day') return last !== localDay(now);
  return now.getTime() - new Date(`${last}T00:00:00`).getTime() >= 7 * 86_400_000;
}

export interface DecideInput {
  data: GreetingData;
  now: Date;
  /** The member has just signed in (the full-screen welcome may play). */
  login: boolean;
  /** The member allows the full-screen welcome (Application view settings, "Welcome animation"). */
  stageAllowed: boolean;
  history: History;
  /** Skip the daily greeting (the dashboard already greets inline). */
  skipDaily?: boolean;
  rand?: () => number;
}

/** The one greeting for this moment, or null. */
export function decide({ data, now, login, stageAllowed, history, skipDaily, rand = Math.random }: DecideInput): Greeting | null {
  const { settings, context, prefs } = data;
  if (prefs.level === 'off') return null;
  const on = (c: GreetingCategory) => settings.categories[c]?.enabled !== false;
  const part = partOfDay(now.getHours());
  const variant: Greeting['variant'] = login && stageAllowed && prefs.level === 'cinematic' ? 'stage' : 'card';
  const vars = varsFor(data, now);

  // 1. First visit.
  if (context.firstVisit && on('first_time')) {
    const m = choose(pool(data, 'first_time', part, now), vars, history, rand);
    if (m)
      return frame(data, 'first_time', m, now, variant, 'welcome', {
        action: context.role === 'ADMIN' || context.role === 'PROGRAMMER' ? { label: 'Create my first survey', create: true } : undefined,
        lines: ['Write your questions', 'Test them in the QA lab', 'Launch and watch the answers arrive'],
      });
  }

  // 2. A special occasion today (once a day each).
  if (on('occasion')) {
    for (const o of activeOccasions(data, now)) {
      if (history.shown[`occasion:${o.id}`] === localDay(now)) continue;
      const ovars = { ...vars, occasion: o.name, years: o.years ? `${o.years} ${o.years === 1 ? 'year' : 'years'}` : undefined };
      let m: Candidate | null = null;
      if (o.kind)
        m = choose(
          pool(data, 'occasion', part, now, (lm) => lm.for === o.kind),
          ovars,
          history,
          rand,
        );
      else if (o.title)
        m = {
          id: `occasion-${o.id}`,
          title: fill(o.title, ovars) ?? o.title,
          subtitle: o.subtitle ? (fill(o.subtitle, ovars) ?? o.subtitle) : '',
        };
      // The organization's own occasion wording ({occasion} placeholder) can replace a built-in one.
      const own = choose(
        pool(data, 'occasion', part, now, () => false),
        ovars,
        history,
        rand,
      );
      if (own && o.kind && rand() < 0.5) m = own;
      if (m) return frame(data, 'occasion', m, now, variant, 'occasion', { theme: o.theme, occasionId: o.id });
    }
  }

  // 3. A milestone reached since the last visit (the biggest one; all of them are marked as seen).
  if (context.milestones.length && on('achievement')) {
    const top = context.milestones[context.milestones.length - 1] ?? '';
    const own = choose(
      pool(data, 'achievement', part, now, () => false),
      { ...vars, milestone: MILESTONE_BADGES[top]?.label },
      history,
      rand,
    );
    const m =
      own && rand() < 0.5
        ? own
        : (choose(
            pool(data, 'achievement', part, now, (lm) => lm.for === top),
            vars,
            history,
            rand,
          ) ?? own);
    if (m)
      return frame(data, 'achievement', m, now, variant, 'celebrate', { badge: MILESTONE_BADGES[top], milestones: context.milestones });
  }

  // 4. Welcome back after some days away, with real facts.
  if (on('welcome_back') && context.daysAway !== null && context.daysAway >= settings.welcomeBackDays) {
    const m = choose(pool(data, 'welcome_back', part, now), vars, history, rand);
    if (m) {
      const lines = [`Away for ${context.daysAway} ${context.daysAway === 1 ? 'day' : 'days'}`];
      if (context.responsesSince !== null)
        lines.push(`${context.responsesSince.toLocaleString()} new ${context.responsesSince === 1 ? 'response' : 'responses'} since then`);
      if (context.lastSurvey) lines.push(`Last worked on “${context.lastSurvey.name}”`);
      return frame(data, 'welcome_back', m, now, variant, 'welcome', {
        lines,
        action: context.lastSurvey ? { label: `Open ${context.lastSurvey.name}`, href: `/surveys/${context.lastSurvey.id}` } : undefined,
      });
    }
  }

  // 5. A new plan (administrators).
  if (context.plan.changed && on('plan')) {
    const m = choose(pool(data, 'plan', part, now), vars, history, rand);
    if (m) return frame(data, 'plan', m, now, variant, 'celebrate', { action: { label: 'See my plan', href: '/settings/plan' } });
  }

  // 6. Right after signing in: the sign-in welcome. Otherwise the daily greeting.
  if (login && on('login')) {
    const m = choose(pool(data, 'login', part, now), vars, history, rand);
    if (m) return frame(data, 'login', m, now, variant, 'welcome');
  }
  const daily = settings.categories.daily;
  if (!skipDaily && on('daily') && due(history, 'daily', daily?.frequency ?? 'day', now)) {
    const m = choose(pool(data, 'daily', part, now), vars, history, rand);
    if (m) return frame(data, 'daily', m, now, 'card', null);
  }
  return null;
}

/** A greeting for something the member just did (a new survey, a first launch). */
export function eventGreeting(
  kind: 'survey_created' | 'survey_launched',
  survey: string,
  data: GreetingData | null,
  history: History,
  now: Date,
  rand: () => number = Math.random,
): Greeting | null {
  if (data && (data.prefs.level === 'off' || data.settings.categories[kind]?.enabled === false)) return null;
  const vars = varsFor(data, now, { survey });
  const fallback: GreetingData = data ?? {
    settings: {
      categories: {} as GreetingData['settings']['categories'],
      messages: [],
      occasions: [],
      builtInOccasions: false,
      welcomeBackDays: 3,
    },
    prefs: { level: 'cinematic', sound: false, volume: 40 },
    context: {
      name: '',
      organization: '',
      role: 'PROGRAMMER',
      firstVisit: false,
      lastVisitAt: null,
      daysAway: null,
      accountCreatedAt: '',
      organizationCreatedAt: '',
      counts: { surveys: 0, published: 0, completes: 0 },
      responsesSince: null,
      lastSurvey: null,
      milestones: [],
      plan: { code: '', name: '', changed: null },
    },
  };
  // The member's very first survey or launch (from the session's real counts) is a milestone too.
  const counts = data?.context.counts;
  const milestone = !counts
    ? null
    : kind === 'survey_launched'
      ? counts.published === 0
        ? 'first_launch'
        : null
      : counts.surveys === 0
        ? 'first_survey'
        : null;
  const part = partOfDay(now.getHours());
  if (milestone && data && data.settings.categories.achievement?.enabled !== false && data.context.milestones.indexOf(milestone) === -1) {
    const first = choose(
      pool(fallback, 'achievement', part, now, (lm) => lm.for === milestone),
      vars,
      history,
      rand,
    );
    if (first)
      return frame(fallback, kind, first, now, 'ribbon', 'celebrate', { badge: MILESTONE_BADGES[milestone], milestones: [milestone] });
  }
  const m = choose(pool(fallback, kind, part, now), vars, history, rand);
  if (!m) return null;
  return frame(fallback, kind, m, now, 'ribbon', kind === 'survey_launched' ? 'launch' : null);
}

/** Remember that a greeting was shown. */
export function remember(history: History, g: Greeting, now: Date): History {
  const shown = { ...history.shown, [g.category]: localDay(now) };
  if (g.occasionId) shown[`occasion:${g.occasionId}`] = localDay(now);
  // A login or occasion greeting also covers today's daily greeting.
  if (g.category !== 'survey_created' && g.category !== 'survey_launched') shown.daily = localDay(now);
  const recent = [...history.recent.filter((id) => id !== g.messageId), g.messageId].slice(-RECENT_MAX);
  return { shown, recent };
}

/** A seeded random number (the same all day, so the dashboard line does not change on every visit). */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** The dashboard's short line of the day (from the daily messages: their second line, or a short first line). */
export function dailyLine(data: GreetingData | null, now: Date, userId: string): string | null {
  if (data && (data.prefs.level === 'off' || data.settings.categories.daily?.enabled === false)) return null;
  const part = partOfDay(now.getHours());
  const base: GreetingData = data ?? {
    settings: {
      categories: {} as GreetingData['settings']['categories'],
      messages: [],
      occasions: [],
      builtInOccasions: false,
      welcomeBackDays: 3,
    },
    prefs: { level: 'cinematic', sound: false, volume: 40 },
    context: {} as GreetingData['context'],
  };
  const vars = varsFor(data, now);
  const lines = pool(base, 'daily', part, now).flatMap((c) => {
    const text = c.subtitle
      ? fill(c.subtitle, vars)
      : /\{name\}|good (morning|afternoon|evening)/i.test(c.title)
        ? null
        : fill(c.title, vars);
    return text ? [text] : [];
  });
  if (!lines.length) return null;
  return lines[Math.floor(seeded(`${userId}:${localDay(now)}:${part}`)() * lines.length) % lines.length] ?? null;
}

/**
 * A preview for Settings: the greeting of a category as it would look, with the member's real name and organization
 * and sample values for the rest ("Brand tracker", 3 days…). Only ever shown on request, marked as a preview.
 */
export function previewGreeting(
  category: GreetingCategory,
  data: GreetingData | null,
  variant: Greeting['variant'],
  now: Date,
  override: { title?: string; subtitle?: string; style?: Greeting['style'] | null; theme?: OccasionTheme; messageId?: string } = {},
): Greeting {
  const sample = varsFor(data, now, {
    name: varsFor(data, now).name ?? 'Alex',
    org: data?.context.organization || 'Your organization',
    survey: data?.context.lastSurvey?.name ?? 'Brand tracker',
    days: '3',
    count: '128',
    plan: data?.context.plan.name ?? 'Business',
    from: 'Team',
    occasion: 'Founders’ Day',
    years: '2 years',
    milestone: 'Completes',
  });
  const part = partOfDay(now.getHours());
  const list = LIBRARY[category];
  const lib =
    (override.messageId ? list.find((m) => m.id === override.messageId) : undefined) ??
    list.find((m) => !m.time || m.time === part) ??
    list[0];
  const title = fill(override.title ?? lib?.title ?? 'Welcome', sample) ?? override.title ?? 'Welcome';
  const subtitle = fill(override.subtitle ?? lib?.subtitle ?? '', sample) ?? '';
  const base: GreetingData = data ?? {
    settings: {
      categories: {} as GreetingData['settings']['categories'],
      messages: [],
      occasions: [],
      builtInOccasions: false,
      welcomeBackDays: 3,
    },
    prefs: { level: 'cinematic', sound: false, volume: 40 },
    context: { organization: '' } as GreetingData['context'],
  };
  const styled: GreetingData = {
    ...base,
    settings: {
      ...base.settings,
      categories: {
        ...base.settings.categories,
        [category]: { ...base.settings.categories[category], style: override.style ?? base.settings.categories[category]?.style ?? null },
      },
    },
  };
  const extra: Partial<Greeting> = {};
  if (category === 'achievement') extra.badge = MILESTONE_BADGES[lib?.for ?? 'completes_100'] ?? MILESTONE_BADGES.completes_100;
  if (category === 'occasion') extra.theme = override.theme ?? 'fireworks';
  if (category === 'welcome_back') {
    extra.lines = ['Away for 3 days', '128 new responses since then', `Last worked on “${sample.survey}”`];
    extra.action = { label: `Open ${sample.survey}`, href: '/surveys' };
  }
  if (category === 'first_time') extra.lines = ['Write your questions', 'Test them in the QA lab', 'Launch and watch the answers arrive'];
  const sound: GreetingSound =
    category === 'achievement' || category === 'plan'
      ? 'celebrate'
      : category === 'occasion'
        ? 'occasion'
        : category === 'survey_launched'
          ? 'launch'
          : 'welcome';
  return frame(styled, category, { id: `preview-${lib?.id ?? category}`, title, subtitle }, now, variant, sound, extra);
}
