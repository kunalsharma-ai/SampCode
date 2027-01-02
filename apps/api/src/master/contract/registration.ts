/* eslint-disable no-control-regex -- the contract refuses control characters on purpose */
// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import { z } from 'zod';

/** The one registration form of all Samp applications and the Sampledge website. See docs/registration-contract.md. */

export const FIELD_KINDS = ['text', 'textarea', 'email', 'phone', 'country', 'url', 'select', 'multiselect', 'checkbox'] as const;
export const SECTIONS = ['personal', 'business', 'additional', 'agreements'] as const;
/** Without these nobody can get an account, so they cannot be switched off or made optional. */
export const CORE_FIELDS = ['name', 'email', 'company', 'terms', 'privacy'] as const;
/** Never a field: passwords belong to the sign-in service alone. */
const SECRET = /pass(word|code|phrase)|secret|\botp\b|\bpin\b|card.?number|\bcvv\b/i;

const label = z.string().trim().min(1, 'Enter a label').max(120);
export const registrationFieldSchema = z
  .object({
    /** Never changes once people have answered it. */
    key: z.string().regex(/^[a-z][a-zA-Z0-9]{0,39}$/, 'Use letters and numbers, starting with a small letter'),
    label,
    section: z.enum(SECTIONS),
    kind: z.enum(FIELD_KINDS),
    required: z.boolean(),
    enabled: z.boolean().default(true),
    help: z.string().trim().max(300).nullable().default(null),
    /** For select and multiselect. The value is stored, the label is shown. */
    options: z
      .array(z.object({ value: z.string().trim().min(1).max(80), label }))
      .max(100)
      .default([]),
    /** The longest answer, in characters. */
    max: z.number().int().min(1).max(2000).default(200),
  })
  .superRefine((f, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const choice = f.kind === 'select' || f.kind === 'multiselect';
    if (choice && !f.options.length) issue('options', 'Add at least one choice');
    if (!choice && f.options.length) issue('options', 'Only a field with choices can have them');
    if (new Set(f.options.map((o) => o.value)).size !== f.options.length) issue('options', 'Two choices are the same');
    if (SECRET.test(f.key.replace(/([A-Z])/g, ' $1')) || SECRET.test(f.label))
      issue('label', 'Passwords and card details cannot be asked for here');
  });
export type RegistrationField = z.infer<typeof registrationFieldSchema>;

export const registrationFormSchema = z
  .object({
    /** Changes with every saved change. */
    version: z.string().min(1).max(200),
    /** The same for every application, in the order they are shown. */
    fields: z.array(registrationFieldSchema).max(60),
    /** Further questions of single applications, by application key. Shown only to people who choose that application. */
    applications: z.record(z.string().max(64), z.array(registrationFieldSchema).max(30)).default({}),
  })
  .superRefine((form, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: 'custom', message });
    const common = new Set(form.fields.map((f) => f.key));
    if (common.size !== form.fields.length) issue('Two fields have the same key');
    for (const k of CORE_FIELDS)
      if (!form.fields.some((f) => f.key === k && f.enabled && f.required)) issue(`The field ${k} must stay switched on and required`);
    for (const [key, kind] of Object.entries({ email: 'email', terms: 'checkbox', privacy: 'checkbox', name: 'text', company: 'text' }))
      if (form.fields.some((f) => f.key === key && f.kind !== kind)) issue(`The field ${key} cannot change its kind`);
    for (const [app, list] of Object.entries(form.applications)) {
      if (new Set(list.map((f) => f.key)).size !== list.length) issue(`Two fields of ${app} have the same key`);
      for (const f of list) if (common.has(f.key)) issue(`${app} asks for ${f.key}, which the common form already has`);
    }
  });
export type RegistrationForm = z.infer<typeof registrationFormSchema>;

/** Answers by field key. A multiselect is a list, a checkbox is true or false, everything else is text. */
export const registrationAnswersSchema = z
  .record(z.string().max(40), z.union([z.string().max(2000), z.boolean(), z.array(z.string().max(80)).max(100)]))
  .refine((a) => Object.keys(a).length <= 100, 'Too many answers');
export type RegistrationAnswers = z.infer<typeof registrationAnswersSchema>;

/** The fields to show for the chosen applications. */
export const fieldsFor = (form: RegistrationForm, apps: string[] = []): RegistrationField[] =>
  [...form.fields, ...apps.flatMap((a) => (Object.hasOwn(form.applications, a) ? form.applications[a]! : []))].filter((f) => f.enabled);

