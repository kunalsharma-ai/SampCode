import { describe, expect, it } from 'vitest';
import {
  CLIENT_REQUIRED_FIELDS,
  VENDOR_REQUIRED_FIELDS,
  checkCompanyContact,
  checkPhone,
  checkRedirectUrl,
  checkUidParam,
  checkVendorCode,
  checkWebsite,
  countryOptions,
  findCountry,
  isVendorCompanyComplete,
  vendorCompanyGaps,
} from './contact.js';

describe('company contact checks (feedback 2026-12-19)', () => {
  it('knows countries by name or code', () => {
    expect(findCountry('India')).toMatchObject({ code: 'IN', dial: '91' });
    expect(findCountry('gb')).toMatchObject({ name: 'United Kingdom', dial: '44' });
    expect(findCountry('Atlantis')).toBeNull();
    expect(countryOptions().length).toBeGreaterThan(200);
  });

  it('checks phone numbers against the country', () => {
    expect(checkPhone('9876543210', 'India')).toEqual({ ok: true, value: '+91 98765 43210' });
    expect(checkPhone('+91 98765-43210', 'IN')).toEqual({ ok: true, value: '+91 98765 43210' });
    // The number from the report: 19 digits.
    expect(checkPhone('9878989898989898989', 'India')).toMatchObject({ ok: false, error: expect.stringMatching(/number of digits/) });
    expect(checkPhone('98765abc10', 'India')).toMatchObject({ ok: false, error: expect.stringMatching(/digits only/) });
    expect(checkPhone('+44 20 7946 0958', 'India')).toMatchObject({ ok: false, error: expect.stringMatching(/\+44.*\+91/) });
    expect(checkPhone('020 7946 0958', 'United Kingdom')).toEqual({ ok: true, value: '+44 20 7946 0958' });
    expect(checkPhone('9876543210', '')).toMatchObject({ ok: false, error: expect.stringMatching(/country first/) });
  });

  it('needs every client field and refuses the reported junk', () => {
    expect(checkCompanyContact({ name: '' }, CLIENT_REQUIRED_FIELDS)).toEqual({
      name: expect.any(String),
      contactName: expect.any(String),
      email: expect.any(String),
      phone: expect.any(String),
      country: expect.any(String),
    });
    const junk = checkCompanyContact(
      { name: 'q', contactName: 'asdpoi', email: 'qwerty@xyz', phone: '9878989898989898989', country: 'India' },
      CLIENT_REQUIRED_FIELDS,
    );
    expect(Object.keys(junk).sort()).toEqual(['contactName', 'email', 'name', 'phone']);
    expect(
      checkCompanyContact(
        { name: 'XYZ Client', contactName: 'Asha Rao', email: 'asha@xyz.com', phone: '9876543210', country: 'India' },
        CLIENT_REQUIRED_FIELDS,
      ),
    ).toEqual({});
    expect(checkCompanyContact({ name: 'A&B (India) Pvt. Ltd.' }, VENDOR_REQUIRED_FIELDS)).toEqual({});
    expect(checkCompanyContact({ name: '1234' }, VENDOR_REQUIRED_FIELDS).name).toMatch(/2 letters/);
    expect(checkCompanyContact({ name: 'Panel <script>' }, VENDOR_REQUIRED_FIELDS).name).toMatch(/only/);
    // A phone number needs its country, even when the rest is optional.
    expect(checkCompanyContact({ name: 'Panel', phone: '9876543210' }, VENDOR_REQUIRED_FIELDS)).toEqual({
      country: expect.stringMatching(/country of the phone/),
    });
  });

  it('checks website, vendor ID, respondent id variable and redirect links (issue #134)', () => {
    expect(checkWebsite('www.acme.com')).toBeNull();
    expect(checkWebsite('https://acme.co.in/about?x=1')).toBeNull();
    expect(checkWebsite('acme')).toMatch(/website address/);
    expect(checkWebsite('http://acme .com')).toMatch(/website address/);
    expect(checkCompanyContact({ name: 'Panel', website: 'not a site' }, VENDOR_REQUIRED_FIELDS).website).toBeTruthy();
    expect(checkVendorCode('')).toMatch(/vendor ID/);
    expect(checkVendorCode('PN_01')).toBeNull();
    expect(checkVendorCode('P N')).toMatch(/only/);
    expect(checkUidParam('')).toBeNull();
    expect(checkUidParam('pid')).toBeNull();
    expect(checkUidParam('1uid')).toMatch(/starting with a letter/);
    expect(checkRedirectUrl('https://panel.test/c?u=[UID]')).toBeNull();
    expect(checkRedirectUrl('panel.test/c')).toMatch(/http/);
  });
});

describe('complete vendor registration (Kunal, 2026-12-30)', () => {
  const links = {
    complete: 'https://panel.test/end?s=c&u=[UID]',
    terminate: 'https://panel.test/end?s=t&u=[UID]',
    quota_full: 'https://panel.test/end?s=q&u=[UID]',
    security_reject: 'https://panel.test/end?s=s&u=[UID]',
  };
  const full = {
    name: 'Panel Nine',
    contactName: 'Asha Rao',
    email: 'asha@panel.test',
    country: 'India',
    phone: '9876543210',
    code: 'PN',
    uidParam: 'uid',
    staticUrls: links,
  };

  it('needs the form fields, a vendor ID and the four main end links', () => {
    expect(vendorCompanyGaps(full)).toEqual([]);
    expect(isVendorCompanyComplete(full)).toBe(true);
    expect(vendorCompanyGaps({ name: 'Panel Nine', code: 'PN' })).toEqual([
      'contact person',
      'email',
      'country',
      'phone',
      'Complete end link',
      'Terminate end link',
      'Quota full end link',
      'Security reject end link',
    ]);
    expect(vendorCompanyGaps({ ...full, code: '', staticUrls: { ...links, terminate: 'panel.test/t' } })).toEqual([
      'vendor ID',
      'Terminate end link',
    ]);
    expect(vendorCompanyGaps({ ...full, phone: '12' })).toEqual(['phone']);
    expect(vendorCompanyGaps({ ...full, website: 'not a site' })).toEqual(['website']);
  });
});
