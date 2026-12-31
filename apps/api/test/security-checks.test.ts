/**
 * Security checks at survey entry (Kunal, 2026-12-30, ADR 0075): eleven checks set as organization defaults,
 * per vendor company, per survey and per vendor on a survey. The most specific saved choice wins, saved
 * choices persist, and the checks apply only to real respondents of a published survey (never test links).
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signParams } from '@zapx/redirect-core';
import { createApp, type ApiApp } from '../src/http/app';
import { NetworkReputationService } from '../src/quality/network-reputation.service';
import { EntrySecurity } from '../src/security/entry-security';
import { PrismaService } from '../src/common/prisma.service';
import { PlanCatalogService } from '../src/super-admin/plan-catalog.service';
import { accessForRoute } from '../src/auth/permissions';
import { ensureLaunchCountry } from './support/launch-country';

const run = `sc${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;
let surveyId: string;
let alpha: { id: string; code: string; secret: string };
let beta: { id: string; code: string };

const definition = {
  schemaVersion: 1,
  title: 'Security study',
  language: 'en',
  pages: [{ id: 'P1', questions: [{ type: 'open', id: 'Q1', text: 'Anything to add?', required: false }] }],
};

/** What the survey page reports from a real browser. */
const browser = (over: Record<string, unknown> = {}) => ({
  automation: false,
  cookies: true,
  traits: { screen: '1920x1080x24', tz: 'Europe/Berlin', langs: 'de-DE,en', platform: 'Linux', cores: 8, ...over },
});

let n = 0;
const uid = () => `U${run}${++n}`;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
  surveyId = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Security' }).expect(201)).body.id;
  await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition }).expect(200);
  await ensureLaunchCountry(http, surveyId, auth, ['DE']);
  await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
  alpha = (await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Alpha', code: 'ALPHA' }).expect(201)).body;
  beta = (await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Beta', code: 'BETA' }).expect(201)).body;
});

afterAll(async () => {
  await app?.get(NetworkReputationService).useProvider(null);
  await app?.close();
});

async function start(
  query: Record<string, string>,
  client?: unknown,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return (
    await http
      .post(`/api/public/s/${surveyId}/start`)
      .set(headers)
      .send({ query, ...(client ? { client } : {}), ...extra })
      .expect(200)
  ).body;
}
const setOrg = (layer: Record<string, boolean | null>) => http.put('/api/organization/security').set(auth).send(layer).expect(200);
const setSurvey = (layer: Record<string, boolean | null>) =>
  http.put(`/api/surveys/${surveyId}/security`).set(auth).send(layer).expect(200);
const setVendor = (id: string, layer: Record<string, boolean | null>) =>
  http.put(`/api/vendors/${id}/security`).set(auth).send(layer).expect(200);
const clearAll = async () => {
  await setOrg({});
  await setSurvey({});
  await setVendor(alpha.id, {});
  await setVendor(beta.id, {});
};
const refused = (r: { state: string }) => r.state === 'finished';

describe('Security settings', () => {
  it('lists the thirteen checks, all off until something is saved', async () => {
    const org = (await http.get('/api/organization/security').set(auth).expect(200)).body;
    expect(org.checks.map((c: { key: string }) => c.key)).toEqual([
      'gate',
      'prescreening',
      'urlProtection',
      'geolocation',
      'fingerprinting',
      'captcha',
      'duplicates',
      'browserLanguage',
      'timezone',
      'tor',
      'cookies',
      'eyeTracking',
      'faceCoding',
    ]);
    expect(org.layer).toEqual({});
    const s = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
    expect(Object.values(s.effective).every((v) => !(v as { on: boolean }).on)).toBe(true);
    // Nothing on: an entry with no browser report at all gets in, as before.
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }))).toBe(false);
  });

  it('saves and keeps each level; null means inherit; unknown keys are refused', async () => {
    await setOrg({ gate: true, captcha: false });
    await setSurvey({ gate: false, tor: null });
    await setVendor(alpha.id, { gate: true });
    const s = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
    expect(s.organization).toEqual({ gate: true, captcha: false });
    expect(s.layer).toEqual({ gate: false });
    expect(s.effective.gate).toMatchObject({ on: false, from: 'survey' });
    const byCode = Object.fromEntries(s.vendors.map((v: { code: string }) => [v.code, v]));
    expect(byCode.ALPHA.layer).toEqual({ gate: true });
    expect(byCode.ALPHA.effective.gate).toMatchObject({ on: true, from: 'vendor' });
    expect(byCode.BETA.effective.gate).toMatchObject({ on: false, from: 'survey' });
    expect(byCode.BETA.effective.captcha).toMatchObject({ on: false, from: 'organization' });
    await http.put('/api/organization/security').set(auth).send({ nonsense: true }).expect(400);
    await clearAll();
  });

  it('follows the permission grid: survey and vendor checks are Vendors, company checks are Companies', () => {
    expect(accessForRoute('PUT', '/api/surveys/:id/security')).toEqual({ option: 'vendors', action: 'edit' });
    expect(accessForRoute('GET', '/api/surveys/:id/security')).toEqual({ option: 'vendors', action: 'view' });
    expect(accessForRoute('PUT', '/api/vendors/:id/security')).toEqual({ option: 'vendors', action: 'edit' });
    expect(accessForRoute('PUT', '/api/companies/:id/security')).toEqual({ option: 'companies', action: 'edit' });
    // Organization defaults are for administrators only (by role), like the other organization settings.
    expect(accessForRoute('PUT', '/api/organization/security')).toBeNull();
  });

  it('writes every change to the audit log', async () => {
    await setSurvey({ duplicates: true });
    await setSurvey({});
    const audit = (await http.get('/api/audit?action=survey.security').set(auth).expect(200)).body;
    const rows = (audit.items ?? audit) as Array<{ action: string; data: { changes: Record<string, unknown> } }>;
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.some((r) => JSON.stringify(r.data.changes).includes('"duplicates":{"before":"inherit","after":true}'))).toBe(true);
  });
});

