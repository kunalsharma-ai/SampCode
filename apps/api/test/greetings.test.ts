/** Greetings (Kunal 2026-12-31, ADR 0094): organization greeting manager, member preferences and real-data context. */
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
import { sanitizeSettings, validateSettings } from '../src/users/greetings';

const run = `grt${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let admin: Record<string, string>;
let programmer: Record<string, string>;

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Asha Admin', email: `org-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  await http
    .post('/api/users')
    .set(admin)
    .send({ name: 'Pat Programmer', email: `pat-${run}@test.zapx`, role: 'PROGRAMMER', password: 'correct-horse-battery-2' })
    .expect(201);
  const login = await http
    .post('/api/auth/login')
    .send({ email: `pat-${run}@test.zapx`, password: 'correct-horse-battery-2' })
    .expect(200);
  programmer = { Authorization: `Bearer ${login.body.token}` };
});

afterAll(async () => {
  await app?.close();
});

describe('Greeting settings (pure)', () => {
  it('fills defaults, drops unknown keys and keeps limits', () => {
    const s = sanitizeSettings({ categories: { daily: { enabled: false, roles: ['ADMIN', 'NOPE'] } }, nonsense: 1 });
    expect(s.categories.daily).toMatchObject({ enabled: false, roles: ['ADMIN'], frequency: 'day' });
    expect(s.categories.login.enabled).toBe(true);
    expect(s.welcomeBackDays).toBe(3);
    expect(s).not.toHaveProperty('nonsense');
    expect(validateSettings({ categories: { nope: {} } })[0]?.path).toBe('categories.nope');
    expect(validateSettings({ messages: [{ category: 'daily', title: '' }] })[0]?.message).toBe('Write the greeting');
    expect(validateSettings({ occasions: [{ name: 'X', startsOn: '2027-02-10', endsOn: '2027-02-01' }] })[0]?.path).toBe(
      'occasions.0.endsOn',
    );
    expect(validateSettings({ welcomeBackDays: 0 })).toHaveLength(1);
  });
});

describe('Greetings API', () => {
  it('gives the first visit, then counts the days from it; baselines milestones so nothing is celebrated late', async () => {
    const first = (await http.get('/api/me/greetings').set(admin).expect(200)).body;
    expect(first.context.firstVisit).toBe(true);
    expect(first.context.name).toBe('Asha Admin');
    expect(first.prefs).toEqual({ level: 'cinematic', sound: false, volume: 40 });
    expect(first.settings.categories.achievement.enabled).toBe(true);
    expect(first.context.milestones).toEqual([]);
    const second = (await http.get('/api/me/greetings').set(admin).expect(200)).body;
    expect(second.context.firstVisit).toBe(false);
    expect(second.context.daysAway).toBe(0);
  });

  it('reports a new milestone from real data once, until it is marked as seen', async () => {
    const created = await http
      .post('/api/surveys')
      .set(admin)
      .send({ name: `Survey ${run}` });
    expect([200, 201]).toContain(created.status);
    const ctx = (await http.get('/api/me/greetings').set(admin).expect(200)).body.context;
    expect(ctx.counts.surveys).toBe(1);
    expect(ctx.milestones).toContain('first_survey');
    expect(ctx.lastSurvey?.name).toBe(`Survey ${run}`);
    await http
      .post('/api/me/greetings/seen')
      .set(admin)
      .send({ milestones: ['first_survey'] })
      .expect(200);
    await http
      .post('/api/me/greetings/seen')
      .set(admin)
      .send({ milestones: ['made_up'] })
      .expect(400);
    const again = (await http.get('/api/me/greetings').set(admin).expect(200)).body.context;
    expect(again.milestones).not.toContain('first_survey');
  });

  it('saves the member’s own preferences', async () => {
    const saved = (await http.put('/api/me/greetings/prefs').set(programmer).send({ level: 'light', sound: true, volume: 250 }).expect(200))
      .body;
    expect(saved).toEqual({ level: 'light', sound: true, volume: 100 });
    const back = (await http.get('/api/me/greetings').set(programmer).expect(200)).body;
    expect(back.prefs).toEqual(saved);
  });

  it('lets only administrators manage the organization’s greetings, and filters them per role', async () => {
    await http.get('/api/tenant/greetings').set(programmer).expect(403);
    await http.put('/api/tenant/greetings').set(programmer).send({}).expect(403);
    await http
      .put('/api/tenant/greetings')
      .set(admin)
      .send({ messages: [{ category: 'daily', title: '' }] })
      .expect(400);
    const body = {
      categories: {
        welcome_back: { enabled: false, roles: ['ADMIN', 'PROGRAMMER'] },
        daily: { enabled: true, roles: ['ADMIN'], hiddenBuiltIns: ['daily-x1'] },
      },
      messages: [
        { category: 'daily', title: 'Morning, {name}!', time: 'morning' },
        { category: 'daily', title: 'Old one', archived: true },
      ],
      occasions: [
        { name: 'Founders day', startsOn: '2027-03-01', yearly: true, theme: 'lanterns', roles: ['ADMIN'] },
        { name: 'Team offsite', startsOn: '2027-05-01', endsOn: '2027-05-03', theme: 'confetti' },
      ],
      welcomeBackDays: 7,
    };
    const saved = (await http.put('/api/tenant/greetings').set(admin).send(body).expect(200)).body;
    expect(saved.messages).toHaveLength(2);
    expect(saved.messages[0].id).toBeTruthy();
    expect(saved.occasions[0].endsOn).toBe('2027-03-01');
    expect(saved.welcomeBackDays).toBe(7);

    const forProgrammer = (await http.get('/api/me/greetings').set(programmer).expect(200)).body.settings;
    expect(forProgrammer.categories.daily.enabled).toBe(false); // daily only for admins now
    expect(forProgrammer.categories.welcome_back.enabled).toBe(false);
    expect(forProgrammer.messages.map((m: { title: string }) => m.title)).toEqual(['Morning, {name}!']); // archived left out
    expect(forProgrammer.occasions.map((o: { name: string }) => o.name)).toEqual(['Team offsite']); // Founders day is for admins
    const forAdmin = (await http.get('/api/me/greetings').set(admin).expect(200)).body.settings;
    expect(forAdmin.categories.daily).toMatchObject({ enabled: true, hiddenBuiltIns: ['daily-x1'] });
    expect(forAdmin.occasions).toHaveLength(2);

    const log = (await http.get('/api/audit').set(admin).expect(200)).body;
    const items = (Array.isArray(log) ? log : log.items) as Array<{ action: string }>;
    expect(items.some((e) => e.action === 'tenant.greetings_update')).toBe(true);
  });
});
