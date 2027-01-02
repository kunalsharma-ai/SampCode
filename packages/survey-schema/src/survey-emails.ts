/**
 * Branded survey lifecycle emails (ADR 0104): one template per panel brand and email kind, written as plain
 * text with {{variables}}, turned into safe, table-based HTML that mail apps show well on desktop and phones.
 *
 * Safety: templates never contain HTML. Every piece of text (template and variable values) is escaped, links
 * are only http(s) or mailto, and a paragraph whose optional variable has no value is left out, so a person
 * never sees "{{reward}}" or "about  minutes". Reward wording only goes out in the reward email, which the
 * API sends only for responses that were reviewed and accepted.
 */
import { z } from 'zod';
import { PANEL_BRANDS, panelAudience, type PanelId } from './experience.js';

export const SURVEY_EMAIL_KINDS = [
  'invitation',
  'reminder_1',
  'reminder_2',
  'final_reminder',
  'completion',
  'reward',
  'cancellation',
  'reschedule',
  'expiry',
  'custom',
] as const;
export type SurveyEmailKind = (typeof SURVEY_EMAIL_KINDS)[number];

export const SURVEY_EMAIL_KIND_INFO: Record<SurveyEmailKind, { name: string; when: string; link: boolean }> = {
  invitation: { name: 'Invitation', when: 'First email of a wave, with the personal survey link.', link: true },
  reminder_1: { name: 'Reminder 1', when: 'First reminder to people who have not finished.', link: true },
  reminder_2: { name: 'Reminder 2', when: 'Second reminder (when a wave sends three or more).', link: true },
  final_reminder: { name: 'Final reminder', when: 'The last reminder of a wave.', link: true },
  completion: { name: 'Completion thank you', when: 'After a complete, when the thank-you email is on in Notifications.', link: false },
  reward: { name: 'Reward approved', when: 'Only to completes that were reviewed and accepted, when you send it.', link: false },
  cancellation: { name: 'Survey cancelled', when: 'Sent from a wave when a survey is cancelled.', link: false },
  reschedule: { name: 'New date', when: 'Sent from a wave when the survey date changes.', link: true },
  expiry: { name: 'Survey closed', when: 'Sent from a wave to people who did not finish when it closes.', link: false },
  custom: { name: 'Custom message', when: 'Your own message to a wave.', link: true },
};

/** Variables a template may use. `optional`: a paragraph with no value for it is left out. */
export const SURVEY_EMAIL_VARIABLES = [
  { key: 'first_name', label: 'First name', optional: false, sample: 'Alex' },
  { key: 'survey_title', label: 'Survey title', optional: false, sample: 'Electric vehicles and you' },
  { key: 'minutes', label: 'Minutes to complete', optional: true, sample: '8' },
  { key: 'reward', label: 'Reward text', optional: true, sample: '50 points' },
  { key: 'deadline', label: 'Closing date', optional: true, sample: '15 January 2027' },
  { key: 'new_date', label: 'New date', optional: true, sample: '20 January 2027' },
  { key: 'panel_name', label: 'Panel name', optional: false, sample: '' },
  { key: 'support_email', label: 'Support email', optional: true, sample: '' },
] as const;
export type SurveyEmailVariable = (typeof SURVEY_EMAIL_VARIABLES)[number]['key'];
export type SurveyEmailValues = Partial<Record<SurveyEmailVariable, string | number | null | undefined>>;

const text = (max: number) => z.string().max(max);
export const surveyEmailTemplateSchema = z.object({
  subject: text(200).min(1),
  preheader: text(200).default(''),
  heading: text(200).default(''),
  body: text(4000).min(1),
  /** Button text; empty = no button (the link then appears as a text link where the kind needs one). */
  button: text(60).default(''),
});
export type SurveyEmailTemplate = z.infer<typeof surveyEmailTemplateSchema>;

export const SURVEY_EMAIL_BRANDS = ['t2o', 'mfr', 'mho', 'none'] as const;
export type SurveyEmailBrand = (typeof SURVEY_EMAIL_BRANDS)[number];

/** What an organization saved: only the templates it changed. */
export const surveyEmailSetSchema = z.partialRecord(
  z.enum(SURVEY_EMAIL_BRANDS),
  z.partialRecord(z.enum(SURVEY_EMAIL_KINDS), surveyEmailTemplateSchema),
);
export type SurveyEmailSet = z.infer<typeof surveyEmailSetSchema>;

const SIGN_OFF = 'Thank you,\nThe {{panel_name}} team';
const CONFIDENTIAL = 'Your answers are confidential and used for research purposes only.';

