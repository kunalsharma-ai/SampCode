/**
 * Page not found (HTTP 404, never indexed). Offers the way back: the website or sign-in, and the dashboard for
 * members. Plain and light, no scripts needed.
 */
import Link from 'next/link';
import type { Metadata } from 'next';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';

export const metadata: Metadata = { title: 'Page not found | SampCode', robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <main className="sx-404">
      <AnimatedMark size={64} mode="reveal" />
      <p className="sx-404-code">404</p>
      <h1>This page does not exist.</h1>
      <p>The address may be mistyped, or the page has moved.</p>
      <nav aria-label="Ways back">
        <Link href="/">Go to SampCode</Link>
        <Link href="/login">Sign in</Link>
      </nav>
    </main>
  );
}
