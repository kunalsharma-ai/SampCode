import { describe, expect, it } from 'vitest';
import {
  SECURITY_KEYS,
  browserLanguageMatches,
  hasFinishedCookie,
  finishedCookieName,
  readSecurityLayer,
  resolveSecurity,
  timezoneMatches,
} from './security.js';

describe('security check layers', () => {
  it('lists the eleven checks', () => {
    expect(SECURITY_KEYS).toHaveLength(11);
  });

  it('keeps only known keys with true or false', () => {
    expect(readSecurityLayer({ captcha: true, tor: false, gate: 'yes', other: true })).toEqual({ captcha: true, tor: false });
    expect(readSecurityLayer(null)).toEqual({});
    expect(readSecurityLayer([true])).toEqual({});
  });

  it('is off everywhere when nothing is saved', () => {
    const r = resolveSecurity({});
    expect(Object.values(r).every((v) => !v.on && v.from === 'default')).toBe(true);
  });

  it('lets the most specific saved choice win: vendor on survey > survey > company > organization', () => {
    const r = resolveSecurity({
      organization: { captcha: true, tor: true, gate: true, duplicates: true },
      company: { captcha: false, tor: false, gate: false },
      survey: { captcha: true, tor: false },
      vendor: { captcha: false },
    });
    expect(r.captcha).toEqual({ on: false, from: 'vendor' });
    expect(r.tor).toEqual({ on: false, from: 'survey' });
    expect(r.gate).toEqual({ on: false, from: 'company' });
    expect(r.duplicates).toEqual({ on: true, from: 'organization' });
    expect(r.cookies).toEqual({ on: false, from: 'default' });
  });
});

describe('browser language', () => {
  it('matches by primary language', () => {
    expect(browserLanguageMatches(['en-GB', 'fr'], ['en'])).toBe(true);
    expect(browserLanguageMatches('de-DE,de;q=0.9,en;q=0.8', ['en-US'])).toBe(true);
    expect(browserLanguageMatches(['de-DE'], ['en', 'fr'])).toBe(false);
  });
  it('cannot tell without a browser language', () => {
    expect(browserLanguageMatches(undefined, ['en'])).toBeNull();
    expect(browserLanguageMatches('', ['en'])).toBeNull();
  });
});

describe('time zone', () => {
  it('checks the zone against the countries', () => {
    expect(timezoneMatches('Asia/Kolkata', ['IN'])).toBe(true);
    expect(timezoneMatches('Asia/Calcutta', ['IN'])).toBe(true);
    expect(timezoneMatches('Europe/London', ['IN'])).toBe(false);
    expect(timezoneMatches('America/New_York', ['us'])).toBe(true);
  });
  it('cannot tell for unknown zones or no country', () => {
    expect(timezoneMatches('UTC', ['GB'])).toBeNull();
    expect(timezoneMatches('Europe/London', [])).toBeNull();
    expect(timezoneMatches(undefined, ['GB'])).toBeNull();
  });
});

describe('finished cookie', () => {
  it('finds the cookie for this survey only', () => {
    const name = finishedCookieName('abc123');
    expect(hasFinishedCookie(`a=1; ${name}=1`, 'abc123')).toBe(true);
    expect(hasFinishedCookie(`a=1; ${name}x=1`, 'abc123')).toBe(false);
    expect(hasFinishedCookie(undefined, 'abc123')).toBe(false);
  });
});
