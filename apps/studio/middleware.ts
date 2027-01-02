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

/** What the API says about the whole application (ADR 0109), asked at most every few seconds. Unknown counts as open. */
const API = process.env.ZAPX_API_URL ?? 'http://localhost:4000';
const STATE_MS = 3000;
let asked = { at: 0, state: Promise.resolve<Closed | null>(null) };
interface Closed {
  title: string;
  message: string;
  /** Maintenance leaves the public website open. */
  website: boolean;
}
async function readState(): Promise<Closed | null> {
  try {
    const res = await fetch(`${API}/api/public/service-state`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    const body = (await res.json()) as { code?: string; message?: string; maintenance?: string | null };
    if (res.status === 503 && body.code === 'APPLICATION_OFF')
      return { title: 'SampCode is closed', message: body.message ?? '', website: false };
    return body.maintenance ? { title: 'Maintenance', message: body.maintenance, website: true } : null;
  } catch {
    return null;
  }
}
function closedNow() {
  if (Date.now() - asked.at > STATE_MS) asked = { at: Date.now(), state: readState() };
  return asked.state;
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const closedPage = ({ title, message }: Closed) =>
  new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px/1.6 system-ui,sans-serif}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.6rem}p{white-space:pre-line;overflow-wrap:anywhere}</style></head><body><main data-testid="closed"><h1>${title}</h1><p>${escape(message)}</p></main></body></html>`,
    {
      status: 503,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Retry-After': '300',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );

/** Shared survey status links and what search engines read stay open during maintenance, like the website. */
const PUBLIC_PAGES = /^\/(why-sampcode|reportal|robots\.txt|sitemap\.xml)(\/|$)|\.(svg|png|ico|jpg|webp|woff2)$/;

export async function middleware(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const path = request.nextUrl.pathname;
  // Kunal 2027-01-02: one common address. A visitor without a session at / sees the public website (same
  // address, no redirect); a member with a session gets the dashboard as before. A stale cookie still reaches
  // the dashboard, which sends the browser to sign-in as it always did.
  const website = path === '/' && !request.cookies.has(SESSION_COOKIE);
  const site = website || path === '/why-sampcode';
  // SampCode's own Console stays open in every state.
  const closed = /^\/console(\/|$)/.test(path) ? null : await closedNow();
  if (closed && !(closed.website && (website || PUBLIC_PAGES.test(path)))) return closedPage(closed);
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
