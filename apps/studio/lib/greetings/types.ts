/**
 * Greetings (Kunal 2026-12-31, ADR 0095): shared types. Keep CATEGORIES, STYLES and OCCASION_THEMES in step with
 * apps/api/src/users/greetings.ts.
 */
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

/** Visual styles. Every category has its own by default; the greeting manager can pick another. */
export const STYLES = ['aurora', 'sky', 'terminal', 'blueprint', 'trophy', 'festival', 'launch', 'constellation'] as const;
export type GreetingStyle = (typeof STYLES)[number];

export const OCCASION_THEMES = ['fireworks', 'lanterns', 'confetti', 'aurora'] as const;
export type OccasionTheme = (typeof OCCASION_THEMES)[number];

export const TIMES = ['any', 'morning', 'afternoon', 'evening', 'night'] as const;
export type GreetingTime = (typeof TIMES)[number];
export type PartOfDay = Exclude<GreetingTime, 'any'>;

export const FREQUENCIES = ['session', 'day', 'week'] as const;
export type GreetingFrequency = (typeof FREQUENCIES)[number];

export type Role = 'ADMIN' | 'PROGRAMMER' | 'VIEWER' | 'INTERVIEWER';

export type GreetingLevel = 'cinematic' | 'light' | 'off';
export interface GreetingPrefs {
  level: GreetingLevel;
  sound: boolean;
  volume: number;
}
export const DEFAULT_PREFS: GreetingPrefs = { level: 'cinematic', sound: false, volume: 40 };

export interface CustomMessage {
  id: string;
  category: GreetingCategory;
  title: string;
  subtitle: string;
  time: GreetingTime;
  startsOn: string;
  endsOn: string;
}

export interface CustomOccasion {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  yearly: boolean;
  theme: OccasionTheme;
  title: string;
  subtitle: string;
}

/** The organization's settings as one member receives them (GET /api/me/greetings). */
export interface MemberSettings {
  categories: Record<
    GreetingCategory,
    { enabled: boolean; style: GreetingStyle | null; frequency: GreetingFrequency; hiddenBuiltIns: string[] }
  >;
  messages: CustomMessage[];
  occasions: CustomOccasion[];
  builtInOccasions: boolean;
  welcomeBackDays: number;
}

/** Facts from real data (GET /api/me/greetings). */
export interface GreetingContext {
  name: string;
  organization: string;
  role: Role;
  firstVisit: boolean;
  lastVisitAt: string | null;
  daysAway: number | null;
  accountCreatedAt: string;
  organizationCreatedAt: string;
  counts: { surveys: number; published: number; completes: number };
  responsesSince: number | null;
  lastSurvey: { id: string; name: string; status: string; responsesSince: number | null } | null;
  milestones: string[];
  plan: { code: string; name: string; changed: { from: string } | null };
}

export interface GreetingData {
  settings: MemberSettings;
  prefs: GreetingPrefs;
  context: GreetingContext;
}

/** The full settings an administrator edits (GET/PUT /api/tenant/greetings). */
export interface AdminSettings {
  categories: Record<
    GreetingCategory,
    { enabled: boolean; roles: Role[]; style: GreetingStyle | null; frequency: GreetingFrequency; hiddenBuiltIns: string[] }
  >;
  messages: Array<CustomMessage & { archived: boolean; updatedAt: string }>;
  occasions: Array<CustomOccasion & { roles: Role[]; archived: boolean; updatedAt: string }>;
  builtInOccasions: boolean;
  welcomeBackDays: number;
}

export type GreetingSound = 'welcome' | 'celebrate' | 'occasion' | 'launch';
export type LogoMotion = 'reveal' | 'orbit' | 'pulse' | 'burst' | 'trace';

/** One greeting, ready to show. */
export interface Greeting {
  key: string;
  category: GreetingCategory;
  style: GreetingStyle;
  /** stage: full screen after sign-in; card: small corner card; ribbon: inline strip inside a page. */
  variant: 'stage' | 'card' | 'ribbon';
  eyebrow: string;
  title: string;
  subtitle: string;
  part: PartOfDay;
  logo: LogoMotion;
  sound: GreetingSound | null;
  /** Occasion look (festival style). */
  theme?: OccasionTheme;
  /** Achievement badge. */
  badge?: { label: string; value: string };
  /** Terminal-style lines, from real data. */
  lines?: string[];
  /** A next step: a page to open, or `create` for the Create survey dialog. */
  action?: { label: string; href?: string; create?: boolean };
  /** Built-in or custom message id (so it is not repeated soon). */
  messageId: string;
  /** Milestones this greeting celebrates (sent back as seen). */
  milestones?: string[];
  /** Name of the occasion (for the remembered "shown today"). */
  occasionId?: string;
}

export const CATEGORY_LABELS: Record<GreetingCategory, { label: string; help: string }> = {
  login: { label: 'After signing in', help: 'The welcome right after someone signs in.' },
  first_time: { label: 'First visit', help: 'The very first time a member opens SampCode.' },
  daily: { label: 'Daily greeting', help: 'Good morning, afternoon or evening, at most once a day.' },
  welcome_back: { label: 'Welcome back', help: 'After some days away, with the survey they last worked on.' },
  achievement: { label: 'Milestones', help: 'First survey, first launch, first complete, 100 / 1,000 / 10,000 completes…' },
  occasion: { label: 'Special occasions', help: 'New Year, account and organization anniversaries, and your own occasions.' },
  survey_created: { label: 'Survey created', help: 'A short strip when a new survey opens for the first time.' },
  survey_launched: { label: 'Survey launched', help: 'A short celebration when a survey is published for the first time.' },
  plan: { label: 'Plan changes', help: 'When the organization moves to a new plan (administrators).' },
};

export const STYLE_LABELS: Record<GreetingStyle, string> = {
  aurora: 'Aurora (logo and northern lights)',
  sky: 'Sky (changes with the time of day)',
  terminal: 'Terminal (typed lines)',
  blueprint: 'Blueprint (survey being drawn)',
  trophy: 'Trophy (badge and light rays)',
  festival: 'Festival (fireworks, lanterns or confetti)',
  launch: 'Launch (rocket and orbit)',
  constellation: 'Constellation (connected stars)',
};

/** The look each category has unless the greeting manager picks another. */
export const DEFAULT_STYLE: Record<GreetingCategory, GreetingStyle> = {
  login: 'aurora',
  first_time: 'blueprint',
  daily: 'sky',
  welcome_back: 'terminal',
  achievement: 'trophy',
  occasion: 'festival',
  survey_created: 'blueprint',
  survey_launched: 'launch',
  plan: 'constellation',
};