const BASE: Record<SurveyEmailKind, SurveyEmailTemplate> = {
  invitation: {
    subject: '{{first_name}}, a new survey is waiting for you',
    preheader: 'Share your opinion in {{survey_title}}.',
    heading: 'A new survey for you',
    body: `Hi {{first_name}},\n\nWe would like your opinion in a new survey: {{survey_title}}.\n\nIt takes about {{minutes}} minutes.\n\nReward for completing it: {{reward}}.\n\nThe survey closes on {{deadline}}.\n\n${CONFIDENTIAL}\n\n${SIGN_OFF}`,
    button: 'Start the survey',
  },
  reminder_1: {
    subject: 'Reminder: {{survey_title}} is still open',
    preheader: 'Your opinion still counts.',
    heading: 'Your opinion still counts',
    body: `Hi {{first_name}},\n\nA friendly reminder that the survey {{survey_title}} is still open for you.\n\nIt takes about {{minutes}} minutes.\n\nThe survey closes on {{deadline}}.\n\n${SIGN_OFF}`,
    button: 'Continue to the survey',
  },
  reminder_2: {
    subject: 'Still time to share your opinion',
    preheader: '{{survey_title}} is waiting for your answers.',
    heading: 'There is still time',
    body: `Hi {{first_name}},\n\nWe have not received your answers to {{survey_title}} yet, and we would really like to hear from you.\n\nIt takes about {{minutes}} minutes.\n\nThe survey closes on {{deadline}}.\n\n${SIGN_OFF}`,
    button: 'Take the survey',
  },
  final_reminder: {
    subject: 'Last reminder: {{survey_title}}',
    preheader: 'This is the last reminder for this survey.',
    heading: 'Last reminder',
    body: `Hi {{first_name}},\n\nThis is the last reminder we will send for {{survey_title}}.\n\nThe survey closes on {{deadline}}.\n\n${SIGN_OFF}`,
    button: 'Take the survey now',
  },
  completion: {
    subject: 'Thank you for completing {{survey_title}}',
    preheader: 'Your answers have been recorded.',
    heading: 'Thank you!',
    body: `Hi {{first_name}},\n\nThank you for completing {{survey_title}}. Your answers have been recorded.\n\nWhere a reward applies, it is confirmed only after your response has been reviewed.\n\n${SIGN_OFF}`,
    button: '',
  },
  reward: {
    subject: 'Your response to {{survey_title}} was approved',
    preheader: 'Reward: {{reward}}.',
    heading: 'Response approved',
    body: `Hi {{first_name}},\n\nGood news: your response to {{survey_title}} has been reviewed and approved.\n\nReward: {{reward}}.\n\nQuestions? Write to {{support_email}}.\n\n${SIGN_OFF}`,
    button: '',
  },
  cancellation: {
    subject: '{{survey_title}} has been cancelled',
    preheader: 'The survey link no longer works.',
    heading: 'This survey has been cancelled',
    body: `Hi {{first_name}},\n\nThe survey {{survey_title}} has been cancelled, so the link in our earlier email no longer works.\n\nWe are sorry for any inconvenience, and thank you for your time and interest.\n\n${SIGN_OFF}`,
    button: '',
  },
  reschedule: {
    subject: 'New date for {{survey_title}}',
    preheader: 'The survey now opens on {{new_date}}.',
    heading: 'The survey has a new date',
    body: `Hi {{first_name}},\n\nThe survey {{survey_title}} has moved. It now opens on {{new_date}}.\n\nYour personal link stays the same.\n\n${SIGN_OFF}`,
    button: 'Open the survey',
  },
  expiry: {
    subject: '{{survey_title}} has closed',
    preheader: 'Thank you for your interest.',
    heading: 'This survey has closed',
    body: `Hi {{first_name}},\n\nThe survey {{survey_title}} has now closed, so its link no longer works.\n\nThank you for your interest.\n\n${SIGN_OFF}`,
    button: '',
  },
  custom: {
    subject: 'A message about {{survey_title}}',
    preheader: '',
    heading: 'A message from {{panel_name}}',
    body: `Hi {{first_name}},\n\nWrite your message here.\n\n${SIGN_OFF}`,
    button: 'Open the survey',
  },
};

/** The built-in template (MFR's completion note mentions points only as "a reward", never an amount). */
export function defaultSurveyEmail(_brand: SurveyEmailBrand, kind: SurveyEmailKind): SurveyEmailTemplate {
  return { ...BASE[kind] };
}

/** The template in use: the organization's saved one, else the built-in one. */
export function surveyEmailTemplate(
  set: SurveyEmailSet | null | undefined,
  brand: SurveyEmailBrand,
  kind: SurveyEmailKind,
): SurveyEmailTemplate {
  const saved = set?.[brand]?.[kind];
  const parsed = saved ? surveyEmailTemplateSchema.safeParse(saved) : null;
  return parsed?.success ? parsed.data : defaultSurveyEmail(brand, kind);
}

