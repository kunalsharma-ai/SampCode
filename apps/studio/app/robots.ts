/**
 * robots.txt (docs/seo/README.md). Search engines may read the public website (/, /why-sampcode), the sign-in
 * page and the public pictures; the application, the API and respondent links stay out of search. When the super
 * admin turns indexing off (Super admin > Website & SEO), everything is disallowed.
 */
import type { MetadataRoute } from 'next';
import { getWebsiteSeo } from '@/lib/showcase/seo';

export const revalidate = 300;

const PRIVATE = [
  '/api/',
  '/surveys',
  '/projects',
  '/companies',
  '/library',
  '/calls',
  '/automation',
  '/reports',
  '/reportal',
  '/settings',
  '/super-admin',
  '/console',
  '/account',
  '/support',
  '/appearance',
  '/suspended',
  '/reset-password',
  '/forgot-password',
];

export default async function robots(): Promise<MetadataRoute.Robots> {
  const seo = await getWebsiteSeo();
  if (!seo.indexable) return { rules: [{ userAgent: '*', disallow: '/' }] };
  return {
    rules: [{ userAgent: '*', allow: ['/$', '/why-sampcode', '/login', '/showcase/', '/brand/', '/fonts/'], disallow: PRIVATE }],
    sitemap: `${seo.siteUrl}/sitemap.xml`,
    host: seo.siteUrl,
  };
}
