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
} as const;

// A company name: starts with a letter or digit; letters, digits, spaces and & . , ' ’ ( ) - / + only.
const COMPANY_NAME = /^[\p{L}\p{N}][\p{L}\p{N}\s&.,'’()\-/+]*$/u;
// A person: first and last name, letters with spaces, . ' ’ or - between them.
const PERSON_NAME = /^\p{L}[\p{L}.'’-]*(?:\s+\p{L}[\p{L}.'’-]*)+$/u;
// A practical email check (the API also runs zod's email check).
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
// Characters people type in phone numbers that are not part of the number.
const PHONE_SEPARATORS = /[\s().-]/g;

export type ContactField = 'name' | 'contactName' | 'email' | 'phone' | 'country';
export type ContactErrors = Partial<Record<ContactField, string>>;

export interface ContactInput {
  name?: string | null;
  contactName?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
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
  return errors;
}

/** Fields a client must have (Companies page). Vendors need only their name (and vendor ID). */
export const CLIENT_REQUIRED_FIELDS: readonly ContactField[] = ['name', 'contactName', 'email', 'phone', 'country'];
export const VENDOR_REQUIRED_FIELDS: readonly ContactField[] = ['name'];
