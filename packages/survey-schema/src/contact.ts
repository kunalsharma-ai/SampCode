/**
 * Checks for a company's contact details (Companies page, feedback 2026-12-19): name, contact person,
 * email, phone and country. The studio form and the API use the same rules, so what the form accepts the
 * API accepts too, and junk such as a 19-digit phone number or a phone from another country is refused
 * by both.
 *
 * Phone numbers are checked with libphonenumber-js (Google's phone number metadata): digits only, and
 * the right length and pattern for the chosen country. They are kept in international format, for
 * example "+91 98765 43210".
 */
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export interface CountryOption {
  /** ISO 3166-1 alpha-2 code, e.g. IN. */
  code: string;
  /** English name, e.g. India. This is what is stored on the company. */
  name: string;
  /** International calling code without the plus, e.g. 91. */
  dial: string;
}

let countries: CountryOption[] | null = null;

/** Every country that has phone numbers, by English name. */
export function countryOptions(): CountryOption[] {
  if (countries) return countries;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  countries = getCountries()
    .map((code) => ({ code, name: names.of(code) ?? code, dial: getCountryCallingCode(code) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
  return countries;
}

/** The country for a stored name ("India") or an ISO code ("IN"), case ignored. */
export function findCountry(value: string | null | undefined): CountryOption | null {
  const v = value?.trim().toLowerCase();
  if (!v) return null;
  return countryOptions().find((c) => c.name.toLowerCase() === v || c.code.toLowerCase() === v) ?? null;
}

export const CONTACT_LIMITS = {
  nameMin: 2,
  nameMax: 120,
  contactMin: 3,
  contactMax: 80,
  emailMax: 200,
  websiteMax: 300,
  addressMax: 500,
  notesMax: 2000,
  surveyTitleMax: 200,
  surveyFooterMax: 1000,
} as const;

// A company name: starts with a letter or digit; letters, digits, spaces and & . , ' ’ ( ) - / + only.
const COMPANY_NAME = /^[\p{L}\p{N}][\p{L}\p{N}\s&.,'’()\-/+]*$/u;
// A person: first and last name, letters with spaces, . ' ’ or - between them.
const PERSON_NAME = /^\p{L}[\p{L}.'’-]*(?:\s+\p{L}[\p{L}.'’-]*)+$/u;
// A practical email check (the API also runs zod's email check).
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
// Characters people type in phone numbers that are not part of the number.
const PHONE_SEPARATORS = /[\s().-]/g;

// A website: an optional http(s):// and a domain with a dot, then an optional path; no spaces.
const WEBSITE = /^(https?:\/\/)?([\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,}(:\d{1,5})?([/?#]\S*)?$/iu;
// Vendor ID used on links (vid=…) and the respondent id variable that ends vendor links.
export const VENDOR_CODE = /^[A-Za-z0-9_-]{1,40}$/;
export const UID_PARAM = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;

export type ContactField = 'name' | 'contactName' | 'email' | 'phone' | 'country' | 'website';
export type ContactErrors = Partial<Record<ContactField, string>>;

export interface ContactInput {
  name?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  website?: string | null;
}

const letters = (s: string) => (s.match(/\p{L}/gu) ?? []).length;

export function checkCompanyName(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return 'Enter a name.';
  if (v.length < CONTACT_LIMITS.nameMin) return `Use at least ${CONTACT_LIMITS.nameMin} characters.`;
  if (v.length > CONTACT_LIMITS.nameMax) return `Use at most ${CONTACT_LIMITS.nameMax} characters.`;
  if (!COMPANY_NAME.test(v)) return "Use letters, digits, spaces and & . , ' ( ) - / + only.";
  if (letters(v) < 2) return 'A name needs at least 2 letters.';
  return null;
}

export function checkContactName(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return 'Enter the contact person.';
  if (v.length < CONTACT_LIMITS.contactMin) return `Use at least ${CONTACT_LIMITS.contactMin} characters.`;
  if (v.length > CONTACT_LIMITS.contactMax) return `Use at most ${CONTACT_LIMITS.contactMax} characters.`;
  if (!PERSON_NAME.test(v)) return "Enter a first and last name, letters only (spaces, . ' - allowed).";
  return null;
}

export function checkEmail(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return 'Enter an email address.';
  if (v.length > CONTACT_LIMITS.emailMax) return `Use at most ${CONTACT_LIMITS.emailMax} characters.`;
  if (!EMAIL.test(v)) return 'Enter a valid email address, like name@company.com.';
  return null;
}

export function checkCountry(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return 'Choose a country.';
  return findCountry(raw) ? null : 'Choose a country from the list.';
}

export function checkWebsite(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return 'Enter the website.';
  if (v.length > CONTACT_LIMITS.websiteMax) return `Use at most ${CONTACT_LIMITS.websiteMax} characters.`;
  if (!WEBSITE.test(v)) return 'Enter a website address, like www.company.com or https://company.com.';
  return null;
}

export function checkVendorCode(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return 'A vendor needs a vendor ID (used on links as vid=…).';
  if (!VENDOR_CODE.test(v)) return 'Use up to 40 letters, digits, _ or - only.';
  return null;
}

export function checkUidParam(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return null;
  if (!UID_PARAM.test(v)) return 'Letters, digits or _ only, starting with a letter (e.g. uid, pid, rid).';
  return null;
}

/** A vendor redirect end link: http:// or https://, at most 2000 characters. */
export function checkRedirectUrl(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? '';
  if (!v) return null;
  if (v.length > 2000) return 'Use at most 2000 characters.';
  if (!/^https?:\/\/\S+$/i.test(v)) return 'Must start with http:// or https:// and have no spaces.';
  return null;
}

/**
 * Checks a phone number for a country. Returns the number in international format, or an error.
 * Spaces, dashes, dots and brackets are allowed while typing; anything else that is not a digit (or
 * a leading +) is refused.
 */
export function checkPhone(
  raw: string | null | undefined,
  country: string | null | undefined,
): { ok: true; value: string } | { ok: false; error: string } {
  const v = (raw ?? '').trim();
  if (!v) return { ok: false, error: 'Enter a phone number.' };
  const compact = v.replace(PHONE_SEPARATORS, '');
  if (!/^\+?\d+$/.test(compact)) return { ok: false, error: 'Use digits only (an international number may start with +).' };
  const c = findCountry(country);
  if (!c) return { ok: false, error: 'Choose the country first: the number is checked against it.' };
  const parsed = parsePhoneNumberFromString(compact, c.code as CountryCode);
  if (compact.startsWith('+') && parsed && parsed.countryCallingCode !== c.dial)
    return { ok: false, error: `This number starts with +${parsed.countryCallingCode}, but ${c.name} uses +${c.dial}.` };
  if (!parsed || !parsed.isValid())
    return { ok: false, error: `Not a valid ${c.name} (+${c.dial}) phone number: check the number of digits.` };
  return { ok: true, value: parsed.formatInternational() };
}

/**
 * All checks of the client/vendor form. `required` lists the fields that must be filled; fields that
 * are not required are still checked when they are filled. A phone number needs its country.
 */
export function checkCompanyContact(input: ContactInput, required: readonly ContactField[]): ContactErrors {
  const errors: ContactErrors = {};
  const filled = (v: string | null | undefined) => !!v?.trim();
  const need = (f: ContactField) => required.includes(f);

  const name = checkCompanyName(input.name);
  if (name) errors.name = name;
  if (need('contactName') || filled(input.contactName)) {
    const e = checkContactName(input.contactName);
    if (e) errors.contactName = e;
  }
  if (need('email') || filled(input.email)) {
    const e = checkEmail(input.email);
    if (e) errors.email = e;
  }
  if (need('country') || filled(input.country) || filled(input.phone)) {
    const e = checkCountry(input.country);
    if (e) errors.country = filled(input.phone) && !filled(input.country) ? 'Choose the country of the phone number.' : e;
  }
  if (need('phone') || filled(input.phone)) {
    const r = checkPhone(input.phone, input.country);
    if (!r.ok && !(errors.country && filled(input.phone))) errors.phone = r.error;
  }
  if (need('website') || filled(input.website)) {
    const e = checkWebsite(input.website);
    if (e) errors.website = e;
  }
  return errors;
}

/**
 * Fields every company must have on the Companies form (clients and, since issue #134, vendors too).
 * The API needs only the name (and a vendor's vendor ID): integrations may know nothing else, but
 * whatever they send is checked the same way.
 */
export const CLIENT_REQUIRED_FIELDS: readonly ContactField[] = ['name', 'contactName', 'email', 'phone', 'country'];
export const COMPANY_FORM_REQUIRED_FIELDS = CLIENT_REQUIRED_FIELDS;
export const VENDOR_REQUIRED_FIELDS: readonly ContactField[] = ['name'];
export const API_REQUIRED_FIELDS = VENDOR_REQUIRED_FIELDS;

/**
 * Vendor end links a vendor must have on the Companies page before it can be added to a survey
 * (Kunal, 2026-12-30). The other outcomes (quality fail, duplicate, partial, technical error) fall back to
 * these words or the survey's defaults, so they stay optional.
 */
export const VENDOR_REQUIRED_LINKS = [
  ['complete', 'Complete'],
  ['terminate', 'Terminate'],
  ['quota_full', 'Quota full'],
  ['security_reject', 'Security reject'],
] as const;

export interface VendorCompanyInput extends ContactInput {
  kind?: string | null;
  code?: string | null;
  uidParam?: string | null;
  staticUrls?: Record<string, string | undefined> | null;
}

const FIELD_LABELS: Record<ContactField, string> = {
  name: 'company name',
  contactName: 'contact person',
  email: 'email',
  phone: 'phone',
  country: 'country',
  website: 'website',
};

/**
 * What a vendor company still lacks before it can be added to a survey (Kunal, 2026-12-30): every field
 * the Companies form requires (name, contact person, email, country, phone valid for the country), a
 * valid vendor ID, and the Complete, Terminate, Quota full and Security reject end links. An empty list
 * means the vendor is complete. The studio hides incomplete vendors from "Add vendor" and the API
 * refuses to add one, so a survey's vendor details always come from a complete registration.
 */
export function vendorCompanyGaps(c: VendorCompanyInput): string[] {
  const gaps: string[] = [];
  const contact = checkCompanyContact(c, COMPANY_FORM_REQUIRED_FIELDS);
  for (const f of ['name', 'contactName', 'email', 'country', 'phone', 'website'] as const) if (contact[f]) gaps.push(FIELD_LABELS[f]);
  if (checkVendorCode(c.code)) gaps.push('vendor ID');
  if (checkUidParam(c.uidParam)) gaps.push('respondent ID variable');
  for (const [s, label] of VENDOR_REQUIRED_LINKS) {
    const url = c.staticUrls?.[s];
    if (!url?.trim() || checkRedirectUrl(url)) gaps.push(`${label} end link`);
  }
  return gaps;
}

/** True when the vendor company has every detail needed to add it to a survey. */
export const isVendorCompanyComplete = (c: VendorCompanyInput) => vendorCompanyGaps(c).length === 0;
