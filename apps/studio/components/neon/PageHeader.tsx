'use client';
import { usePathname } from 'next/navigation';
import { SECTION_TAGLINE, sectionFor } from '@/lib/sections';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { HelpKey } from '@/lib/help';
import { InfoTip } from './InfoTip';

/**
 * The neon page header used on every signed-in page: a glowing icon tile, the page title (the page's
 * only h1), the "i" help card and actions on the right. Visual only.
 *
 * Kunal 2026-12-30: one slim row is the default on every page, to save height. The description
 * (`children`) is not shown under the title any more: it opens at the top of the "i" help card, above
 * the lib/help.ts text. `compact={false}` keeps the older tall card (eyebrow + description under the
 * title); only the survey workspace uses it, with its own slim styling.
 */
export function PageHeader({
  icon: Icon,
  tone = 0,
  eyebrow,
  title,
  children,
  actions,
  help,
  compact = true,
}: {
  icon: LucideIcon;
  /** Colour of the icon tile, the same six tones as the dashboard KPI cards. */
  tone?: 0 | 1 | 2 | 3 | 4 | 5;
  eyebrow?: ReactNode;
  title: ReactNode;
  /** Description: opens at the top of the help card (compact) or shows under the title (`compact={false}`). */
  children?: ReactNode;
  actions?: ReactNode;
  /** Key of the "i" help card shown next to the title (text in lib/help.ts). */
  help?: HelpKey;
  /** One slim row (default): smaller icon and title, no eyebrow; the description moves into the help card. */
  compact?: boolean;
}) {
  // Round 2: the section's own plain line under the title (only on a section's top-level pages).
  const path = usePathname() ?? '';
  const section = sectionFor(path);
  const tagline = path.split('/').filter(Boolean).length <= (section === 'users' ? 2 : 1) ? SECTION_TAGLINE[section] : undefined;
  if (compact) {
    return (
      <header className={`nx-head nx-head-compact pm-section-head${tagline ? ' has-tagline' : ''}`}>
        <span className={`nx-head-icon tone-${tone}`} aria-hidden="true">
          <Icon size={18} />
        </span>
        <div className="pm-head-text">
          <h1>
            {title}
            {help ? <InfoTip k={help} size={15} intro={children} /> : null}
          </h1>
          {tagline ? <p className="pm-tagline">{tagline}</p> : null}
        </div>
        {actions ? <div className="nx-head-actions">{actions}</div> : null}
        <Icon className="pm-head-mark" size={132} strokeWidth={1.1} aria-hidden="true" />
      </header>
    );
  }
  return (
    <header className="nx-head">
      <span className={`nx-head-icon tone-${tone}`} aria-hidden="true">
        <Icon size={22} />
      </span>
      <div className="nx-head-text">
        {eyebrow ? <div className="nx-head-eyebrow">{eyebrow}</div> : null}
        <h1>
          {title}
          {help ? <InfoTip k={help} size={16} /> : null}
        </h1>
        {children ? <div className="nx-head-desc">{children}</div> : null}
      </div>
      {actions ? <div className="nx-head-actions">{actions}</div> : null}
    </header>
  );
}
