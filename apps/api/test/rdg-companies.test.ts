/**
 * Kunal's six points (2026-12-16): RDG random data download, Analysis default view, the Companies list
 * (clients with details, vendors with redirect end links) that projects pick from, and the welcome image.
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
import { createApp, type ApiApp } from '../src/http/app';
import { ensureLaunchCountry } from './support/launch-country';

const run = `rdg${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let other: Record<string, string>;
let projectId: string;

/** Screener Q1 (2 = terminate), Q2 only for code 1 of Q1… a small survey with logic to check in the data. */
const definition = {
  schemaVersion: 1,
  title: 'RDG logic',
  welcome: 'Welcome!',
  pages: [
    {
      id: 'P1',
      questions: [
        {
          type: 'single',
          id: 'Q1',
          text: 'Do you drink coffee?',
          options: [
            { code: 1, label: 'Yes' },
            { code: 2, label: 'No' },
          ],
        },
      ],
    },
    {
      id: 'P2',
      questions: [
        {
          type: 'single',
          id: 'Q2',
          text: 'How often?',
          options: [
            { code: 1, label: 'Daily' },
            { code: 2, label: 'Weekly' },
          ],
        },
      ],
    },
  ],
  terminations: [{ id: 'T1', condition: 'Q1 == 2', status: 'terminate' }],
};

async function register(name: string) {
  const reg = await http
    .post('/api/auth/register')
    .send({
      organization: `${name} ${run}`,
      name: 'Admin',
      email: `${name.toLowerCase()}-${run}@test.zapx`,
      password: 'correct-horse-battery',
    })
    .expect(201);
  return { Authorization: `Bearer ${reg.body.token}` };
}

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  auth = await register('Org');
  other = await register('Other');
  projectId = (
    await http
      .post('/api/projects')
      .set(auth)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await app?.close();
});

function parseCsv(text: string) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r\n/);
  const head = lines[0]!.split(',');
  return lines.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i]!, v])));
}

/** Every detail a vendor company needs before it can be added to a survey (2026-12-30). */
const COMPLETE_VENDOR = {
  contactName: 'Asha Rao',
  email: 'asha@panel.test',
  country: 'India',
  phone: '9876543210',
  staticUrls: {
    complete: 'https://dual.test/c?u=[UID]',
    terminate: 'https://dual.test/t?u=[UID]',
    quota_full: 'https://dual.test/q?u=[UID]',
    security_reject: 'https://dual.test/s?u=[UID]',
  },
};

describe('RDG (random data generator)', () => {
  it('downloads random respondents that follow the survey logic, without storing anything', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'RDG' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);

    const res = await http
      .post(`/api/surveys/${s.id}/qa/rdg`)
      .set(auth)
      .send({ respondents: 60, format: 'csv', seed: 'fixed' })
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.on('data', (c: Buffer) => (data += c.toString('utf8')));
        r.on('end', () => cb(null, data));
      })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/RDG_60\.csv/);
    const summary = JSON.parse(res.headers['x-rdg-summary']);
    expect(summary.respondents).toBe(60);
    expect(summary.seed).toBe('fixed');
    const rows = parseCsv(res.body as string);
    expect(rows).toHaveLength(60);
    expect(rows[0]!.response_id).toBe('RDG-00001');
    expect(rows.every((r) => r.test === '1')).toBe(true);
    // The logic holds in the data: Q1 = 2 terminates before Q2; Q1 = 1 completes with Q2 answered.
    const terminated = rows.filter((r) => r.Q1 === '2');
    const completes = rows.filter((r) => r.Q1 === '1');
    expect(terminated.length).toBeGreaterThan(0);
    expect(completes.length).toBeGreaterThan(0);
    expect(terminated.every((r) => r.status === 'terminate' && r.outcome_reason === 'T1' && r.Q2 === '')).toBe(true);
    expect(completes.every((r) => r.status === 'complete' && ['1', '2'].includes(r.Q2!))).toBe(true);

    // Same seed, same data. Completes only leaves the terminations out.
    const again = await http
      .post(`/api/surveys/${s.id}/qa/rdg`)
      .set(auth)
      .send({ respondents: 60, format: 'csv', seed: 'fixed' })
      .expect(200);
    expect(JSON.parse(again.headers['x-rdg-summary']).outcomes).toEqual(summary.outcomes);
    const only = await http
      .post(`/api/surveys/${s.id}/qa/rdg`)
      .set(auth)
      .send({ respondents: 60, format: 'xlsx', seed: 'fixed', completesOnly: true })
      .expect(200);
    expect(only.headers['content-type']).toMatch(/spreadsheetml/);
    expect(JSON.parse(only.headers['x-rdg-summary']).rows).toBe(summary.outcomes.complete);

    // Nothing stored.
    const quotas = (await http.get(`/api/surveys/${s.id}/quotas`).set(auth).expect(200)).body as unknown[];
    expect(quotas).toEqual([]);
    // The live version only once published; other organizations cannot reach it.
    await http.post(`/api/surveys/${s.id}/qa/rdg`).set(auth).send({ target: 'live' }).expect(404);
    await http.post(`/api/surveys/${s.id}/qa/rdg`).set(other).send({}).expect(404);
    await http.post(`/api/surveys/${s.id}/qa/rdg`).set(auth).send({ respondents: 5001 }).expect(400);
  });
});

