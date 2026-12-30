/**
 * Settings > Email (ADR 0074): the events that can send a notification email, their default templates and
 * the template language. Pure functions (no database), so they are tested on their own.
 *
 * A template is plain text with {{placeholders}}. Unknown placeholders are refused when saving, so a typo
 * never reaches a respondent. Values are inserted as plain text; line breaks are removed from the subject.
 */
import { z } from 'zod';

export const EMAIL_EVENT_KEYS = [
  'respondent_complete',
  'survey_live',
  'survey_hold',
  'survey_closed',
  'quota_full',
  'target_reached',
  'completes_milestone',
] as const;
export type EmailEventKey = (typeof EMAIL_EVENT_KEYS)[number];

/** Who an event can go to: the respondent (thank-you emails) or the survey team. */
export type EventAudience = 'respondent' | 'team';

export interface EmailEventDef {
  key: EmailEventKey;
  label: string;
  description: string;
  audience: EventAudience;
  placeholders: string[];
  subject: string;
  body: string;
}

const COMMON = ['organization.name', 'survey.title', 'survey.id', 'project.name', 'date'];
const TEAM = [...COMMON, 'survey.url'];

export const EMAIL_EVENTS: Record<EmailEventKey, EmailEventDef> = {
  respondent_complete: {
    key: 'respondent_complete',
    label: 'Thank-you email to the respondent',
    description:
      'Sent to the respondent when they complete a survey. The address is the answer to the survey\'s first email question (an open question with the Email format), or the "email" variable on the survey link.',
    audience: 'respondent',
    placeholders: [...COMMON, 'respondent.id'],
    subject: 'Thank you for completing {{survey.title}}',
    body: 'Hello,\n\nThank you for taking part in "{{survey.title}}". Your answers have been received.\n\nYour reference: {{respondent.id}}\n\nKind regards,\n{{organization.name}}',
  },
  survey_live: {
    key: 'survey_live',
    label: 'Survey launched (Live)',
    description: 'Sent to the survey team when a survey is published for the first time or set back to Live.',
    audience: 'team',
    placeholders: [...TEAM, 'status'],
    subject: '{{survey.title}} is live',
    body: 'The survey "{{survey.title}}" ({{project.name}}) is now live and accepting respondents.\n\nOpen it: {{survey.url}}',
  },
  survey_hold: {
    key: 'survey_hold',
    label: 'Survey put on hold',
    description: 'Sent to the survey team when a survey is set to Hold.',
    audience: 'team',
    placeholders: [...TEAM, 'status'],
    subject: '{{survey.title}} is on hold',
    body: 'The survey "{{survey.title}}" ({{project.name}}) was put on hold. New respondents cannot start it until it is live again.\n\nOpen it: {{survey.url}}',
  },
  survey_closed: {
    key: 'survey_closed',
    label: 'Survey closed',
    description: 'Sent to the survey team when a survey is closed.',
    audience: 'team',
    placeholders: [...TEAM, 'status', 'completes'],
    subject: '{{survey.title}} is closed',
    body: 'The survey "{{survey.title}}" ({{project.name}}) was closed with {{completes}} completes.\n\nOpen it: {{survey.url}}',
  },
  quota_full: {
    key: 'quota_full',
    label: 'Quota full alert',
    description: 'Sent to the survey team when a quota cell reaches its target.',
    audience: 'team',
    placeholders: [...TEAM, 'quota.label', 'quota.target'],
    subject: 'Quota full: {{quota.label}} ({{survey.title}})',
    body: 'The quota "{{quota.label}}" in "{{survey.title}}" reached its target of {{quota.target}}. Further respondents in this cell are sent to the quota-full page.\n\nOpen it: {{survey.url}}',
  },
  target_reached: {
    key: 'target_reached',
    label: 'Completes target reached',
    description: 'Sent to the survey team when a survey reaches its completes target (the target set after publishing).',
    audience: 'team',
    placeholders: [...TEAM, 'completes', 'target'],
    subject: '{{survey.title}} reached its target ({{completes}} completes)',
    body: 'The survey "{{survey.title}}" reached its target of {{target}} completes. You may want to close it.\n\nOpen it: {{survey.url}}',
  },
  completes_milestone: {
    key: 'completes_milestone',
    label: 'Every N completes',
    description: 'Sent to the survey team each time a survey passes another N completes (100, 200, 300… with N = 100).',
    audience: 'team',
    placeholders: [...TEAM, 'completes'],
    subject: '{{survey.title}}: {{completes}} completes',
    body: 'The survey "{{survey.title}}" has {{completes}} completes.\n\nOpen it: {{survey.url}}',
  },
};

