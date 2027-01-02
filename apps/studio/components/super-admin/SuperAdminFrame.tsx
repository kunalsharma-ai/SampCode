'use client';
/**
 * Super admin console: the frame every console page shares (sidebar shell, title, section tabs) and
 * the access check. The SampCode Console shows the same pages in its own shell (ConsoleShell, ADR 0106), so there this
 * adds the title only. The API refuses every console route to anyone but a signed-in super admin; this
 * only avoids showing an empty page.
 */
import type { HelpKey } from '@/lib/help';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Activity, Building2, CreditCard, Globe2, LayoutGrid, PlugZap, ShieldCheck, Users, Workflow } from 'lucide-react';
import { ConsoleNote } from '@/components/console/ConsoleNote';
import { consoleSection } from '@/components/console/sections';
import { PageHeader } from '@/components/neon/PageHeader';
import { Shell } from '@/components/Shell';
import type { Crumb } from '@/components/Breadcrumbs';
import { useInConsole } from '@/lib/console';
import { useMe } from '@/lib/useMe';

const SECTIONS = [
  { href: '/super-admin', label: 'Overview', icon: LayoutGrid },
  { href: '/super-admin/organizations', label: 'Organizations', icon: Building2 },
  { href: '/super-admin/plans', label: 'Plans & features', icon: CreditCard },
  { href: '/super-admin/members', label: 'Members', icon: Users },
  { href: '/super-admin/activity', label: 'Activity', icon: Activity },
  { href: '/super-admin/integrations', label: 'Integrations', icon: PlugZap },
  { href: '/super-admin/automation', label: 'Automation', icon: Workflow },
  { href: '/super-admin/website', label: 'Website & SEO', icon: Globe2 },
];

interface FrameProps {
  title: string;
  /** Key of the "i" help card next to the title. */
  help?: HelpKey;
  intro?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}

export function SuperAdminFrame(props: FrameProps) {
  return useInConsole() ? <ConsolePage {...props} /> : <StudioFrame {...props} />;
}

function ConsolePage({ title, help, intro, actions, children }: FrameProps) {
  const path = usePathname();
  const section = consoleSection(path);
  return (
    <>
      {/* The Console's first page has its own, larger heading. */}
      {path === '/console' ? null : (
        <PageHeader icon={section?.icon ?? ShieldCheck} tone={section?.tone} title={title} help={help} actions={actions}>
          {intro}
        </PageHeader>
      )}
      {children}
    </>
  );
}

function StudioFrame({ title, help, intro, actions, children }: FrameProps) {
  const me = useMe();
  const path = usePathname() ?? '';
  // Super admin / section / page (an organization's own page sits under Organizations).
  const section = SECTIONS.find((x) => x.href !== '/super-admin' && (path === x.href || path.startsWith(`${x.href}/`)));
  const crumbs: Crumb[] = [{ label: 'Super admin', href: '/super-admin' }];
  if (section) crumbs.push({ label: section.label, href: section.href });
  if (section && path !== section.href) crumbs.push({ label: title });
  if (me && !me.superAdmin)
    return (
      <Shell crumbs={crumbs}>
        <section className="panel" data-testid="super-admin-denied">
          <h1>Super admin only</h1>
          <p className="muted">This console is for the super admin of this SampCode installation.</p>
        </section>
      </Shell>
    );
  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={ShieldCheck} title={title} help={help} actions={actions}>
        {intro}
      </PageHeader>
      <ConsoleNote />
      <nav className="sa-tabs" aria-label="Super admin sections">
        {SECTIONS.map((s) => {
          const active = s.href === '/super-admin' ? path === s.href : path === s.href || path.startsWith(`${s.href}/`);
          const Icon = s.icon;
          return (
            <Link key={s.href} href={s.href} className={`sa-tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}>
              <Icon size={15} aria-hidden="true" /> {s.label}
            </Link>
          );
        })}
      </nav>
      {me ? children : <div className="nx-skeleton" style={{ height: 240 }} />}
    </Shell>
  );
}

/** A plan as GET /api/super/plans lists it (the fields most pages need). */
export interface PlanRow {
  code: string;
  name: string;
  active: boolean;
}

export const fmtDate = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');
export const fmtTime = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

/** "3 days ago" style time, for last-active columns. */
export function ago(v: string | null | undefined) {
  if (!v) return 'never';
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}

export function StatusBadge({ status, suspended }: { status: string; suspended?: boolean }) {
  if (suspended)
    return (
      <span className="badge bad" data-testid="org-status">
        Suspended
      </span>
    );
  const tone = status === 'active' ? 'good' : status === 'trialing' ? 'warn' : 'bad';
  return (
    <span className={`badge ${tone}`} data-testid="org-status">
      {status === 'trialing' ? 'Trial' : status[0]!.toUpperCase() + status.slice(1)}
    </span>
  );
}
