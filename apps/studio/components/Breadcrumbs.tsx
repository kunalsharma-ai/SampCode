'use client';
/**
 * Small text path at the top left of every signed-in page (Kunal 2026-12-31: "after getting into the survey there
 * is no option to go back"). Dashboard / section / page, where each earlier part is a link. Pages with a name the
 * address does not carry (a survey title, its open tab) pass their own trail to `Shell crumbs`; every other page
 * gets one made from its address.
 */
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

export interface Crumb {
  label: ReactNode;
  /** A link to the page. Leave out (with `onClick`) for an in-page step, such as a survey's default tab. */
  href?: string;
  onClick?: () => void;
}

/** Names of address parts, the same words as the left menu, Settings tabs and super admin tabs. */
const NAMES: Record<string, string> = {
  surveys: 'All surveys',
  companies: 'Companies',
  library: 'Question bank',
  calls: 'Fieldwork calls',
  automation: 'Automation',
  reports: 'Reports',
  overall: 'Overall report',
  conversion: 'Conversion report',
  client: 'Client report',
  vendor: 'Vendor report',
  clicks: 'Clicks report',
  settings: 'Settings',
  users: 'Users & permissions',
  plan: 'Plan & billing',
  security: 'Security checks',
  email: 'Email (SMTP)',
  greetings: 'Greetings',
  appearance: 'Application view settings',
  integrations: 'Integrations',
  archived: 'Archived surveys',
  audit: 'Operation log',
  account: 'My account',
  support: 'Support Assistance',
  'super-admin': 'Super admin',
  organizations: 'Organizations',
  plans: 'Plans & features',
  members: 'Members',
  activity: 'Activity',
};

/**
 * The trail after Dashboard for an address. Unknown parts (ids) are left out: the page passes its own trail then.
 * `settingsHref`: where "Settings" leads (members who are not admins have only Application view settings).
 */
export function trailFor(path: string, settingsHref = '/settings'): Crumb[] {
  const parts = path.split('?')[0]!.split('/').filter(Boolean);
  const out: Crumb[] = [];
  let href = '';
  for (const part of parts) {
    href += `/${part}`;
    const label = NAMES[part];
    if (!label) continue;
    out.push({ label, href: part === 'settings' && href === '/settings' ? settingsHref : href });
  }
  return out;
}

/**
 * Renders Dashboard + `trail`. The last part is the current page (plain text); a middle part that points at the
 * current address is dropped. Nothing is shown on the dashboard itself.
 */
export function Breadcrumbs({ trail, path }: { trail: Crumb[]; path: string }) {
  const here = path.split('?')[0];
  const items: Crumb[] = [{ label: 'Dashboard', href: '/' }, ...trail.filter((c, i) => i === trail.length - 1 || c.href !== here)];
  if (items.length < 2) return null;
  return (
    <nav className="nx-breadcrumb" aria-label="Breadcrumb" data-testid="breadcrumb">
      <ol>
        {items.map((c, i) => {
          const last = i === items.length - 1;
          return (
            <li key={i}>
              {i > 0 ? <ChevronRight size={12} aria-hidden="true" className="nx-breadcrumb-sep" /> : null}
              {last ? (
                <span aria-current="page">{c.label}</span>
              ) : c.href ? (
                <Link href={c.href} onClick={c.onClick}>
                  {c.label}
                </Link>
              ) : (
                <button type="button" className="link" onClick={c.onClick}>
                  {c.label}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