const VAR = /\{\{\s*([a-z_]+)\s*\}\}/g;
const KNOWN = new Set<string>(SURVEY_EMAIL_VARIABLES.map((v) => v.key));

/** Problems to fix before saving: unknown variables and a missing button on kinds that carry the link. */
export function surveyEmailProblems(t: SurveyEmailTemplate, kind: SurveyEmailKind): string[] {
  const out: string[] = [];
  for (const field of ['subject', 'preheader', 'heading', 'body'] as const)
    for (const m of t[field].matchAll(VAR)) if (!KNOWN.has(m[1]!)) out.push(`Unknown variable {{${m[1]}}} in ${field}.`);
  if (SURVEY_EMAIL_KIND_INFO[kind].link && !t.button.trim()) out.push('Add button text: this email carries the survey link.');
  if (/<[a-z!/]/i.test(t.body)) out.push('Write plain text: HTML tags are shown as text, not used.');
  return [...new Set(out)];
}

export interface SurveyEmailBrandInfo {
  name: string;
  website?: string;
  supportEmail?: string;
  /** Absolute URL of a PNG logo, or none. */
  logoUrl?: string;
  logoAlt?: string;
  accent: string;
  accent2: string;
  ink: string;
  soft: string;
  greeting: string;
}

/** Colours, logo and contact of a brand; `own` fills in for surveys without a panel. */
export function surveyEmailBrand(
  brand: SurveyEmailBrand,
  audience: string | undefined,
  assetBase: string,
  own: { name: string; supportEmail?: string | null } = { name: 'Our research team' },
): SurveyEmailBrandInfo {
  if (brand === 'none')
    return {
      name: own.name,
      supportEmail: own.supportEmail ?? undefined,
      accent: '#3f5bd8',
      accent2: '#1c2434',
      ink: '#1c2434',
      soft: '#f5f6f9',
      greeting: 'there',
    };
  const p = PANEL_BRANDS[brand as PanelId];
  const a = panelAudience(brand as PanelId, audience)!;
  return {
    name: p.name,
    website: p.website,
    supportEmail: p.supportEmail,
    logoUrl: safeUrl(`${assetBase.replace(/\/$/, '')}${p.logoPng}`),
    logoAlt: p.logoAlt,
    accent: a.accent,
    accent2: a.accent2,
    ink: a.ink,
    soft: a.soft,
    greeting: a.greeting,
  };
}

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Only http(s) and mailto links; anything else is dropped. */
export function safeUrl(u: string | undefined | null): string | undefined {
  if (!u) return undefined;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' || url.protocol === 'mailto:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

const COLOR = /^#[0-9a-f]{6}$/i;
const color = (c: string, fallback: string) => (COLOR.test(c) ? c : fallback);

interface Filled {
  text: string;
  missing: boolean;
}

/** Fill variables into plain text. Values are plain text too (escaped later). */
function fill(s: string, values: Record<string, string>): Filled {
  let missing = false;
  const out = s.replace(VAR, (_m, key: string) => {
    const v = values[key];
    if (v === undefined || v === '') {
      missing = true;
      return '';
    }
    return v;
  });
  return { text: out, missing };
}

export interface RenderedSurveyEmail {
  subject: string;
  preheader: string;
  html: string;
  text: string;
}

/**
 * Render a template for one person. `link` is the personal survey link (kinds with a button), `unsubscribeUrl`
 * the opt-out link. Optional variables without a value remove their paragraph; required ones fall back
 * (first name: the audience's greeting, survey title: "our survey", panel name: the brand).
 */
export function renderSurveyEmail(
  t: SurveyEmailTemplate,
  kind: SurveyEmailKind,
  brand: SurveyEmailBrandInfo,
  values: SurveyEmailValues,
  links: { link?: string; unsubscribeUrl?: string } = {},
): RenderedSurveyEmail {
  const clean = (v: unknown) => (v === undefined || v === null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, 200));
  const vals: Record<string, string> = {};
  for (const v of SURVEY_EMAIL_VARIABLES) vals[v.key] = clean(values[v.key]);
  vals.first_name ||= brand.greeting || 'there';
  vals.survey_title ||= 'our survey';
  vals.panel_name ||= brand.name;
  vals.support_email ||= brand.supportEmail ?? '';

  const line = (s: string) => fill(s, vals).text.replace(/\s+/g, ' ').trim();
  const subject = line(t.subject) || brand.name;
  const preheader = line(t.preheader);
  const heading = line(t.heading);
  const paragraphs = t.body
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => fill(p.trim(), vals))
    .filter((p) => p.text.trim() && !p.missing)
    .map((p) => p.text.trim());

  const link = KIND_NEEDS_LINK(kind) ? safeUrl(links.link) : undefined;
  const unsubscribe = safeUrl(links.unsubscribeUrl);
  const accent = color(brand.accent, '#3f5bd8');
  const ink = color(brand.ink, '#1c2434');
  const soft = color(brand.soft, '#f5f6f9');
  const button = link && t.button.trim() ? line(t.button) : '';
  const support = vals.support_email && safeUrl(`mailto:${vals.support_email}`) ? vals.support_email : '';
  const site = safeUrl(brand.website);

  const p = (s: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${ink};">${escapeHtml(s).replace(/\n/g, '<br>')}</p>`;
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(subject)}</title>
<style>@media (max-width:620px){.sc-wrap{width:100%!important}.sc-pad{padding:24px 20px!important}.sc-h1{font-size:24px!important}.sc-btn a{display:block!important}}</style></head>
<body style="margin:0;padding:0;background:${soft};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${soft};"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" class="sc-wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="height:6px;background:${accent};font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td class="sc-pad" style="padding:28px 40px 8px;">${
    brand.logoUrl
      ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${escapeHtml(brand.logoAlt ?? brand.name)}" height="40" style="display:block;height:40px;width:auto;border:0;">`
      : `<div style="font-size:18px;font-weight:bold;color:${ink};">${escapeHtml(brand.name)}</div>`
  }</td></tr>