/** The same pattern as z.email(), written out because the website has a copy of these rules without zod. */
const EMAIL = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
/** The one set of rules for every form. Gives the cleaned answers, or a message for each wrong field. Answers nobody asked for are dropped. */
export function checkAnswers(
  fields: RegistrationField[],
  given: RegistrationAnswers,
): { ok: true; answers: RegistrationAnswers } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const answers: RegistrationAnswers = {};
  for (const f of fields) {
    const raw = Object.hasOwn(given, f.key) ? given[f.key] : undefined;
    const wrong = (m: string) => {
      errors[f.key] = m;
    };
    if (f.kind === 'checkbox') {
      if (f.required && raw !== true) wrong(f.section === 'agreements' ? 'Please accept this to continue.' : 'Please tick this.');
      else answers[f.key] = raw === true;
      continue;
    }
    if (f.kind === 'multiselect') {
      const list = Array.isArray(raw) ? [...new Set(raw)] : [];
      if (f.required && !list.length) wrong(`Choose at least one: ${f.label}.`);
      else if (list.some((v) => !f.options.some((o) => o.value === v))) wrong('Choose from the list.');
      else if (list.length) answers[f.key] = list;
      continue;
    }
    let v = (typeof raw === 'string' ? raw : '')
      .replace(f.kind === 'textarea' ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ')
      .trim();
    if (!v) {
      if (f.required) wrong(`${f.label} is needed.`);
      continue;
    }
    if (f.key === 'company' && v.length < 2) {
      wrong('Enter your company name.');
      continue;
    }
    if (v.length > f.max) {
      wrong(`Use ${f.max} characters at most.`);
      continue;
    }
    if (/[<>]/.test(v) && f.kind !== 'textarea') {
      wrong('Leave out < and >.');
      continue;
    }
    if (f.kind === 'email') {
      v = v.toLowerCase();
      if (v.length > 254 || !EMAIL.test(v)) {
        wrong('Enter a valid email address.');
        continue;
      }
    }
    if (f.kind === 'phone' && !/^\+?[\d\s().-]{6,30}$/.test(v)) {
      wrong('Enter a valid phone number.');
      continue;
    }
    if (f.kind === 'country' && !/^[A-Z]{2}$/.test(v)) {
      wrong('Choose a country.');
      continue;
    }
    if (f.kind === 'url') {
      if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
      let host = '';
      try {
        const u = new URL(v);
        host = u.username || u.password ? '' : u.hostname;
      } catch {
        /* not an address */
      }
      if (!/\.[a-z0-9-]{2,}$/i.test(host)) {
        wrong('Enter a web address such as www.example.com.');
        continue;
      }
    }
    if (f.kind === 'select' && !f.options.some((o) => o.value === v)) {
      wrong('Choose from the list.');
      continue;
    }
    answers[f.key] = v;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, answers };
}

const field = (
  key: string,
  text: string,
  section: (typeof SECTIONS)[number],
  kind: (typeof FIELD_KINDS)[number],
  required: boolean,
  more: Partial<RegistrationField> = {},
): RegistrationField => ({ key, label: text, section, kind, required, enabled: true, help: null, options: [], max: 200, ...more });
const choices = (...labels: string[]) =>
  labels.map((l) => ({
    value: l
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    label: l,
  }));

/** The form until somebody changes it in the Master Console. */
export const DEFAULT_REGISTRATION_FORM: RegistrationForm = {
  version: 'default',
  fields: [
    field('name', 'Full name', 'personal', 'text', true, { max: 120 }),
    field('email', 'Official email address', 'personal', 'email', true, { max: 254 }),
    field('phone', 'Mobile number', 'personal', 'phone', true, { max: 30 }),
    field('country', 'Country', 'personal', 'country', true, { max: 2 }),
    field('state', 'State', 'personal', 'text', false, { max: 80 }),
    field('city', 'City', 'personal', 'text', false, { max: 80 }),
    field('company', 'Company or organisation', 'business', 'text', true, { max: 120 }),
    field('website', 'Business website', 'business', 'url', false),
    field('industry', 'Industry', 'business', 'select', false, {
      options: choices(
        'Market research',
        'Technology',
        'Consulting',
        'Financial services',
        'Healthcare',
        'Education',
        'Retail and consumer goods',
        'Manufacturing',
        'Media and advertising',
        'Public sector',
        'Non-profit',
        'Other',
      ),
    }),
    field('businessType', 'Business type', 'business', 'select', false, {
      options: choices(
        'Private limited company',
        'Public limited company',
        'Limited liability partnership',
        'Partnership',
        'Sole proprietorship',
        'Government body',
        'Non-profit',
        'Individual or freelancer',
        'Other',
      ),
    }),
    field('designation', 'Designation', 'business', 'text', false, { max: 120 }),
    field('companySize', 'Company size', 'business', 'select', false, {
      options: [
        ['1-10', '1 to 10 people'],
        ['11-50', '11 to 50 people'],
        ['51-200', '51 to 200 people'],
        ['201-1000', '201 to 1,000 people'],
        ['1001+', 'More than 1,000 people'],
      ].map(([value, l]) => ({ value: value!, label: l! })),
    }),
    field('accountType', 'Account type', 'additional', 'select', false, { options: choices('Company', 'Individual') }),
    field('usage', 'What do you want to use it for?', 'additional', 'textarea', false, { max: 1000 }),
    field('requirements', 'Anything else we should know?', 'additional', 'textarea', false, { max: 1000 }),
    field('terms', 'I accept the terms and conditions', 'agreements', 'checkbox', true),
    field('privacy', 'I accept the privacy policy', 'agreements', 'checkbox', true),
  ],
  applications: {},
};