describe('Resolution at entry: vendor on survey > survey > vendor company > organization', () => {
  it('organization default applies; a survey override wins; a vendor-on-survey override wins over both', async () => {
    await setOrg({ gate: true });
    expect(await start({ vid: 'ALPHA', uid: uid() })).toMatchObject({ state: 'finished', status: 'security_reject' });
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser()))).toBe(false);

    await setSurvey({ gate: false });
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }))).toBe(false);

    await setVendor(beta.id, { gate: true });
    expect(refused(await start({ vid: 'BETA', uid: uid() }))).toBe(true);
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }))).toBe(false);
    await clearAll();
  });

  it('the vendor company level applies to its vendor on every survey, below the survey level', async () => {
    const company = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({
          kind: 'VENDOR',
          name: `Panel ${run}`,
          code: 'PANEL',
          contactName: 'Pat Panel',
          email: `panel-${run}@panel.test`,
          country: 'Germany',
          phone: '+49 30 12345678',
          staticUrls: {
            complete: 'https://panel.test/end?s=[STATUS]&id=[UID]',
            terminate: 'https://panel.test/end?s=[STATUS]&id=[UID]',
            quota_full: 'https://panel.test/end?s=[STATUS]&id=[UID]',
            security_reject: 'https://panel.test/end?s=[STATUS]&id=[UID]',
          },
        })
        .expect(201)
    ).body;
    await http
      .post(`/api/projects/${projectId}/vendors`)
      .set(auth)
      .send({ name: company.name, code: 'PANEL', companyId: company.id })
      .expect(201);
    await http.put(`/api/companies/${company.id}/security`).set(auth).send({ browserLanguage: true }).expect(200);
    const c = (await http.get(`/api/companies/${company.id}/security`).set(auth).expect(200)).body;
    expect(c.layer).toEqual({ browserLanguage: true });

    // The survey is in English; a French-only browser from this vendor is turned away, others are not.
    expect(refused(await start({ vid: 'PANEL', uid: uid() }, browser({ langs: 'fr-FR' })))).toBe(true);
    expect(refused(await start({ vid: 'PANEL', uid: uid() }, browser({ langs: 'en-GB' })))).toBe(false);
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser({ langs: 'fr-FR' })))).toBe(false);

    // The survey level wins over the company.
    await setSurvey({ browserLanguage: false });
    expect(refused(await start({ vid: 'PANEL', uid: uid() }, browser({ langs: 'fr-FR' })))).toBe(false);
    await clearAll();
    await http.put(`/api/companies/${company.id}/security`).set(auth).send({}).expect(200);
  });
});

describe('Only after publishing, never for tests', () => {
  it('test links are never checked', async () => {
    await setOrg({ gate: true, captcha: true, cookies: true });
    const links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    const alphaLink = links.live.find((l: { code: string }) => l.code === 'ALPHA');
    const test = new URL(alphaLink.testTemplate + 'T-1');
    const r = await start(Object.fromEntries(test.searchParams), undefined, {}, { Cookie: `sc_done_${surveyId}=1` });
    expect(r.state).not.toBe('finished');
    expect(r.state).not.toBe('captcha');
    await clearAll();
  });
});

