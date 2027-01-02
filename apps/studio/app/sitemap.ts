/**
 * sitemap.xml with image entries (docs/seo/README.md). Lists the canonical public pages only: the website at the
 * site root (the same page as /why-sampcode, whose canonical points here) and the sign-in page. New public
 * pages must be added here. Empty when the super admin turned indexing off.
 */
import type { MetadataRoute } from 'next';
import { SHOWCASE } from '@/lib/showcase/content';
import { getWebsiteSeo } from '@/lib/showcase/seo';
import { SCREEN_SRC } from '@/components/showcase/ShowcaseContent';

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const seo = await getWebsiteSeo();
  if (!seo.indexable) return [];
  const now = new Date();
  const pages: MetadataRoute.Sitemap = [];
  if (seo.home.indexable)
    pages.push({
      url: `${seo.siteUrl}/`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1,
      images: SHOWCASE.tour.screens.map((s) => `${seo.siteUrl}${SCREEN_SRC(s.id)}`),
    });
  if (seo.login.indexable) pages.push({ url: `${seo.siteUrl}/login`, lastModified: now, changeFrequency: 'yearly', priority: 0.4 });
  return pages;
}
