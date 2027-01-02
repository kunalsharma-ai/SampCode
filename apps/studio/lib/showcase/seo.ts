/**
 * Server-side reads for the public website: the search settings the super admin keeps (Super admin > Website &
 * SEO, GET /api/public/website-seo) merged with the defaults in content.ts, and the plan catalogue for the pricing
 * section (GET /api/public/plan-catalogue). The settings are cached by Next.js for five minutes, the plans for some
 * seconds, so a changed price shows within a minute. Both fall back quietly (defaults, no plans) when the API cannot
 * be reached, for example while the studio is being built.
 */
import { SEO_DEFAULTS } from './content';

const API = process.env.ZAPX_API_URL ?? 'http://localhost:4000';
const REVALIDATE = 300;
/** Used when the super admin has not set the site address. */
export const DEFAULT_SITE_URL = process.env.PUBLIC_SITE_URL ?? 'https://studio.sampledge.com';

interface PageSeo {
  title?: string;
  description?: string;
  keywords?: string[];
  indexable?: boolean;
}
export interface StoredSeo {
  siteUrl?: string;
  indexable?: boolean;
  ogImage?: string;
  twitterHandle?: string;
  googleVerification?: string;
  bingVerification?: string;
  ga4Id?: string;
  gtmId?: string;
  pages?: { whySampcode?: PageSeo; login?: PageSeo };
}

/** GET /api/public/plan-catalogue: the same shape and the same plans as on the Sampledge website. */
export interface PublicPlan {
  key: string;
  name: string;
  text: string;
  /** When filled in, shown instead of the prices. */
  priceText: string;
  /** `amount` is before tax and for the whole period. 0 is free; no price at all is "contact sales". */
  prices: Array<{ currency: string; every: 'month' | 'quarter' | 'year'; amount: number }>;
  highlighted: boolean;
  /** The same ones in the same order in every plan. */
  features: Array<{ name: string; text: string; group: string | null; included: boolean }>;
  /** Null is "no limit". */
  limits: Array<{ name: string; unit: string; value: number | null }>;
  points: string[];
}
export interface PublicPlans {
  /** False: free of charge, so there are no plans to show. */
  subscriptions: boolean;
  per: string;
  currencies: string[];
  plans: PublicPlan[];
}

async function getJson<T>(path: string, cached = true): Promise<T | null> {
  try {
    const keep = cached ? { next: { revalidate: REVALIDATE } } : { cache: 'no-store' as const };
    const res = await fetch(`${API}${path}`, { ...keep, signal: AbortSignal.timeout(2500) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

const filled = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

export interface WebsiteSeo {
  siteUrl: string;
  indexable: boolean;
  ogImage: string;
  twitterHandle?: string;
  googleVerification?: string;
  bingVerification?: string;
  ga4Id?: string;
  gtmId?: string;
  home: { title: string; description: string; keywords: string[]; indexable: boolean };
  login: { title: string; description: string; indexable: boolean };
}

export async function getWebsiteSeo(): Promise<WebsiteSeo> {
  const saved = (await getJson<{ settings: StoredSeo }>('/api/public/website-seo'))?.settings ?? {};
  const siteUrl = (filled(saved.siteUrl) ?? DEFAULT_SITE_URL).replace(/\/$/, '');
  const indexable = saved.indexable ?? true;
  const home = saved.pages?.whySampcode ?? {};
  const login = saved.pages?.login ?? {};
  const og = filled(saved.ogImage) ?? SEO_DEFAULTS.ogImage;
  return {
    siteUrl,
    indexable,
    ogImage: og.startsWith('/') ? `${siteUrl}${og}` : og,
    twitterHandle: filled(saved.twitterHandle),
    googleVerification: filled(saved.googleVerification),
    bingVerification: filled(saved.bingVerification),
    ga4Id: filled(saved.ga4Id),
    gtmId: filled(saved.gtmId),
    home: {
      title: filled(home.title) ?? SEO_DEFAULTS.title,
      description: filled(home.description) ?? SEO_DEFAULTS.description,
      keywords: home.keywords?.length ? home.keywords : [...SEO_DEFAULTS.keywords],
      indexable: indexable && home.indexable !== false,
    },
    login: {
      title: filled(login.title) ?? SEO_DEFAULTS.loginTitle,
      description: filled(login.description) ?? SEO_DEFAULTS.loginDescription,
      indexable: indexable && login.indexable !== false,
    },
  };
}

/** Not Next.js' own cache: after a quiet hour that one would show the next visitor an old price once more. */
const PLANS_MS = 15_000;
let plans: { at: number; value: PublicPlans } | null = null;
export async function getPublicPlans(): Promise<PublicPlans | null> {
  if (plans && Date.now() - plans.at < PLANS_MS) return plans.value;
  const data = await getJson<PublicPlans>('/api/public/plan-catalogue', false);
  // Never an old price: when the plans cannot be read, the page says so.
  plans = data && Array.isArray(data.plans) ? { at: Date.now(), value: data } : null;
  return plans?.value ?? null;
}