<tr><td class="sc-pad" style="padding:16px 40px 8px;">${
    heading
      ? `<h1 class="sc-h1" style="margin:0 0 20px;font-size:28px;line-height:1.25;color:${ink};font-weight:bold;">${escapeHtml(heading)}</h1>`
      : ''
  }${paragraphs.map(p).join('')}${
    button
      ? `<table role="presentation" class="sc-btn" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td align="center" bgcolor="${accent}" style="border-radius:999px;background:${accent};"><a href="${escapeHtml(link!)}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 32px;font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:999px;">${escapeHtml(button)}</a></td></tr></table>
<p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:#6b7280;">If the button does not work, copy this link into your browser:<br><a href="${escapeHtml(link!)}" style="color:${accent};word-break:break-all;">${escapeHtml(link!)}</a></p>`
      : link
        ? `<p style="margin:0 0 20px;font-size:16px;"><a href="${escapeHtml(link)}" style="color:${accent};word-break:break-all;">${escapeHtml(link)}</a></p>`
        : ''
  }</td></tr>
<tr><td class="sc-pad" style="padding:20px 40px 28px;border-top:1px solid #eceef3;font-size:12px;line-height:1.6;color:#6b7280;">
This email was sent by ${escapeHtml(brand.name)} about a research survey.${
    support ? ` Questions? <a href="mailto:${escapeHtml(support)}" style="color:${accent};">${escapeHtml(support)}</a>` : ''
  }${site ? `<br><a href="${escapeHtml(site)}" style="color:${accent};">${escapeHtml(site.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a>` : ''}${
    unsubscribe ? `<br><a href="${escapeHtml(unsubscribe)}" style="color:#6b7280;">Unsubscribe from these emails</a>` : ''
  }
</td></tr></table></td></tr></table></body></html>`;

  const textParts = [heading, ...paragraphs];
  if (link) textParts.push(`${button || 'Survey link'}: ${link}`);
  const foot = [
    `Sent by ${brand.name} about a research survey.`,
    support ? `Questions? ${support}` : '',
    unsubscribe ? `Unsubscribe: ${unsubscribe}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return { subject, preheader, html, text: `${textParts.filter(Boolean).join('\n\n')}\n\n--\n${foot}` };
}

const KIND_NEEDS_LINK = (k: SurveyEmailKind) => SURVEY_EMAIL_KIND_INFO[k].link;

/** Sample values for previews and test emails. */
export function sampleSurveyEmailValues(brand: SurveyEmailBrandInfo): SurveyEmailValues {
  const out: SurveyEmailValues = {};
  for (const v of SURVEY_EMAIL_VARIABLES) out[v.key] = v.sample;
  out.panel_name = brand.name;
  out.support_email = brand.supportEmail ?? '';
  return out;
}

/** Which reminder template a reminder uses: the last one is the final reminder. */
export function reminderKind(reminderNumber: number, maxReminders: number): SurveyEmailKind {
  if (reminderNumber >= maxReminders) return 'final_reminder';
  return reminderNumber <= 1 ? 'reminder_1' : 'reminder_2';
}
