'use client';
/** Super admin: every member of every organization, with when and where (web or mobile) they were last active. */
import { useCallback, useEffect, useState } from 'react';
import { adminApi as api, AdminLink as Link, useCan } from '@/lib/console';
import { ErrorNote } from '@/components/Shell';
import { SuperAdminFrame, ago } from '@/components/super-admin/SuperAdminFrame';
import { useTable } from '@/lib/useTable';
import { NoMatchRow, SortTh, TableToolbar } from '@/components/table/TableTools';

interface Row {
  id: string;
  email: string;
  name: string;
  role: string;
  disabledAt: string | null;
  superAdmin: boolean;
  mobileAccess: boolean;
  lastSeenAt: string | null;
  lastClient: string | null;
  featureOverrides: Partial<Record<'web' | 'mobile', Record<string, boolean>>>;
  tenant: { id: string; name: string };
}

export default function MembersPage() {
  const mayChange = useCan()('users.manage');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => void api<Row[]>(`/super/users${q ? `?q=${encodeURIComponent(q)}` : ''}`).then(setRows, setError), [q]);
  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);
  const patch = (id: string, body: Record<string, unknown>) => api(`/super/users/${id}`, { method: 'PATCH', body }).then(load, setError);
  // Kunal 2027-01-01: sort by heading, organization/role/status filters and last-active dates (search stays on the server).
  const table = useTable(rows, {
    columns: [
      { key: 'name', sort: (u) => u.name },
      { key: 'org', sort: (u) => u.tenant.name },
      { key: 'role', sort: (u) => u.role },
      { key: 'active', sort: (u) => u.lastSeenAt },
      { key: 'status', sort: (u) => (u.disabledAt ? 'disabled' : 'active') },
    ],
    date: (u) => u.lastSeenAt,
    filters: [
      { key: 'org', label: 'Organizations', value: (u) => u.tenant.name },
      { key: 'role', label: 'Roles', value: (u) => u.role },
      {
        key: 'status',
        label: 'Statuses',
        value: (u) => (u.disabledAt ? 'disabled' : 'active'),
        options: [
          ['active', 'Active'],
          ['disabled', 'Disabled'],
        ],
      },
    ],
  });

  return (
    <SuperAdminFrame
      help="sa.members"
      title="Members"
      intro="Every account on this installation. Open a member's organization to change their own features."
    >
      <ErrorNote error={error} />
      <section className="panel nx-card">
        <input
          type="search"
          placeholder="Search by name or email"
          aria-label="Search members"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ width: '100%', maxWidth: 420 }}
        />
        <div className="scroll-x" style={{ marginTop: 12 }}>
          <TableToolbar t={table} label="members" dateLabel="Last active" />
          <table className="data small" data-testid="members-table">
            <thead>
              <tr>
                <SortTh t={table} k="name">
                  Member
                </SortTh>
                <SortTh t={table} k="org">
                  Organization
                </SortTh>
                <SortTh t={table} k="role">
                  Role
                </SortTh>
                <SortTh t={table} k="active">
                  Last active
                </SortTh>
                <th>Mobile app</th>
                <SortTh t={table} k="status">
                  Status
                </SortTh>
              </tr>
            </thead>
            <tbody>
              <NoMatchRow t={table} colSpan={6} />
              {table.shown.map((u) => {
                const off =
                  (u.featureOverrides.web ? Object.keys(u.featureOverrides.web).length : 0) +
                  (u.featureOverrides.mobile ? Object.keys(u.featureOverrides.mobile).length : 0);
                return (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name}</strong>
                      {u.superAdmin ? (
                        <span className="badge warn" style={{ marginLeft: 6 }}>
                          super admin
                        </span>
                      ) : null}
                      {off ? (
                        <span className="badge" style={{ marginLeft: 6 }}>
                          {off} features off
                        </span>
                      ) : null}
                      <div className="muted">{u.email}</div>
                    </td>
                    <td>
                      <Link href={`/super-admin/organizations/${u.tenant.id}`}>{u.tenant.name}</Link>
                    </td>
                    <td>{u.role.toLowerCase()}</td>
                    <td>
                      {ago(u.lastSeenAt)}
                      {u.lastClient ? <span className="muted"> · {u.lastClient}</span> : null}
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Mobile app for ${u.email}`}
                        checked={u.mobileAccess}
                        disabled={!mayChange}
                        onChange={(e) => void patch(u.id, { mobileAccess: e.target.checked })}
                      />
                    </td>
                    <td>
                      <button
                        className="small"
                        disabled={u.superAdmin || !mayChange}
                        onClick={() => void patch(u.id, { disabled: !u.disabledAt })}
                      >
                        {u.disabledAt ? 'Enable' : 'Disable'}
                      </button>{' '}
                      {u.disabledAt ? <span className="badge bad">Disabled</span> : <span className="badge good">Active</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </SuperAdminFrame>
  );
}
