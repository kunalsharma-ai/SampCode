/**
 * Public website (Kunal 2027-01-02): Super admin > Website & SEO settings and the public reads the website uses
 * (GET /api/public/website-seo, GET /api/public/plans). Only the super admin may change the settings; anyone may
 * read them (they are printed in the page's HTML anyway); values are checked (https site address, ids).
 */
import { vi } from 'vitest';

vi.hoisted(() => {
  process.env.ALLOW_SIGNUP = 'true';
  process.env.CALLBACK_WORKER = 'off';
  process.env.JOB_WORKER = 'off';
  process.env.PLATFORM_AUTOMATION = 'off';
  process.env.SIGNUP_RATE_PER_MINUTE = '100';
});

import { hash } from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Prisma } from '@zapx/db';
import { createApp, type ApiApp } from '../src/http/app';
import { PrismaService } from '../src/common/prisma.service';
import { WEBSITE_SEO_KEY } from '../src/website/website-seo';

const run = `ws${Date.now().toString(36)}`;
let app: ApiApp;
let http: ReturnType<typeof request>;
let prisma: PrismaService;
let superAdmin: Record<string, string>;
let admin: Record<string, string>;
let before: { settings: unknown } | null = null;

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  app = createApp();
  await app.init();
  http = request(app.getHttpServer());
  prisma = app.get(PrismaService);
  before = await prisma.platformIntegration.findUnique({ where: { key: WEBSITE_SEO_KEY } });
  const t = await prisma.tenant.create({ data: { name: `Operator ${run}` } });
  await prisma.user.create({
    data: {
      tenantId: t.id,
      email: `super-${run}@test.zapx`,
      name: 'Super',
      role: 'ADMIN',
      superAdmin: true,
      passwordHash: await hash('super-password-1', 4),
    },
  });
  superAdmin = bearer(
    (
      await http
        .post('/api/auth/login')
        .send({ email: `super-${run}@test.zapx`, password: 'super-password-1' })
        .expect(200)
    ).body.token,
  );
  const reg = await http
    .post('/api/auth/register')
    .send({ organization: `Org ${run}`, name: 'Admin', email: `a-${run}@test.zapx`, password: 'correct-horse-battery' })
    .expect(201);
  admin = bearer(reg.body.token);
});

afterAll(async () => {
  if (prisma) {
    if (before)
      await prisma.platformIntegration.update({
        where: { key: WEBSITE_SEO_KEY },
        data: { settings: before.settings as Prisma.InputJsonValue },
      });
    else await prisma.platformIntegration.deleteMany({ where: { key: WEBSITE_SEO_KEY } });
  }
  await app?.close();
});

describe('website SEO settings', () => {
  it('only the super admin may read and change them in the console', async () => {
    await http.get('/api/super/website-seo').set(admin).expect(403);
    await http.put('/api/super/website-seo').set(admin).send({ indexable: false }).expect(403);
    await http.put('/api/super/website-seo').send({ indexable: false }).expect(401);
    await http.get('/api/super/website-seo').set(superAdmin).expect(200);
  });

  it('checks the values', async () => {
    await http.put('/api/super/website-seo').set(superAdmin).send({ siteUrl: 'http://insecure.example' }).expect(400);
    await http.put('/api/super/website-seo').set(superAdmin).send({ siteUrl: 'https://x.example/path' }).expect(400);
    await http.put('/api/super/website-seo').set(superAdmin).send({ ga4Id: 'UA-123' }).expect(400);
    await http.put('/api/super/website-seo').set(superAdmin).send({ ogImage: 'javascript:alert(1)' }).expect(400);
    await http.put('/api/super/website-seo').set(superAdmin).send({ googleVerification: '<meta>' }).expect(400);
    await http
      .put('/api/super/website-seo')
      .set(superAdmin)
      .send({ pages: { whySampcode: { title: 'x'.repeat(71) } } })
      .expect(400);
  });

  it('saves, audits and serves them publicly', async () => {
    const body = {
      siteUrl: 'https://studio.example.com',
      indexable: true,
      ogImage: '/showcase/og-sampcode.png',
      ga4Id: 'G-ABC1234',
      googleVerification: 'abc_DEF-123',
      pages: { whySampcode: { title: `Survey software ${run}`, keywords: ['survey software', '', 'CATI'] }, login: { indexable: false } },
    };
    const saved = await http.put('/api/super/website-seo').set(superAdmin).send(body).expect(200);
    expect(saved.body.settings.pages.whySampcode.keywords).toEqual(['survey software', 'CATI']);
    const pub = await http.get('/api/public/website-seo').expect(200);
    expect(pub.headers['cache-control']).toContain('max-age=60');
    expect(pub.body.settings).toMatchObject({ siteUrl: 'https://studio.example.com', ga4Id: 'G-ABC1234' });
    expect(pub.body.settings.pages.whySampcode.title).toBe(`Survey software ${run}`);
    expect(pub.body.settings.pages.login.indexable).toBe(false);
    const audit = await prisma.auditEvent.findFirst({ where: { action: 'platform.website_seo_update' }, orderBy: { createdAt: 'desc' } });
    expect(audit?.entityId).toBe(WEBSITE_SEO_KEY);
  });
});

describe('public plans', () => {
  it('lists active plans with limits and feature labels, nothing about organizations', async () => {
    const r = await http.get('/api/public/plans').expect(200);
    expect(r.body.totalFeatures).toBeGreaterThan(0);
    expect(Array.isArray(r.body.plans)).toBe(true);
    const active = await prisma.subscriptionPlan.count({ where: { active: true } });
    expect(r.body.plans).toHaveLength(active);
    for (const p of r.body.plans) {
      expect(Object.keys(p).sort()).toEqual(
        ['code', 'currency', 'description', 'features', 'interval', 'limits', 'name', 'priceCents'].sort(),
      );
      expect(p.limits).toHaveProperty('seats');
      expect(p.features.every((f: unknown) => typeof f === 'string')).toBe(true);
    }
  });
});