describe('The checks', () => {
  it('Captcha: a challenge before the first question; a wrong answer gets a new one', async () => {
    await setSurvey({ captcha: true });
    const id = uid();
    const c = await start({ vid: 'ALPHA', uid: id }, browser());
    expect(c).toMatchObject({ state: 'captcha', wrong: false });
    const [a, b] = (c.prompt as string).match(/\d+/g)!.map(Number);
    const wrong = await start({ vid: 'ALPHA', uid: id }, browser(), { captcha: { token: c.challenge, answer: String(a! + b! + 1) } });
    expect(wrong).toMatchObject({ state: 'captcha', wrong: true });
    // An answer for another respondent id does not count.
    expect((await start({ vid: 'ALPHA', uid: uid() }, browser(), { captcha: { token: c.challenge, answer: String(a! + b!) } })).state).toBe(
      'captcha',
    );
    const ok = await start({ vid: 'ALPHA', uid: id }, browser(), { captcha: { token: c.challenge, answer: String(a! + b!) } });
    expect(ok.token).toBeTruthy();
    await clearAll();
  });

  it('URL protection: vendor links must be signed', async () => {
    await setVendor(alpha.id, { urlProtection: true });
    expect(await start({ vid: 'ALPHA', uid: uid() })).toMatchObject({ status: 'security_reject' });
    const q: Record<string, string> = { vid: 'ALPHA', uid: uid() };
    q.sig = signParams(q, alpha.secret);
    expect(refused(await start(q))).toBe(false);
    await clearAll();
  });

  it('Duplicate detection and prescreening use the browser fingerprint across vendors', async () => {
    await setSurvey({ duplicates: true, prescreening: true });
    const device = browser({ screen: '1111x2222x24' });
    const first = await start({ vid: 'ALPHA', uid: uid() }, device);
    await http
      .post(`/api/public/r/${first.token}/answers`)
      .send({ pageId: 'P1', answers: { Q1: 'fine' } })
      .expect(200);
    // The same device comes back through another vendor with another id.
    expect(await start({ vid: 'BETA', uid: uid() }, device)).toMatchObject({ state: 'finished', status: 'duplicate' });
    expect(refused(await start({ vid: 'BETA', uid: uid() }, browser({ screen: '3333x4444x24' })))).toBe(false);
    await clearAll();
  });

  it('Cookie validation: cookies must be on, and a browser that finished the survey is turned away', async () => {
    await setSurvey({ cookies: true });
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, { ...browser(), cookies: false }))).toBe(true);
    expect(await start({ vid: 'ALPHA', uid: uid() }, browser(), {}, { Cookie: `a=1; sc_done_${surveyId}=1` })).toMatchObject({
      status: 'duplicate',
    });
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser()))).toBe(false);
    await clearAll();
  });

  it('Timezone tracking: the time zone must belong to the country, and is recorded', async () => {
    await setSurvey({ timezone: true });
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser({ tz: 'Asia/Kolkata' })))).toBe(true);
    const ok = await start({ vid: 'ALPHA', uid: uid() }, browser({ tz: 'Europe/Berlin' }));
    expect(ok.token).toBeTruthy();
    // An unknown zone cannot be judged and is let in.
    expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser({ tz: 'UTC' })))).toBe(false);
    await clearAll();
  });

  it('Geolocation and TOR detection use the edge country and IPinfo, and let unknowns in', async () => {
    const rep = app.get(NetworkReputationService);
    rep.useProvider({
      name: 'stand-in',
      lookup: async (ip) => (ip === '203.0.113.9' ? ['tor'] : []),
      country: async (ip) => (ip === '198.51.100.7' ? 'FR' : 'DE'),
    });
    try {
      await setSurvey({ geolocation: true, tor: true });
      // Supertest connects from a private address: no lookups, so nobody is refused on a guess.
      expect(refused(await start({ vid: 'ALPHA', uid: uid() }, browser()))).toBe(false);
      const prisma = app.get(PrismaService);
      const sec = new EntrySecurity(prisma, rep, app.get(PlanCatalogService));
      const { tenantId } = await prisma.survey.findUniqueOrThrow({ where: { id: surveyId }, select: { tenantId: true } });
      const survey = { id: surveyId, tenantId, security: { geolocation: true, tor: true } };
      const base = {
        survey,
        vendor: null,
        captchaSubject: '',
        signedParams: {},
        linkCountry: null,
        surveyCountries: ['DE'],
        geoCountry: null,
        surveyLanguages: ['en'],
        deviceHash: null,
        ipHash: null,
      };
      expect(await sec.check({ ...base, ip: '198.51.100.7' })).toMatchObject({ ok: false, check: 'geolocation' });
      expect(await sec.check({ ...base, ip: '203.0.113.9' })).toMatchObject({ ok: false, check: 'tor' });
      expect(await sec.check({ ...base, ip: '192.0.2.44' })).toMatchObject({ ok: true });
      // The edge network's country wins over a lookup.
      expect(await sec.check({ ...base, ip: '198.51.100.7', geoCountry: 'DE' })).toMatchObject({ ok: true });
    } finally {
      rep.useProvider(null);
      await clearAll();
    }
  });

  it('checks that need IPinfo are off until it is set up: cannot be turned on, and an old On does not run', async () => {
    const rep = app.get(NetworkReputationService);
    const prisma = app.get(PrismaService);
    rep.useProvider(null);
    try {
      // Without IPinfo: the catalog says why, and turning TOR or Geolocation on is refused at every level.
      const s = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
      expect(s.unavailable).toEqual({ tor: expect.stringMatching(/IPinfo/), geolocation: expect.stringMatching(/IPinfo/) });
      expect(s.setupLink).toEqual({ href: '/settings/integrations', label: 'Settings > Integrations' });
      expect(s.effective.tor).toMatchObject({ on: false, unavailable: expect.any(String) });
      const no = await http.put('/api/organization/security').set(auth).send({ tor: true }).expect(422);
      expect(no.body.message).toMatch(/TOR detection cannot be turned on yet/);
      await http.put(`/api/surveys/${surveyId}/security`).set(auth).send({ geolocation: true }).expect(422);
      await http.put(`/api/vendors/${alpha.id}/security`).set(auth).send({ tor: true }).expect(422);
      // Off and inherit still save, and so do checks that need nothing.
      await setSurvey({ tor: false, captcha: false });

      // With IPinfo it can be turned on; when IPinfo goes away it is kept but shown and treated as off.
      rep.useProvider({ name: 'stand-in', lookup: async () => ['tor'], country: async () => 'FR' });
      await setSurvey({ tor: true });
      rep.useProvider(null);
      const after = (await http.get(`/api/surveys/${surveyId}/security`).set(auth).expect(200)).body;
      expect(after.layer).toEqual({ tor: true });
      expect(after.effective.tor).toEqual({ on: false, from: 'survey', wanted: true, unavailable: expect.stringMatching(/IPinfo/) });
      // Saving something else keeps the old On (no 422), so the rest of the screen still works.
      await setSurvey({ tor: true, gate: false });
      const { tenantId } = await prisma.survey.findUniqueOrThrow({ where: { id: surveyId }, select: { tenantId: true } });
      const sec = new EntrySecurity(prisma, rep, app.get(PlanCatalogService));
      const verdict = await sec.check({
        survey: { id: surveyId, tenantId, security: { tor: true } },
        vendor: null,
        captchaSubject: '',
        signedParams: {},
        linkCountry: null,
        surveyCountries: ['DE'],
        geoCountry: null,
        surveyLanguages: ['en'],
        deviceHash: null,
        ipHash: null,
        ip: '203.0.113.9',
      });
      expect(verdict).toMatchObject({ ok: true, security: { tor: { on: false, wanted: true } } });

      // An organization that blocks outside processors cannot use IPinfo either.
      rep.useProvider({ name: 'stand-in', lookup: async () => ['tor'], country: async () => 'FR' });
      await prisma.tenant.update({ where: { id: tenantId }, data: { blockExternalProcessors: true } });
      try {
        const blocked = (await http.get('/api/organization/security').set(auth).expect(200)).body;
        expect(blocked.unavailable.tor).toMatch(/outside data processors/);
        await http.put('/api/organization/security').set(auth).send({ tor: true }).expect(422);
      } finally {
        await prisma.tenant.update({ where: { id: tenantId }, data: { blockExternalProcessors: false } });
      }
    } finally {
      rep.useProvider(null);
      await clearAll();
    }
  });

  it('refusals are written to the audit log with the check that refused', async () => {
    const audit = (await http.get('/api/audit?action=interview.&take=200').set(auth).expect(200)).body;
    const reasons = ((audit.items ?? audit) as Array<{ data: { reason?: string } }>).map((r) => r.data.reason ?? '');
    expect(reasons.some((r) => r.startsWith('security_gate'))).toBe(true);
    expect(reasons.some((r) => r === 'security_duplicate_device')).toBe(true);
  });
});
