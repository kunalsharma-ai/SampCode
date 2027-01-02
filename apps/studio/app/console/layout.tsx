import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../super-admin/super-admin.css';
import './console.css';

export const metadata: Metadata = { title: 'SampCode Console', robots: { index: false, follow: false } };

/** The SampCode Console (ADR 0101). Shares the super admin pages' styles and adds its own. */
export default function ConsoleLayout({ children }: { children: ReactNode }) {
  return children;
}
