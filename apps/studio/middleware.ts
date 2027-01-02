import { NextResponse, type NextRequest } from 'next/server';

/**
 * Content security policy with a per-request nonce (security review S6). Only scripts that carry the
 * nonce run: Next.js adds it to its own scripts (it reads the policy from the request headers), and
 * app/layout.tsx adds it to the theme boot script. 'strict-dynamic' lets those scripts load the app's
 * chunks. An injected <script> or inline event handler has no nonce, so the browser refuses it.
 *
 * The rest of the policy (framing, plugins, <base>, connections, workers) is the one from
 * Milestone 20; next.config.mjs sends the same directives without script-src on other responses.
 */
const BASE_POLICY = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; connect-src 'self'; worker-src 'self' blob:";

/**
 * The public website may send page statistics to Google Analytics / Tag Manager once the visitor agrees
 * (components/showcase/Analytics.tsx, only when the super admin set an id). Only its pages allow those hosts.
 */
const ANALYTICS_CONNECT = 'https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com';
const BASE_POLICY_PUBLIC = BASE_POLICY.replace("connect-src 'self'", `connect-src 'self' ${ANALYTICS_CONNECT}`);

function policy(nonce: string, dev = process.env.NODE_ENV === 'development', site = false) {
  // The development server's fast refresh needs eval; production builds never do.
  return `${site ? BASE_POLICY_PUBLIC : BASE_POLICY}; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`;
}

/** The sign-in session cookie (apps/api auth.types AUTH_COOKIE). Its presence is all that is checked here. */
const SESSION_COOKIE = 'zapx_token';

export function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const path = request.nextUrl.pathname;
  // Kunal 2027-01-02: one common address. A visitor without a session at / sees the public website (same
  // address, no redirect); a member with a session gets the dashboard as before. A stale cookie still reaches
  // the dashboard, which sends the browser to sign-in as it always did.
  const website = path === '/' && !request.cookies.has(SESSION_COOKIE);
  const site = website || path === '/why-sampcode';
  const csp = policy(nonce, undefined, site);
  const headers = new Headers(request.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = website
    ? NextResponse.rewrite(new URL('/why-sampcode', request.url), { request: { headers } })
    : NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  if (website) res.headers.set('Vary', 'Cookie');
  return res;
}

export const config = {
  // Pages only: not the API proxy, built assets or prefetches (they carry no inline script).
  matcher: [
    {
      source: '/((?!api/|_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