export const MAX_EXTRA_RECIPIENTS = 10;
export const DEFAULT_MILESTONE = 100;

const email = z.string().trim().toLowerCase().max(254).email('is not an email address');

/** One event's saved setting. Subject/body left empty mean the default template. */
export const eventSettingSchema = z.object({
  enabled: z.boolean().default(false),
  /** Team events: people with access to the survey's project (admins included). */
  team: z.boolean().default(true),
  /** Team events: every organization admin. */
  admins: z.boolean().default(false),
  extra: z.array(email).max(MAX_EXTRA_RECIPIENTS, `at most ${MAX_EXTRA_RECIPIENTS} addresses`).default([]),
  subject: z.string().max(200).default(''),
  body: z.string().max(5000).default(''),
  /** completes_milestone only. */
  every: z.number().int().min(1).max(100000).default(DEFAULT_MILESTONE),
});
export type EventSetting = z.infer<typeof eventSettingSchema>;

/** The saved settings of every event, with defaults for events never saved. Bad stored values fall back. */
export function readEventSettings(stored: unknown): Record<EmailEventKey, EventSetting> {
  const obj = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  return Object.fromEntries(
    EMAIL_EVENT_KEYS.map((k) => {
      const p = eventSettingSchema.safeParse(obj[k] ?? {});
      return [k, p.success ? p.data : eventSettingSchema.parse({})];
    }),
  ) as Record<EmailEventKey, EventSetting>;
}

const PLACEHOLDER = /\{\{\s*([a-z]+(?:\.[a-z]+)?)\s*\}\}/gi;

/** Placeholders used in a template that the event does not know, or []. */
export function unknownPlaceholders(key: EmailEventKey, text: string): string[] {
  const known = new Set(EMAIL_EVENTS[key].placeholders);
  const out = new Set<string>();
  for (const m of text.matchAll(PLACEHOLDER)) if (!known.has(m[1]!)) out.add(m[1]!);
  // A lone "{{" or "}}" is most likely a broken placeholder.
  const stripped = text.replace(PLACEHOLDER, '');
  if (/\{\{|\}\}/.test(stripped)) out.add('{{…}}');
  return [...out];
}

/** Fills the placeholders. Missing values become an empty string. */
export function fill(text: string, values: Record<string, string | number | null | undefined>): string {
  return text.replace(PLACEHOLDER, (_, name: string) => {
    const v = values[name];
    return v === null || v === undefined ? '' : String(v);
  });
}

/** The subject and text of an event's email, from the saved templates or the defaults. */
export function renderEmail(
  key: EmailEventKey,
  setting: Pick<EventSetting, 'subject' | 'body'>,
  values: Record<string, string | number | null | undefined>,
): { subject: string; text: string } {
  const def = EMAIL_EVENTS[key];
  const subject = fill(setting.subject.trim() || def.subject, values)
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 250);
  const text = fill(setting.body.trim() ? setting.body : def.body, values).slice(0, 10000);
  return { subject: subject || def.label, text };
}

/** Sample values for the template preview on the settings page. */
export const SAMPLE_VALUES: Record<string, string> = {
  'organization.name': 'Acme Research',
  'survey.title': 'Customer satisfaction 2027',
  'survey.id': 'cm123example',
  'survey.url': 'https://studio.example.com/surveys/cm123example',
  'project.name': 'CSAT wave 1',
  date: '30 Dec 2026',
  status: 'Live',
  completes: '200',
  target: '500',
  'quota.label': 'Women 18-34',
  'quota.target': '100',
  'respondent.id': 'R-48213',
};

/**
 * Which event a platform event is, if any. `survey.published` counts only the first publish (the survey
 * goes from Draft to Live); later publishes of a live survey send nothing.
 */
export function eventFor(event: string, data: Record<string, unknown>): EmailEventKey | 'response_complete' | null {
  if (event === 'response.finished') return data.status === 'complete' ? 'response_complete' : null;
  if (event === 'survey.published') return data.firstPublish === true ? 'survey_live' : null;
  if (event === 'survey.status_changed') {
    if (data.to === 'LIVE') return 'survey_live';
    if (data.to === 'PAUSED') return 'survey_hold';
    if (data.to === 'CLOSED') return 'survey_closed';
    return null;
  }
  if (event === 'quota.full') return 'quota_full';
  return null;
}

/** Status names as the studio shows them. */
export const STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'Hold', CLOSED: 'Closed' };

const EMAIL_RE = /^[^@\s<>"(),;:]+@[^@\s<>"(),;:]+\.[A-Za-z]{2,}$/;
export const isEmail = (v: unknown): v is string => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v.trim());
