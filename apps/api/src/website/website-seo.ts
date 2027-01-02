/**
 * Search settings of the public SampCode web pages (Kunal 2027-01-02, docs/seo/README.md): titles, descriptions,
 * keywords, the site address used in canonical links and the sitemap, whether search engines may index the pages,
 * social sharing picture, Search Console / Bing verification codes and the Google Analytics 4 or Tag Manager id.
 *
 * Managed by the super admin (Super admin > Website & SEO) because the public pages belong to the whole
 * installation, not to one organization. Stored as the non-secret `settings` of the PlatformIntegration row
 * `website_seo` (that row is not an integration, so the integrations cache skips it). Nothing here is secret: the
 * same values are printed in the public page's HTML, so GET /api/public/website-seo may answer without sign-in.
 * Fields left empty use the defaults in apps/studio/lib/showcase/content.ts.
 */
import type { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import type { AuthUser } from '../auth/auth.types';
import type { AuditService } from '../common/audit.service';
import type { BillingService } from '../plans/billing.service';
import type { PrismaService } from '../common/prisma.service';
import { parseBody } from '../common/validation';
import type { RouteKit } from '../http/routes';
import { readLimits } from '../super-admin/plan-catalog.service';
import { FEATURES } from '../super-admin/features';

export const WEBSITE_SEO_KEY = 'website_seo';

const text = (max: number) => z.string().trim().max(max);
const token = z
  .string()
  .trim()
  .max(120)
  .regex(/^[A-Za-z0-9_\-.=]*$/, 'Use only the code itself: letters, digits, - _ . =');
/** An https address, or a path on this site (for the sharing picture). */
const addressOrPath = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^\/[^/]/.test(v) || /^https:\/\/[^\s]+$/i.test(v), 'Use an https:// address or a path starting with /');

const pageSchema = z
  .object({
    title: text(70),
    description: text(170),
    keywords: z
      .array(text(60))
      .max(30)
      .transform((a) => a.filter(Boolean)),
    /** Search engines may show this page (meta robots index/noindex). */
    indexable: z.boolean(),
  })
  .partial();

export const websiteSeoSchema = z
  .object({
    /** Public address of the studio, e.g. https://studio.sampledge.com (canonical links, sitemap, social cards). */
    siteUrl: z
      .string()
      .trim()
      .max(200)
      .refine(
        (v) => v === '' || /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(v),
        'Use https://host with no path, e.g. https://studio.sampledge.com',
      ),
    /** Master switch: off = every public page says noindex and robots.txt disallows everything. */
    indexable: z.boolean(),
    ogImage: addressOrPath,
    twitterHandle: z
      .string()
      .trim()
      .max(16)
      .refine((v) => v === '' || /^@[A-Za-z0-9_]{1,15}$/.test(v), 'Use @handle'),
    googleVerification: token,
    bingVerification: token,
    ga4Id: z
      .string()
      .trim()
      .max(20)
      .refine((v) => v === '' || /^G-[A-Z0-9]{4,14}$/.test(v), 'A Google Analytics 4 id looks like G-XXXXXXX'),
    gtmId: z
      .string()
      .trim()
      .max(20)
      .refine((v) => v === '' || /^GTM-[A-Z0-9]{4,10}$/.test(v), 'A Tag Manager id looks like GTM-XXXXXXX'),
    pages: z.object({ whySampcode: pageSchema, login: pageSchema }).partial(),
  })
  .partial();

export type WebsiteSeo = z.infer<typeof websiteSeoSchema>;

/** Stored values, cleaned (a row saved by an older version keeps only what still passes the schema). */
function clean(raw: unknown): WebsiteSeo {
  const r = websiteSeoSchema.safeParse(raw ?? {});
  return r.success ? r.data : {};
}

