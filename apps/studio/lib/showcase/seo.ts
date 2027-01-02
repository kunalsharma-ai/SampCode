/**
 * Server-side reads for the public website: the search settings the super admin keeps (Super admin > Website &
 * SEO, GET /api/public/website-seo) merged with the defaults in content.ts, and the plan catalogue for the pricing
 * section (GET /api/public/plans). Both are cached by Next.js for five minutes and fall back quietly (defaults,
 * no plans) when the API cannot be reached, for example while the studio is being built.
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

export interface PublicPlan {
  code: string;
  name: string;
  description: string;
  priceCents: number;
  currency: string;
  interval: string;
  limits: {
    seats: number | null;
    interviewers: number | null;
    liveSurveys: number | null;
    completesPerMonth: number | null;
    sso: boolean;
    scim: boolean;
  };
  features: string[];
}
export interface PublicPlans {
  totalFeatures: number;
  plans: PublicPlan[];
}

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API}${path}`, { next: { revalidate: REVALIDATE }, signal: AbortSignal.timeout(2500) });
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

export async function getPublicPlans(): Promise<PublicPlans | null> {
  const data = await getJson<PublicPlans>('/api/public/plans');
  return data && Array.isArray(data.plans) ? data : null;
}