describe('Analysis default view', () => {
  it('keeps one default view per survey', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Default view' }).expect(201)).body;
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition }).expect(200);
    const config = {
      type: 'frequencies',
      filters: { statuses: ['COMPLETE'], includeTest: false, includeRejected: false },
      variables: ['Q1'],
    };
    const a = (await http.post(`/api/surveys/${s.id}/reports`).set(auth).send({ name: 'A', config, isDefault: true }).expect(201)).body;
    expect(a.isDefault).toBe(true);
    const b = (await http.post(`/api/surveys/${s.id}/reports`).set(auth).send({ name: 'B', config, isDefault: true }).expect(201)).body;
    let list = (await http.get(`/api/surveys/${s.id}/reports`).set(auth).expect(200)).body as Array<{
      id: string;
      isDefault: boolean | null;
    }>;
    expect(list.filter((r) => r.isDefault).map((r) => r.id)).toEqual([b.id]);
    // Saving without the flag keeps it.
    await http.put(`/api/reports/${b.id}`).set(auth).send({ name: 'B2', config }).expect(200);
    list = (await http.get(`/api/surveys/${s.id}/reports`).set(auth).expect(200)).body;
    expect(list.find((r) => r.id === b.id)!.isDefault).toBe(true);
  });
});

describe('Companies: clients and vendors that projects pick from', () => {
  it('keeps the list, gives projects their client and vendors their links', async () => {
    const client = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({ kind: 'CLIENT', name: 'Acme Pharma', contactName: 'Asha Rao', email: 'asha@acme.test', phone: '9876543210', country: 'in' })
        .expect(201)
    ).body;
    // Country stored by name and the phone in international format.
    expect(client).toMatchObject({
      kind: 'CLIENT',
      name: 'Acme Pharma',
      email: 'asha@acme.test',
      code: null,
      country: 'India',
      phone: '+91 98765 43210',
    });
    expect(client.tenantId).toBeUndefined();
    await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'acme pharma' }).expect(409);
    await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'Bad', email: 'nope' }).expect(400);
    // Feedback 2026-12-19: the junk that used to be saved is refused.
    const junk = await http
      .post('/api/companies')
      .set(auth)
      .send({ kind: 'CLIENT', name: 'q', contactName: 'asdpoi', email: 'qwerty@xyz', phone: '9878989898989898989', country: 'India' })
      .expect(400);
    expect(JSON.stringify(junk.body)).toMatch(/number of digits/);
    await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'No country', phone: '9876543210' }).expect(400);
    await http
      .post('/api/companies')
      .set(auth)
      .send({ kind: 'CLIENT', name: 'UK', phone: '+44 20 7946 0958', country: 'India' })
      .expect(400);
    // A vendor needs its vendor ID; redirect links must be URLs.
    await http.post('/api/companies').set(auth).send({ kind: 'VENDOR', name: 'Panel' }).expect(400);
    await http
      .post('/api/companies')
      .set(auth)
      .send({ kind: 'VENDOR', name: 'Panel', code: 'PN', staticUrls: { complete: 'not a url' } })
      .expect(400);
    const vendor = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({ kind: 'VENDOR', name: 'Panel', code: 'PN', uidParam: 'pid', staticUrls: { complete: 'https://panel.test/c?u=[UID]' } })
        .expect(201)
    ).body;
    expect(vendor.staticUrls).toEqual({ complete: 'https://panel.test/c?u=[UID]' });

    const clients = (await http.get('/api/companies?kind=CLIENT').set(auth).expect(200)).body;
    expect(clients.map((c: { name: string }) => c.name)).toEqual(['Acme Pharma']);
    // Other organizations see nothing and cannot use the ids.
    expect((await http.get('/api/companies').set(other).expect(200)).body).toEqual([]);
    await http.post('/api/projects').set(other).send({ name: 'X', clientId: client.id }).expect(404);

    // Project with a client from the list; renaming the client renames it on the project.
    const p = (await http.post('/api/projects').set(auth).send({ name: 'Picked', clientId: client.id }).expect(201)).body;
    expect(p).toMatchObject({ client: 'Acme Pharma', clientId: client.id });
    await http.put(`/api/companies/${client.id}`).set(auth).send({ name: 'Acme Pharma Ltd' }).expect(200);
    expect((await http.get(`/api/projects/${p.id}`).set(auth).expect(200)).body.client).toBe('Acme Pharma Ltd');
    await http.put(`/api/projects/${p.id}/client`).set(auth).send({ clientId: null }).expect(200);
    expect((await http.get(`/api/projects/${p.id}`).set(auth).expect(200)).body).toMatchObject({ client: null, clientId: null });
    // A vendor company cannot be a client.
    await http.put(`/api/projects/${p.id}/client`).set(auth).send({ clientId: vendor.id }).expect(404);

    // Kunal 2026-12-30: a vendor whose registration is incomplete cannot be added to a survey.
    const refused = await http
      .post(`/api/projects/${p.id}/vendors`)
      .set(auth)
      .send({ name: vendor.name, code: vendor.code, staticUrls: vendor.staticUrls, uidParam: 'pid', companyId: vendor.id })
      .expect(422);
    expect(refused.body.message).toMatch(/contact person, email, country, phone, Terminate end link, Quota full end link, Security reject/);
    await http
      .put(`/api/companies/${vendor.id}`)
      .set(auth)
      .send({ ...COMPLETE_VENDOR, name: 'Panel', code: 'PN', uidParam: 'pid' })
      .expect(200);

    // Vendor added to the project from the list.
    const v = (
      await http
        .post(`/api/projects/${p.id}/vendors`)
        .set(auth)
        .send({ name: vendor.name, code: vendor.code, staticUrls: vendor.staticUrls, uidParam: 'pid', companyId: vendor.id })
        .expect(201)
    ).body;
    expect(v.companyId).toBe(vendor.id);
    await http.post(`/api/projects/${p.id}/vendors`).set(auth).send({ name: 'Y', code: 'YY', companyId: client.id }).expect(404);

    // Removing it from the list keeps the project's copies.
    await http.delete(`/api/companies/${vendor.id}`).set(auth).expect(204);
    expect((await http.get('/api/companies?kind=VENDOR').set(auth).expect(200)).body).toEqual([]);
    expect((await http.get(`/api/projects/${p.id}/vendors`).set(auth).expect(200)).body[0].code).toBe('PN');
  });
});