export class WebsiteSeoService {
  /** The public answer is read by every page render of the public pages: keep it for a short while. */
  private cache: { at: number; value: { settings: WebsiteSeo; updatedAt: string | null } } | null = null;
  private static readonly TTL_MS = 30_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  async get(): Promise<{ settings: WebsiteSeo; updatedAt: string | null }> {
    if (this.cache && Date.now() - this.cache.at < WebsiteSeoService.TTL_MS) return this.cache.value;
    const row = await this.prisma.platformIntegration.findUnique({ where: { key: WEBSITE_SEO_KEY } });
    const value = { settings: clean(row?.settings), updatedAt: row?.updatedAt?.toISOString() ?? null };
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** Public plan list, kept for a short while like the settings. */
  private plansCache: { at: number; value: Awaited<ReturnType<typeof publicPlans>> } | null = null;
  async plans() {
    if (this.plansCache && Date.now() - this.plansCache.at < WebsiteSeoService.TTL_MS) return this.plansCache.value;
    const value = await publicPlans(this.prisma, this.billing);
    this.plansCache = { at: Date.now(), value };
    return value;
  }

  async save(user: AuthUser, body: unknown) {
    const settings = parseBody(websiteSeoSchema, body);
    await this.prisma.platformIntegration.upsert({
      where: { key: WEBSITE_SEO_KEY },
      create: { key: WEBSITE_SEO_KEY, enabled: true, settings: settings as Prisma.InputJsonValue, updatedById: user.id },
      update: { settings: settings as Prisma.InputJsonValue, updatedById: user.id },
    });
    this.cache = null;
    await this.audit.record(user, 'platform.website_seo_update', 'Platform', WEBSITE_SEO_KEY, {
      fields: Object.keys(settings),
      bySuperAdmin: user.email,
    });
    return this.get();
  }
}

/**
 * The subscription plans for the public pricing section (Kunal 2027-01-02: "fetch pricing from the backend, do not
 * hardcode or invent plans"). Only active plans, in the super admin's order, with what a visitor needs: name,
 * description, display price (priceCents 0 = no public price, shown as "Contact sales"), limits and the labels of
 * the web features the plan includes. Nothing about organizations or usage.
 */
export async function publicPlans(prisma: PrismaService, billing: BillingService) {
  const saved = await prisma.subscriptionPlan.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }] });
  const rows = await Promise.all(
    saved.filter((p) => p.public).map(async (p) => ({ ...p, priceCents: 0, ...(await billing.shownPrice(p)) })),
  );
  const labels = new Map(FEATURES.map((f) => [f.key, f.label]));
  const allWeb = FEATURES.filter((f) => f.surfaces.includes('web')).length;
  return {
    totalFeatures: allWeb,
    plans: rows.map((p) => ({
      code: p.code,
      name: p.name,
      description: p.description,
      priceCents: p.priceCents,
      currency: p.currency,
      interval: p.interval,
      limits: readLimits(p.limits),
      features: p.webFeatures.map((k) => labels.get(k)).filter((l): l is string => !!l),
    })),
  };
}

/** Super admin routes (SuperAdminController name = super admin gate) and the public read. */
export function websiteSeoRoutes(r: Router, svc: WebsiteSeoService, kit: RouteKit) {
  r.get(
    '/api/super/website-seo',
    ...kit.route({ controller: 'SuperAdminController', handler: 'websiteSeo', method: 'get' }, () => svc.get()),
  );
  r.put(
    '/api/super/website-seo',
    ...kit.route({ controller: 'SuperAdminController', handler: 'updateWebsiteSeo', method: 'put' }, (req) =>
      svc.save(req.user as AuthUser, req.body),
    ),
  );
  r.get(
    '/api/public/website-seo',
    ...kit.route(
      {
        controller: 'WebsiteController',
        handler: 'seo',
        method: 'get',
        public: true,
        throttle: { limit: 120, ttl: 60_000 },
        headers: [['Cache-Control', 'public, max-age=60']],
      },
      () => svc.get(),
    ),
  );
  r.get(
    '/api/public/plans',
    ...kit.route(
      {
        controller: 'WebsiteController',
        handler: 'plans',
        method: 'get',
        public: true,
        throttle: { limit: 120, ttl: 60_000 },
        headers: [['Cache-Control', 'public, max-age=60']],
      },
      () => svc.plans(),
    ),
  );
}
