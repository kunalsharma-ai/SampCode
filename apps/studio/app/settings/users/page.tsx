'use client';
/**
 * Issue #145: a page to create users with the permissions they need (checkboxes: add new surveys, edit,
 * publish, delete, download data, share reportal links), and to change a member's role and survey access.
 * Kunal 2026-12-30: opened from its own entry in the left menu (above Settings), not from the Settings tabs.
 */
import Link from 'next/link';
import { UserCog } from 'lucide-react';
import { useMe } from '@/lib/useMe';
import { Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { Team } from '@/components/Team';

export default function UsersPage() {
  const me = useMe();
  const crumbs = (
    <>
      <Link href="/">Dashboard</Link> / <span>Users &amp; permissions</span>
    </>
  );
  if (me && me.role !== 'ADMIN')
    return (
      <Shell crumbs={crumbs}>
        <p className="muted">Only administrators can manage users and permissions.</p>
      </Shell>
    );
  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={UserCog} tone={2} eyebrow="Administration" title="Users & permissions" help="page.users">
        Add users and tick what each programmer may do. Viewers only read; administrators can do everything.
      </PageHeader>
      <div className="stack" style={{ marginTop: 16 }}>
        {me ? <Team /> : <p className="muted">Loading…</p>}
      </div>
    </Shell>
  );
}
