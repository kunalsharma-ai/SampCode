/**
 * Google Translate in the Languages tab (Kunal, 2026-12-16): the API key is set in Settings >
 * Integrations (stored in the database, never the environment), the survey's questions and answers are
 * translated as "machine" (to review) translations, piping placeholders come back untouched, and an
 * organization that blocks outside processors cannot use it.
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
  process.env.GOOGLE_TRANSLATE_API_BASE = 'http://127.0.0.1:5297';
});

import { createServer, type Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { googleLanguage, protect, unprotect } from '../src/surveys/google-translate';

const run = `gt${Date.now().toString(36)}`;
const KEY = 'AIzaTestKey0123456789abcdefGHIJ';
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let admin: Record<string, string>;
let tenantId: string;
let projectId: string;
let operatorsBefore: string[] = [];
let stand: Server;
const calls: Array<{ key?: string; body: { q: string[]; source: string; target: string; format: string } }> = [];

beforeAll(async () => {
  // A stand-in for Google: "translates" by upper-casing everything outside the protected spans.
  stand = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const json = (status: number, body: unknown) =>
        void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
      if (req.headers['x-goog-api-key'] !== KEY) return json(403, { error: { message: 'API key not valid.' } });
      if (req.url?.startsWith('/language/translate/v2/languages')) return json(200, { data: { languages: [{ language: 'fr' }] } });
      if (req.url === '/language/translate/v2' && req.method === 'POST') {
        const body = JSON.parse(raw);
        calls.push({ key: req.headers['x-goog-api-key'] as string, body });
        return json(200, {
          data: {
            translations: body.q.map((h: string) => ({
              translatedText: h
                .split(/(<span translate="no">[\s\S]*?<\/span>)/)
                .map((part: string) => (part.startsWith('<span') ? part : `${body.target}:${part.toUpperCase()}`))
                .join(''),
            })),
          },
        });
      }
      json(404, {});
    });
  });
  await new Promise<void>((r) => stand.listen(5297, '127.0.0.1', r));

  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = { Authorization: `Bearer ${reg.body.token}` };
  tenantId = (await http.get('/api/auth/me').set(admin).expect(200)).body.tenant.id;
  operatorsBefore = (await prisma.tenant.findMany({ where: { platformOperator: true }, select: { id: true } })).map((t) => t.id);
  await prisma.tenant.updateMany({ data: { platformOperator: false } });
  await prisma.tenant.update({ where: { id: tenantId }, data: { platformOperator: true } });
  projectId = (
    await http
      .post('/api/projects')
      .set(admin)
      .send({ name: `P ${run}` })
      .expect(201)
  ).body.id;
});

afterAll(async () => {
  await prisma?.platformIntegration.deleteMany({ where: { key: 'googletranslate' } });
  if (prisma) {
    await prisma.tenant.updateMany({ data: { platformOperator: false } });
    await prisma.tenant.updateMany({ where: { id: { in: operatorsBefore } }, data: { platformOperator: true } });
  }
  await app?.close();
  await new Promise<void>((r) => (stand ? stand.close(() => r()) : r()));
});

describe('Google Translate helpers', () => {
  it('protects piping placeholders and keeps line breaks', () => {
    const html = protect('Hi {{Q1}}, pick up to {max} <b>&\nthanks');
    expect(html).toBe('Hi <span translate="no">{{Q1}}</span>, pick up to <span translate="no">{max}</span> &lt;b&gt;&amp;<br>thanks');
    expect(unprotect('Salut <span translate="no">{{Q1}}</span> &amp; &#39;x&#39;<br>merci')).toBe("Salut {{Q1}} & 'x'\nmerci");
  });
  it('maps survey language tags to Google codes', () => {
    expect(googleLanguage('zh-Hans')).toBe('zh-CN');
    expect(googleLanguage('zh-Hant')).toBe('zh-TW');
    expect(googleLanguage('es-MX')).toBe('es');
    expect(googleLanguage('pt-PT')).toBe('pt-PT');
    expect(googleLanguage('he')).toBe('iw');
    expect(googleLanguage('fr')).toBe('fr');
  });
});

describe('Translate with Google', () => {
  it('needs the key from Settings > Integrations, then translates questions and answers for review', async () => {
    const s = (await http.post(`/api/projects/${projectId}/surveys`).set(admin).send({ name: 'Translate me' }).expect(201)).body;
    const draft = (await http.get(`/api/surveys/${s.id}/draft`).set(admin).expect(200)).body;
    const version = draft.version ?? draft;
    const def = {
      ...version.definition,
      pages: [
        {
          id: 'P1',
          questions: [
            {
              id: 'Q1',
              type: 'single',
              text: 'Which brand?',
              options: [
                { code: 1, label: 'Alpha' },
                { code: 2, label: 'Beta' },
              ],
            },
            { id: 'Q2', type: 'open', text: 'Why {{Q1}}?' },
          ],
        },
      ],
    };
    const saved = (
      await http.put(`/api/surveys/${s.id}/draft`).set(admin).send({ definition: def, expectedUpdatedAt: version.updatedAt }).expect(200)
    ).body.version;
    const pres = { ...saved.presentation, languages: [{ tag: 'fr', name: 'Français', enabled: false, texts: {} }] };
    await http
      .put(`/api/surveys/${s.id}/draft/presentation`)
      .set(admin)
      .send({ presentation: pres, expectedUpdatedAt: saved.updatedAt })
      .expect(200);

    // Not connected yet: the engine is off and the call explains where the key goes.
    expect((await http.get(`/api/surveys/${s.id}/translate/engines`).set(admin).expect(200)).body).toMatchObject({ google: false });
    const off = await http.post(`/api/surveys/${s.id}/translate`).set(admin).send({ language: 'fr', engine: 'google' }).expect(503);
    expect(off.body.message).toMatch(/Settings > Integrations > Google Translate/);

    // The key is entered in the app and stored in the database.
    await http
      .put('/api/platform/integrations/googletranslate')
      .set(admin)
      .send({ enabled: true, values: { apiKey: KEY } })
      .expect(200);
    const row = await prisma.platformIntegration.findUnique({ where: { key: 'googletranslate' } });
    expect(row?.enabled).toBe(true);
    expect(JSON.stringify(row?.settings)).not.toContain(KEY);
    expect((await http.post('/api/platform/integrations/googletranslate/test').set(admin).send({}).expect(200)).body.ok).toBe(true);
    expect((await http.get(`/api/surveys/${s.id}/translate/engines`).set(admin).expect(200)).body).toMatchObject({ google: true });

    // One question first (as the per-question Translate button does).
    const one = await http
      .post(`/api/surveys/${s.id}/translate`)
      .set(admin)
      .send({ language: 'fr', engine: 'google', keys: ['q.Q2.text'] })
      .expect(201);
    expect(one.body).toMatchObject({ requested: 1, translated: 1, model: 'Google Translate' });
    let texts = one.body.version.presentation.languages[0].texts;
    expect(texts['q.Q2.text']).toEqual({ text: 'fr:WHY {{Q1}}fr:?', source: 'Why {{Q1}}?', status: 'machine' });
    expect(texts['q.Q1.text']).toBeUndefined();
    expect(calls.at(-1)?.body).toMatchObject({ source: 'en', target: 'fr', format: 'html' });

    // Then everything still missing.
    const all = await http.post(`/api/surveys/${s.id}/translate`).set(admin).send({ language: 'fr', engine: 'google' }).expect(201);
    texts = all.body.version.presentation.languages[0].texts;
    expect(texts['q.Q1.text'].text).toBe('fr:WHICH BRAND?');
    expect(texts['q.Q1.opt.2']).toMatchObject({ text: 'fr:BETA', status: 'machine' });
    expect(texts['q.Q2.text'].text).toBe('fr:WHY {{Q1}}fr:?');
    expect(all.body.requested).toBeGreaterThan(3);
    const audit = await prisma.auditEvent.findFirst({ where: { action: 'survey.translate.google', entityId: s.id } });
    expect(audit).not.toBeNull();

    // An organization that blocks outside processors cannot send texts to Google.
    await prisma.tenant.update({ where: { id: tenantId }, data: { blockExternalProcessors: true } });
    expect((await http.get(`/api/surveys/${s.id}/translate/engines`).set(admin).expect(200)).body).toMatchObject({
      google: false,
      googleBlocked: true,
    });
    await http.post(`/api/surveys/${s.id}/translate`).set(admin).send({ language: 'fr', engine: 'google' }).expect(403);
    await prisma.tenant.update({ where: { id: tenantId }, data: { blockExternalProcessors: false } });
  });
});
