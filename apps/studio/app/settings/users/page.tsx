'use client';
/**
 * Issue #145 / ADR 0072: a page to create users with the permissions they need (Access, Edit and Delete per
 * option, full access in one click), and to change a member's role, survey access and access period.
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
      <PageHeader icon={UserCog} tone={2} title="Users & permissions" help="page.users">
        Add users and set, option by option, what each one can access, edit or delete. Viewers only read; administrators can do everything.
      </PageHeader>
      <div className="stack" style={{ marginTop: 16 }}>
        {me ? <Team /> : <p className="muted">Loading…</p>}
      </div>
    </Shell>
  );
}