describe('Companies: one list, client and/or vendor (issue #134), survey title and footer (issue #135)', () => {
  it('keeps clients, vendors and both in one list and checks every field', async () => {
    const both = (
      await http
        .post('/api/companies')
        .set(auth)
        .send({
          kind: 'BOTH',
          name: 'Dual Research',
          code: 'DR',
          website: 'www.dual.test',
          ...COMPLETE_VENDOR,
          // Issue #143: survey title and footer are no longer kept on the company; older callers' fields are ignored.
          surveyTitle: 'Dual panel',
          surveyFooter: 'Confidential',
        })
        .expect(201)
    ).body;
    expect(both).toMatchObject({ kind: 'BOTH', code: 'DR' });
    expect(both.surveyTitle).toBeUndefined();
    // Listed as a client and as a vendor; names are unique across the whole list.
    const names = async (k: string) =>
      (await http.get(`/api/companies?kind=${k}`).set(auth).expect(200)).body.map((c: { name: string }) => c.name);
    expect(await names('CLIENT')).toContain('Dual Research');
    expect(await names('VENDOR')).toContain('Dual Research');
    await http.post('/api/companies').set(auth).send({ kind: 'VENDOR', name: 'dual research', code: 'D2' }).expect(409);
    await http.post('/api/companies').set(auth).send({ kind: 'BOTH', name: 'No code' }).expect(400);
    await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'Bad site', website: 'not a site' }).expect(400);
    // The type can change: a client that also supplies sample becomes BOTH; dropping vendor clears its links.
    const c = (await http.post('/api/companies').set(auth).send({ kind: 'CLIENT', name: 'Grows Up' }).expect(201)).body;
    const grown = (await http.put(`/api/companies/${c.id}`).set(auth).send({ name: 'Grows Up', kind: 'BOTH', code: 'GU' }).expect(200))
      .body;
    expect(grown).toMatchObject({ kind: 'BOTH', code: 'GU' });
    const back = (await http.put(`/api/companies/${c.id}`).set(auth).send({ name: 'Grows Up', kind: 'CLIENT', code: 'GU' }).expect(200))
      .body;
    expect(back).toMatchObject({ kind: 'CLIENT', code: null });
    // Projects can pick BOTH as client and add it as vendor.
    const p = (await http.post('/api/projects').set(auth).send({ name: 'Dual project', clientId: both.id }).expect(201)).body;
    await http.post(`/api/projects/${p.id}/vendors`).set(auth).send({ name: both.name, code: 'DR', companyId: both.id }).expect(201);

    // Issue #143: each survey has its own title and footer, typed when it is created (no client default):
    // without one the title is the survey name and there is no footer; '' removes the footer.
    await http.get(`/api/projects/${p.id}/survey-defaults`).set(auth).expect(404);
    const theme = async (id: string) => (await http.get(`/api/surveys/${id}/draft`).set(auth).expect(200)).body.version.presentation.theme;
    const s1 = (await http.post(`/api/projects/${p.id}/surveys`).set(auth).send({ name: 'Wave 1' }).expect(201)).body;
    expect(await theme(s1.id)).toMatchObject({ headerText: 'Wave 1' });
    expect((await theme(s1.id)).footerText).toBeUndefined();
    const s1b = (
      await http
        .post(`/api/projects/${p.id}/surveys`)
        .set(auth)
        .send({ name: 'Wave 1b', title: 'Dual panel', footer: 'Confidential' })
        .expect(201)
    ).body;
    expect(await theme(s1b.id)).toMatchObject({ headerText: 'Dual panel', footerText: 'Confidential' });
    const s2 = (
      await http.post(`/api/projects/${p.id}/surveys`).set(auth).send({ name: 'Wave 2', title: 'Own title', footer: '' }).expect(201)
    ).body;
    const t2 = await theme(s2.id);
    expect(t2.headerText).toBe('Own title');
    expect(t2.footerText).toBeUndefined();
    await http.post(`/api/projects/${p.id}/surveys`).set(auth).send({ name: 'Wave 3', title: '  ' }).expect(400);
    // Without a client the title is the survey name.
    const s3 = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Plain survey' }).expect(201)).body;
    expect((await theme(s3.id)).headerText).toBe('Plain survey');
    // A title cleared in the design is filled with the survey name on publish.
    await http.put(`/api/surveys/${s3.id}/draft`).set(auth).send({ definition }).expect(200);
    await http
      .put(`/api/surveys/${s3.id}/draft/presentation`)
      .set(auth)
      .send({ presentation: { theme: {} } })
      .expect(200);
    expect((await theme(s3.id)).headerText).toBeUndefined();
    await ensureLaunchCountry(http, s3.id, auth);
    await http.post(`/api/surveys/${s3.id}/publish`).set(auth).expect(201);
    // Completes needed, asked after publishing (Kunal, 2026-12-24), shown as the target in the list.
    await http.put(`/api/surveys/${s3.id}/target`).set(auth).send({ targetCompletes: 0 }).expect(400);
    await http.put(`/api/surveys/${s3.id}/target`).set(auth).send({ targetCompletes: 250 }).expect(200);
    expect((await http.get(`/api/surveys/${s3.id}`).set(auth).expect(200)).body.targetCompletes).toBe(250);
    const listed = (await http.get('/api/surveys?q=Plain%20survey').set(auth).expect(200)).body.items;
    expect(listed.find((x: { id: string }) => x.id === s3.id).target).toBe(250);
    // The next draft is copied from the published version, title included.
    expect((await theme(s3.id)).headerText).toBe('Plain survey');
  });
});

describe('Welcome image', () => {
  it('needs an uploaded image of the survey and reaches respondents on the first page', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Welcome image' }).expect(201)).body;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const media = (await http.post(`/api/surveys/${s.id}/media`).set(auth).attach('file', png, 'logo.png').expect(201)).body;
    const def = { ...definition, welcomeImage: { kind: 'image', id: media.id, alt: 'Acme logo' } };
    await http.put(`/api/surveys/${s.id}/draft`).set(auth).send({ definition: def }).expect(200);
    await ensureLaunchCountry(http, s.id, auth);
    await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
    const links = (await http.get(`/api/surveys/${s.id}/links`).set(auth).expect(200)).body;
    const start = (
      await http
        .post(`/api/public/s/${new URL(links.publicUrl).pathname.split('/').pop()}/start`)
        .send({ query: { uid: 'w1' } })
        .expect(200)
    ).body;
    expect(start.survey.welcomeImage).toMatchObject({ id: media.id, alt: 'Acme logo' });
    expect(start.survey.welcome).toBe('Welcome!');
  });
});
