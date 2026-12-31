/**
 * Permanent survey links (2026-12 revamp): every survey keeps its public URL and test link through
 * saves, edits, republishing, pausing and reopening; open-link settings (password, schedule, response
 * limit, one response per device, redirect); custom URL endings; survey list, rename, duplicate, archive.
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
import { checkPassword, hashPassword, slugProblem } from '../src/surveys/survey-access';
import { ensureLaunchCountry } from './support/launch-country';

const run = `sl${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let auth: Record<string, string>;
let projectId: string;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  auth = { Authorization: `Bearer ${reg.body.token}` };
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

function pathAndQuery(url: string) {
  const u = new URL(url);
  return { key: u.pathname.split('/').pop()!, query: Object.fromEntries(u.searchParams) };
}

async function enter(url: string, extra: Record<string, unknown> = {}) {
  const { key, query } = pathAndQuery(url);
  return (
    await http
      .post(`/api/public/s/${key}/start`)
      .send({ query, ...extra })
      .expect(200)
  ).body;
}

async function newPublishedSurvey(name: string) {
  const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name }).expect(201)).body;
  await ensureLaunchCountry(http, s.id, auth);
  await http.post(`/api/surveys/${s.id}/publish`).set(auth).expect(201);
  return s.id as string;
}

describe('password helpers', () => {
  it('hashes and checks passwords, and refuses endings that look like survey IDs', () => {
    const h = hashPassword('s3cret');
    expect(h).not.toContain('s3cret');
    expect(checkPassword('s3cret', h)).toBe(true);
    expect(checkPassword('nope', h)).toBe(false);
    expect(slugProblem('my-survey')).toBeNull();
    expect(slugProblem('-bad')).not.toBeNull();
    expect(slugProblem('cmxhy8kuu00027dd1znl0exm8')).not.toBeNull();
  });
});

describe('permanent survey link', () => {
  let surveyId: string;
  let links: { publicUrl: string; testUrl: string; customUrl: string | null; embedHtml: string };

  it('a new survey has its public and test links before it is published, and they never change', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(auth).send({ name: 'Links' }).expect(201)).body;
    surveyId = s.id;
    links = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    expect(links.publicUrl).toMatch(new RegExp(`/s/${surveyId}$`));
    expect(links.testUrl).toBe(`${links.publicUrl}?test=${links.testUrl.match(/test=([0-9a-f]{32})/)![1]}&uid=`);
    expect(links.embedHtml).toContain(links.publicUrl);
    expect((await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body).toMatchObject({
      published: false,
      access: { open: true, hasPassword: false },
    });
    // Not published yet: the link answers "not available" and records nothing.
    expect((await enter(links.publicUrl)).state).toBe('unavailable');

    await ensureLaunchCountry(http, surveyId, auth);
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    // Save and edit the draft, republish, pause and reopen: the links stay the same.
    const draft = (await http.get(`/api/surveys/${surveyId}/draft`).set(auth).expect(200)).body.version;
    const def = { ...draft.definition, title: 'Links, edited' };
    await http.put(`/api/surveys/${surveyId}/draft`).set(auth).send({ definition: def, expectedUpdatedAt: draft.updatedAt }).expect(200);
    await ensureLaunchCountry(http, surveyId, auth);
    await http.post(`/api/surveys/${surveyId}/publish`).set(auth).expect(201);
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'PAUSED' }).expect(201);
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'LIVE' }).expect(201);
    const again = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body;
    expect(again).toMatchObject({ publicUrl: links.publicUrl, testUrl: links.testUrl, published: true, status: 'LIVE' });
  });

  it('anyone with the public link can answer; each visitor is a new anonymous respondent', async () => {
    const a = await enter(links.publicUrl);
    const b = await enter(links.publicUrl);
    expect(a.state).toBe('in_progress');
    expect(a.isTest).toBe(false);
    expect(a.token).not.toBe(b.token);
    // A uid in the address cannot be used to take over someone else's interview.
    const c = await enter(`${links.publicUrl}?uid=SOMEONE`);
    expect(c.token).not.toBe(a.token);
    const done = (
      await http
        .post(`/api/public/r/${a.token}/answers`)
        .send({ pageId: a.page.id, answers: { Q1: 1 } })
        .expect(200)
    ).body;
    expect(done).toMatchObject({ state: 'finished', status: 'complete', isTest: false });
    const detail = (await http.get(`/api/surveys/${surveyId}`).set(auth).expect(200)).body;
    expect(detail.responseCounts.COMPLETE).toBe(1);
  });

  it('the permanent test link starts a fresh test respondent at each visit, also when paused', async () => {
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'PAUSED' }).expect(201);
    const t1 = await enter(links.testUrl);
    const t2 = await enter(links.testUrl);
    expect(t1).toMatchObject({ state: 'in_progress', isTest: true });
    expect(t2.token).not.toBe(t1.token);
    // Paused: the public link turns new respondents away.
    expect((await enter(links.publicUrl)).state).toBe('finished');
    // A forged test key is not a test.
    expect((await enter(`${links.publicUrl}?test=1&tk=${'0'.repeat(32)}`)).state).toBe('unavailable');
    expect((await enter(`${links.publicUrl}?test=${'0'.repeat(32)}&uid=`)).state).toBe('unavailable');
    expect((await enter(`${links.publicUrl}?test&uid=`)).state).toBe('unavailable');
    // Test links issued before 2026-12-11 (`test=1&tk=<key>`) still work.
    const key = links.testUrl.match(/test=([0-9a-f]{32})/)![1];
    expect(await enter(`${links.publicUrl}?test=1&tk=${key}`)).toMatchObject({ state: 'in_progress', isTest: true });
    await http.post(`/api/surveys/${surveyId}/status`).set(auth).send({ status: 'LIVE' }).expect(201);
  });

  it('a custom URL ending works next to the permanent link and must be unique', async () => {
    const slug = `fb-${run}`;
    const out = (await http.put(`/api/surveys/${surveyId}/access`).set(auth).send({ slug }).expect(200)).body;
    expect(out.customUrl).toMatch(new RegExp(`/s/${slug}$`));
    expect(out.publicUrl).toBe(links.publicUrl);
    expect((await enter(out.customUrl)).state).toBe('in_progress');
    const other = await newPublishedSurvey('Other');
    await http.put(`/api/surveys/${other}/access`).set(auth).send({ slug }).expect(409);
    await http.put(`/api/surveys/${other}/access`).set(auth).send({ slug: 'Bad Slug' }).expect(409);
  });

  it('password, schedule, response limit, one per device and redirect', async () => {
    const id = await newPublishedSurvey('Protected');
    const url = (await http.get(`/api/surveys/${id}/links`).set(auth).expect(200)).body.publicUrl as string;
    await http.put(`/api/surveys/${id}/access`).set(auth).send({ password: 'open sesame' }).expect(200);
    expect(await enter(url)).toMatchObject({ state: 'password', wrong: false });
    expect(await enter(url, { password: 'wrong' })).toMatchObject({ state: 'password', wrong: true });
    expect((await enter(url, { password: 'open sesame' })).state).toBe('in_progress');
    const listed = (await http.get(`/api/surveys/${id}/links`).set(auth).expect(200)).body;
    expect(listed.access.hasPassword).toBe(true);
    expect(JSON.stringify(listed)).not.toContain('scrypt');
    await http.put(`/api/surveys/${id}/access`).set(auth).send({ password: null }).expect(200);

    const future = new Date(Date.now() + 86_400_000).toISOString();
    await http.put(`/api/surveys/${id}/access`).set(auth).send({ startsAt: future }).expect(200);
    expect((await enter(url)).message).toMatch(/not open yet/);
    await http
      .put(`/api/surveys/${id}/access`)
      .set(auth)
      .send({ startsAt: null, endsAt: new Date(Date.now() - 1000).toISOString() })
      .expect(200);
    expect((await enter(url)).message).toMatch(/closed/);
    await http
      .put(`/api/surveys/${id}/access`)
      .set(auth)
      .send({ endsAt: null, responseLimit: 1, completeRedirectUrl: 'https://example.com/thanks' })
      .expect(200);

    const client = { traits: { screen: '1x1x24', tz: 'UTC', platform: 'test' } };
    const r = await enter(url, { client });
    const finished = (
      await http
        .post(`/api/public/r/${r.token}/answers`)
        .send({ pageId: r.page.id, answers: { Q1: 2 } })
        .expect(200)
    ).body;
    expect(finished.redirectUrl).toBe('https://example.com/thanks');
    expect(finished.end).toMatchObject({ fallback: false, delaySeconds: 3 });
    expect((await enter(url)).message).toMatch(/all the responses/);

    await http.put(`/api/surveys/${id}/access`).set(auth).send({ responseLimit: null, onePerDevice: true }).expect(200);
    expect((await enter(url, { client })).message).toMatch(/already taken/);
    expect((await enter(url, { client: { traits: { screen: '2x2x24', tz: 'UTC', platform: 'other' } } })).state).toBe('in_progress');

    await http.put(`/api/surveys/${id}/access`).set(auth).send({ open: false }).expect(200);
    expect((await enter(url)).state).toBe('unavailable');
    await http.put(`/api/surveys/${id}/access`).set(auth).send({ completeRedirectUrl: 'javascript:alert(1)' }).expect(400);
  });
});

describe('survey management', () => {
  it('removes an archived, never-published draft permanently, and nothing that was ever published', async () => {
    const draft = (
      await http
        .post(`/api/projects/${projectId}/surveys`)
        .set(auth)
        .send({ name: `Scratch draft ${run}` })
        .expect(201)
    ).body.id as string;
    // A test answer on the draft does not stop it (test link runs the newest draft).
    const links = (await http.get(`/api/surveys/${draft}/links`).set(auth).expect(200)).body;
    await enter(links.testUrl);
    await http.delete(`/api/surveys/${draft}/permanent`).set(auth).expect(409); // not archived yet
    await http.post(`/api/surveys/${draft}/archive`).set(auth).expect(200);
    // ADR 0078: the admin's own current password confirms it.
    const noPw = await http.delete(`/api/surveys/${draft}/permanent`).set(auth).expect(400);
    expect(noPw.body.code).toBe('PASSWORD_CONFIRM_REQUIRED');
    const badPw = await http.delete(`/api/surveys/${draft}/permanent`).set(auth).send({ currentPassword: 'wrong-password' }).expect(400);
    expect(badPw.body.code).toBe('PASSWORD_CONFIRM_WRONG');
    expect((await http.get(`/api/surveys/${draft}`).set(auth).expect(409)).body.code).toBe('SURVEY_ARCHIVED');
    await http.delete(`/api/surveys/${draft}/permanent`).set(auth).send({ currentPassword: 'correct-horse-battery' }).expect(204);
    await http.get(`/api/surveys/${draft}`).set(auth).expect(404);
    const log = (await http.get('/api/audit?action=survey.delete_permanent').set(auth).expect(200)).body;
    expect(log.items.find((e: { entityId: string }) => e.entityId === draft)?.data).toMatchObject({ name: `Scratch draft ${run}` });

    // Published once, now closed and archived: restore only.
    const once = await newPublishedSurvey(`Published once ${run}`);
    await http.post(`/api/surveys/${once}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    await http.post(`/api/surveys/${once}/archive`).set(auth).expect(200);
    await http.delete(`/api/surveys/${once}/permanent`).set(auth).send({ currentPassword: 'correct-horse-battery' }).expect(409);
    expect((await http.get(`/api/surveys/${once}`).set(auth).expect(409)).body.code).toBe('SURVEY_ARCHIVED');
  });

  it('lists, searches, renames, duplicates, archives and restores surveys', async () => {
    const id = await newPublishedSurvey(`Brand pulse ${run}`);
    await http
      .patch(`/api/surveys/${id}`)
      .set(auth)
      .send({ name: `Brand pulse 2 ${run}`, description: 'Quarterly' })
      .expect(200);
    const list = (
      await http
        .get(`/api/surveys?q=${encodeURIComponent(`pulse 2 ${run}`)}`)
        .set(auth)
        .expect(200)
    ).body;
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ id, name: `Brand pulse 2 ${run}`, description: 'Quarterly', status: 'LIVE', published: true });
    expect(list.items[0].publicUrl).toMatch(new RegExp(`/s/${id}$`));

    const copy = (await http.post(`/api/surveys/${id}/duplicate`).set(auth).send({}).expect(201)).body;
    expect(copy.name).toBe(`Brand pulse 2 ${run} (copy)`);
    expect(copy.status).toBe('DRAFT');
    const copyLinks = (await http.get(`/api/surveys/${copy.id}/links`).set(auth).expect(200)).body;
    expect(copyLinks.publicUrl).not.toMatch(new RegExp(id));

    await http.post(`/api/surveys/${id}/archive`).set(auth).expect(409); // live
    await http.post(`/api/surveys/${id}/status`).set(auth).send({ status: 'PAUSED' }).expect(201);
    await http.post(`/api/surveys/${id}/archive`).set(auth).expect(409); // hold: only Draft or Closed can be archived
    await http.post(`/api/surveys/${id}/status`).set(auth).send({ status: 'CLOSED' }).expect(201);
    await http.post(`/api/surveys/${id}/archive`).set(auth).expect(200);
    const active = (
      await http
        .get(`/api/surveys?q=${encodeURIComponent(`pulse 2 ${run}`)}`)
        .set(auth)
        .expect(200)
    ).body;
    expect(active.items.map((i: { id: string }) => i.id)).not.toContain(id);
    const arch = (
      await http
        .get(`/api/surveys?archived=true&q=${encodeURIComponent(`pulse 2 ${run}`)}`)
        .set(auth)
        .expect(200)
    ).body;
    expect(arch.items.map((i: { id: string }) => i.id)).toEqual([id]);
    // Kunal 2026-12-31: an archived survey cannot be opened (direct URL, API, search) until an admin restores it.
    const paths = ['', '/draft', '/links', '/versions', '/quotas', '/responses', '/fieldwork', '/supervisor', '/analysis/variables'];
    paths.push('/invoice', '/quality', '/security', '/phone', '/reportal', '/media', '/changesets', '/qa/runs', '/test-cases');
    for (const path of paths) {
      const r = await http.get(`/api/surveys/${id}${path}`).set(auth);
      expect(r.status, path).toBe(409);
      expect(r.body.code, path).toBe('SURVEY_ARCHIVED');
      expect(r.body.message, path).toMatch(/Settings > Archived surveys/);
    }
    await http.patch(`/api/surveys/${id}`).set(auth).send({ name: 'Edited while archived' }).expect(409);
    const found = (await http.get(`/api/search?q=${encodeURIComponent(`pulse 2 ${run}`)}`).set(auth)).body as {
      surveys?: Array<{ id: string }>;
    };
    expect((found.surveys ?? []).map((i) => i.id)).not.toContain(id);
    const inProject = (await http.get(`/api/projects/${projectId}/surveys`).set(auth).expect(200)).body as Array<{ id: string }>;
    expect(inProject.map((i) => i.id)).not.toContain(id);
    // ADR 0078: restoring needs the admin's own current password.
    expect((await http.post(`/api/surveys/${id}/restore`).set(auth).send({}).expect(400)).body.code).toBe('PASSWORD_CONFIRM_REQUIRED');
    await http.post(`/api/surveys/${id}/restore`).set(auth).send({ currentPassword: 'nope-nope' }).expect(400);
    await http.post(`/api/surveys/${id}/restore`).set(auth).send({ currentPassword: 'correct-horse-battery' }).expect(200);
    // Restored: it opens again and is back in All surveys with the status it had.
    expect((await http.get(`/api/surveys/${id}`).set(auth).expect(200)).body.status).toBe('CLOSED');
    const back = (
      await http
        .get(`/api/surveys?q=${encodeURIComponent(`pulse 2 ${run}`)}`)
        .set(auth)
        .expect(200)
    ).body;
    expect(back.items.find((i: { id: string }) => i.id === id)).toMatchObject({ status: 'CLOSED' });

    const filtered = (await http.get('/api/surveys?status=draft&sort=name&pageSize=2&page=1').set(auth).expect(200)).body;
    expect(filtered.pageSize).toBe(2);
    expect(filtered.items.every((i: { status: string }) => i.status === 'DRAFT')).toBe(true);
  });

  it('creates a survey from an imported definition and design', async () => {
    const definition = {
      schemaVersion: 1,
      title: 'Imported',
      pages: [{ id: 'P1', questions: [{ id: 'Q1', type: 'open', text: 'Tell us more' }] }],
    };
    const s = (
      await http
        .post(`/api/projects/${projectId}/surveys`)
        .set(auth)
        .send({ name: 'Imported', definition, presentation: { theme: { accent: '#ff0000' } } })
        .expect(201)
    ).body;
    const draft = (await http.get(`/api/surveys/${s.id}/draft`).set(auth).expect(200)).body.version;
    expect(draft.definition.pages[0].questions[0].type).toBe('open');
    expect(draft.presentation.theme.accent).toBe('#ff0000');
    await http
      .post(`/api/projects/${projectId}/surveys`)
      .set(auth)
      .send({ name: 'Bad', definition: { pages: [] } })
      .expect(400);
  });
});

describe('vendor live and test links (2026-12-11)', () => {
  type LiveLink = { vendor: string; code: string; idParam: string; template: string; testTemplate: string };
  let surveyId: string;
  let key: string;

  async function vendorLinks(): Promise<LiveLink[]> {
    return (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body.live;
  }
  async function responseUids(): Promise<string[]> {
    const r = (await http.get(`/api/surveys/${surveyId}/responses?includeTest=true`).set(auth).expect(200)).body;
    return (Array.isArray(r) ? r : r.items).map((x: { uid: string }) => x.uid);
  }

  it('each vendor gets a live link and a test link with the same address, the respondent id last', async () => {
    surveyId = await newPublishedSurvey('Vendor links');
    key = (await http.get(`/api/surveys/${surveyId}/links`).set(auth).expect(200)).body.testUrl.match(/test=([0-9a-f]{32})/)[1];
    await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Panel U', code: 'PU' }).expect(201);
    await http.post(`/api/projects/${projectId}/vendors`).set(auth).send({ name: 'Panel P', code: 'PP', uidParam: 'pid' }).expect(201);
    const [u, p] = await vendorLinks();
    expect(u).toMatchObject({ code: 'PU', idParam: 'uid' });
    expect(u!.template).toMatch(new RegExp(`/s/${surveyId}\\?vid=PU&uid=$`));
    expect(u!.testTemplate).toBe(u!.template.replace(/&uid=$/, `&test=${key}&uid=`));
    expect(p).toMatchObject({ code: 'PP', idParam: 'pid' });
    expect(p!.template).toMatch(/\?vid=PP&pid=$/);
    expect(p!.testTemplate).toBe(p!.template.replace(/&pid=$/, `&test=${key}&pid=`));
  });

  it('the vendor fills in the respondent id at the end, under its own name', async () => {
    const [u, p] = await vendorLinks();
    expect(await enter(`${u!.template}R-100`)).toMatchObject({ state: 'in_progress', isTest: false });
    expect(await enter(`${p!.template}R-200`)).toMatchObject({ state: 'in_progress', isTest: false });
    // Test links: flagged as tests, and a typed id never mixes with a real respondent's.
    expect(await enter(`${p!.testTemplate}R-200`)).toMatchObject({ state: 'in_progress', isTest: true });
    const blank = await enter(u!.testTemplate);
    expect(blank).toMatchObject({ state: 'in_progress', isTest: true });
    const uids = await responseUids();
    expect(uids).toEqual(expect.arrayContaining(['R-100', 'R-200', 'TEST-R-200']));
    expect(uids.filter((x) => /^TEST-[0-9a-f]{12}$/.test(x))).toHaveLength(1);
    // A live link with a made-up test value is refused, not counted as a real respondent.
    expect((await enter(`${u!.template.replace(/&uid=$/, '&test=1&uid=')}R-300`)).state).toBe('unavailable');
  });

  it('refuses respondent id names SampCode uses itself', async () => {
    for (const uidParam of ['vid', 'test', 'tk', 'sig', 'rurl', '1abc', 'p id']) {
      await http
        .post(`/api/projects/${projectId}/vendors`)
        .set(auth)
        .send({ name: 'Bad', code: `B${uidParam.length}`, uidParam })
        .expect(400);
    }
  });

  it('a single issued link uses the vendor name for the respondent id and still verifies when signed', async () => {
    const v = (
      await http
        .post(`/api/projects/${projectId}/vendors`)
        .set(auth)
        .send({ name: 'Signed', code: 'SG', uidParam: 'rid', requireSignedEntry: true })
        .expect(201)
    ).body;
    const issued = (await http.post(`/api/surveys/${surveyId}/links`).set(auth).send({ vendorId: v.id, uid: 'S-1' }).expect(201)).body;
    expect(issued.url).toMatch(/&rid=S-1$/);
    expect(issued.template).toMatch(/&rid=$/);
    expect(await enter(issued.url)).toMatchObject({ state: 'in_progress', isTest: false });
    expect((await enter(issued.url.replace(/S-1$/, 'S-2'))).state).not.toBe('in_progress');
  });
});
