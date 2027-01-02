/**
 * Search details of the sign-in page (the page itself is a client component). Title and description come from
 * Super admin > Website & SEO, with defaults in lib/showcase/content.ts; canonical is /login.
 */
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { getWebsiteSeo } from '@/lib/showcase/seo';

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getWebsiteSeo();
  const url = `${seo.siteUrl}/login`;
  return {
    metadataBase: new URL(seo.siteUrl),
    title: { absolute: seo.login.title },
    description: seo.login.description,
    alternates: { canonical: url },
    robots: seo.login.indexable ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: {
      type: 'website',
      url,
      siteName: 'SampCode by Sampledge',
      title: seo.login.title,
      description: seo.login.description,
      images: [seo.ogImage],
    },
    twitter: { card: 'summary_large_image', title: seo.login.title, description: seo.login.description, images: [seo.ogImage] },
  };
}

export default function LoginLayout({ children }: { children: ReactNode }) {
  return children;
}
