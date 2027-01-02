# SEO standards for SampCode's public pages

Kunal's standing rule (2027-01-02): _"Treat SEO as a core part of website development, not a post-development
activity. Every new page, section, service, product, blog, landing page or content update must follow the
established SEO standards automatically."_ This page is that standard.

## Where things are

| What                        | Where                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| Website page                | `apps/studio/app/why-sampcode/page.tsx` (served at `/` for visitors by `middleware.ts`)         |
| Copy, keywords, counters    | `apps/studio/lib/showcase/content.ts`                                                           |
| Search settings (editable)  | Super admin > Website & SEO (`/super-admin/website`), API `apps/api/src/website/website-seo.ts` |
| robots.txt / sitemap.xml    | `apps/studio/app/robots.ts`, `apps/studio/app/sitemap.ts`                                       |
| Sign-in page details        | `apps/studio/app/login/layout.tsx`                                                              |
| 404 page                    | `apps/studio/app/not-found.tsx`                                                                 |
| Real screens + sharing card | `pnpm --filter @zapx/e2e showcase:images` → `apps/studio/public/showcase/`                      |
| Keyword clusters            | [keywords.md](keywords.md)                                                                      |
| Last audit                  | [report-2027-01.md](report-2027-01.md)                                                          |

## Checklist for every public page

1. Unique `title` (30 to 60 characters, main words first) and `description` (120 to 160), through `generateMetadata`,
   read from the Website & SEO settings with a default in `content.ts`.
2. Exactly one `<h1>`; sections use `<h2>`, cards `<h3>`. Clean, lowercase, hyphenated slug.
3. `alternates.canonical` with the absolute address; `robots` index/follow only if the page should be found.
4. Open Graph and X card with the 1200 × 630 sharing picture.
5. JSON-LD for what the page really shows: WebPage + BreadcrumbList always; FAQPage only for questions visible on
   the page; SoftwareApplication for product pages. Never Review or AggregateRating without real, published reviews.
6. Every `<img>` has width, height and descriptive `alt`; images are WebP and lazy below the fold.
7. Internal links to related sections and to `/login`; no broken links.
8. Added to `app/sitemap.ts` (with its images).
9. Works with no scripts (server-rendered text), respects reduced motion, no layout shift, no horizontal scroll, no
   overlapping at 1440, 820 and 390 px wide (`e2e/tests/public-website.spec.ts` checks this).
10. Claims are true today: no invented numbers, customers, reviews, certifications or prices; SampBidx (not built)
    and eye tracking (experimental) are not advertised.

## Never

Keyword stuffing, hidden text, doorway or near-duplicate pages, fake reviews or ratings, misleading metadata,
bought links, promises of rankings.

## After launch (needs the owner's accounts)

- Enter the Google Search Console and Bing Webmaster codes in Website & SEO, verify, submit `/sitemap.xml`.
- Optional: GA4 or Tag Manager id (loads only after a visitor agrees).
- Check the page in Google's Rich Results Test and PageSpeed Insights (mobile and desktop).
