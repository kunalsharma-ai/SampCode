/**
 * The public SampCode website (Kunal 2027-01-02). Served at `/` for signed-out visitors (middleware.ts rewrites
 * there) and at /why-sampcode for anyone; the canonical address is always the site root, so search engines see
 * one page. SEO standards (docs/seo/README.md): unique title and description from Super admin > Website & SEO,
 * one H1, canonical, Open Graph and X cards, JSON-LD (Organization, WebSite, WebPage, SoftwareApplication,
 * BreadcrumbList, FAQPage for the visible FAQ), and optional Search Console / Bing / GA4 / Tag Manager codes.
 * Rendered on request: saved SEO settings show within five minutes and plan changes within one, without a deploy.
 */
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { SHOWCASE } from '@/lib/showcase/content';
import { getPublicPlans, getWebsiteSeo, type PublicPlans } from '@/lib/showcase/seo';
import { ShowcaseContent, SCREEN_SRC } from '@/components/showcase/ShowcaseContent';
import { Analytics } from '@/components/showcase/Analytics';

export const revalidate = 300;

export const viewport: Viewport = { themeColor: '#080d1c', colorScheme: 'light' };

export async function generateMetadata(): Promise<Metadata> {
  const seo = await getWebsiteSeo();
  const url = `${seo.siteUrl}/`;
  return {
    metadataBase: new URL(seo.siteUrl),
    title: { absolute: seo.home.title },
    description: seo.home.description,
    keywords: seo.home.keywords,
    applicationName: 'SampCode',
    authors: [{ name: 'Sampledge' }],
    creator: 'Sampledge',
    publisher: 'Sampledge',
    category: 'Business software',
    alternates: { canonical: url, languages: { en: url, 'x-default': url } },
    robots: seo.home.indexable
      ? {
          index: true,
          follow: true,
          googleBot: { index: true, follow: true, 'max-image-preview': 'large', 'max-snippet': -1, 'max-video-preview': -1 },
        }
      : { index: false, follow: false },
    openGraph: {
      type: 'website',
      url,
      siteName: 'SampCode by Sampledge',
      title: seo.home.title,
      description: seo.home.description,
      locale: 'en',
      images: [{ url: seo.ogImage, width: 1200, height: 630, alt: 'SampCode: survey software for market research teams' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: seo.home.title,
      description: seo.home.description,
      images: [seo.ogImage],
      ...(seo.twitterHandle ? { site: seo.twitterHandle, creator: seo.twitterHandle } : {}),
    },
    verification: {
      ...(seo.googleVerification ? { google: seo.googleVerification } : {}),
      ...(seo.bingVerification ? { other: { 'msvalidate.01': seo.bingVerification } } : {}),
    },
    formatDetection: { telephone: false },
  };
}

function structuredData(siteUrl: string, title: string, description: string, plans: PublicPlans | null) {
  const home = `${siteUrl}/`;
  // Only the prices on the page itself. None when the plans cannot be read.
  const offers = (plans?.plans ?? [])
    .filter((p) => !p.priceText)
    .flatMap((p) =>
      p.prices.map((x) => ({
        '@type': 'Offer',
        name: p.name,
        url: `${home}#pricing`,
        price: x.amount,
        priceCurrency: x.currency,
        ...(x.amount
          ? {
              priceSpecification: {
                '@type': 'UnitPriceSpecification',
                price: x.amount,
                priceCurrency: x.currency,
                valueAddedTaxIncluded: false,
                billingDuration: { month: 'P1M', quarter: 'P3M', year: 'P1Y' }[x.every],
              },
            }
          : {}),
      })),
    );
  const org = {
    '@type': 'Organization',
    '@id': `${home}#sampledge`,
    name: 'Sampledge',
    url: 'https://www.sampledge.com',
    logo: `${siteUrl}/showcase/sampcode-icon-512.png`,
    contactPoint: [
      { '@type': 'ContactPoint', contactType: 'customer support', email: 'support@sampledge.com', availableLanguage: ['English'] },
    ],
  };
  return {
    '@context': 'https://schema.org',
    '@graph': [
      org,
      {
        '@type': 'WebSite',
        '@id': `${home}#website`,
        url: home,
        name: 'SampCode',
        alternateName: 'SampCode by Sampledge',
        publisher: { '@id': `${home}#sampledge` },
        inLanguage: 'en',
      },
      {
        '@type': 'WebPage',
        '@id': `${home}#webpage`,
        url: home,
        name: title,
        description,
        isPartOf: { '@id': `${home}#website` },
        about: { '@id': `${home}#software` },
        primaryImageOfPage: { '@type': 'ImageObject', url: `${siteUrl}${SCREEN_SRC('dashboard')}` },
        breadcrumb: { '@id': `${home}#breadcrumb` },
        inLanguage: 'en',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${home}#software`,
        name: 'SampCode',
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Survey software',
        operatingSystem: 'Web browser, Android, iOS',
        description,
        url: home,
        image: SHOWCASE.tour.screens.map((s) => `${siteUrl}${SCREEN_SRC(s.id)}`),
        screenshot: SHOWCASE.tour.screens.map((s) => ({ '@type': 'ImageObject', url: `${siteUrl}${SCREEN_SRC(s.id)}`, caption: s.alt })),
        featureList: SHOWCASE.usps.items.map((u) => u.title),
        publisher: { '@id': `${home}#sampledge` },
        ...(offers.length ? { offers } : {}),
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${home}#breadcrumb`,
        itemListElement: [{ '@type': 'ListItem', position: 1, name: 'SampCode', item: home }],
      },
      {
        '@type': 'FAQPage',
        '@id': `${home}#faq`,
        mainEntity: SHOWCASE.faq.items.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
      },
    ],
  };
}

export default async function WhySampCodePage() {
  const [seo, plans, h] = await Promise.all([getWebsiteSeo(), getPublicPlans(), headers()]);
  const nonce = h.get('x-nonce') ?? undefined;
  const ld = JSON.stringify(structuredData(seo.siteUrl, seo.home.title, seo.home.description, plans)).replace(/</g, '\\u003c');
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: ld }} />
      <ShowcaseContent plans={plans} />
      <Analytics ga4Id={seo.ga4Id} gtmId={seo.gtmId} nonce={nonce} />
    </>
  );
}
