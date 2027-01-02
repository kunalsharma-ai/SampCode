# 0101. Public website at the studio root, cinematic film, SEO managed by the super admin

Date: 2027-01-02 · Status: Accepted

## Context

Kunal asked for one common address for visitors and members: a cinematic public website that explains what
SampCode is for, why it is different, its security and plans, with a short animated film that also greets people on
the sign-in page; the working application must stay clean and professional. He also asked for SEO to be part of
the build, with search details managed without code changes, and no invented claims, prices or reviews.

## Decision

- `middleware.ts` rewrites `/` to `/why-sampcode` when the request has no session cookie (`zapx_token`). The
  address stays `/`; members with a session get the dashboard as before. `/why-sampcode` also works for everyone;
  its canonical link is always the site root, so search engines see one page.
- The website is a server component (`components/showcase`) with small client islands; all copy lives in
  `lib/showcase/content.ts`. Screens are real: `pnpm --filter @zapx/e2e showcase:images` makes them from the running
  app with demo data. Nothing of it loads inside the application.
- Pricing reads `GET /api/public/plans` (active plans from the super admin's catalogue). A plan without a price says
  "Contact sales"; no plan or price is hardcoded.
- The film is HTML, SVG and CSS only (no video file), rendered in a portal, one scene in the page at a time. The
  5-second opening plays once per browser on the website or sign-in page (localStorage), never for reduced motion or
  automated browsers; the 30-second film opens on demand.
- Search details (titles, descriptions, keywords, site address, indexing, sharing picture, Search Console / Bing
  codes, GA4 / Tag Manager ids) are kept in the PlatformIntegration row `website_seo` and edited in Super admin >
  Website & SEO. `GET /api/public/website-seo` serves them without sign-in (they are public in the HTML anyway).
- Application pages say `noindex` by default (root layout); robots.txt disallows the app and the API.
- Analytics loads only when an id is set and the visitor agrees; only the website's pages allow Google's hosts in
  `connect-src`. `next.config.mjs` no longer sends its own CSP header for `/` and `/why-sampcode` (a second header
  would block those connections); middleware sends the full policy there.

## Consequences

- A stale session cookie at `/` shows the dashboard, which sends the browser to sign-in as before.
- New public pages must follow docs/seo/README.md and be added to `app/sitemap.ts`.
- Changing plans in the console changes the website within five minutes.
