'use client';
/**
 * Users & permissions (administrators): list, add, and change a member's role, survey access and, for
 * programmers, the permissions they have as checkboxes (issue #145). Changes apply to the member's next request.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';
import { ALL_PERMISSIONS, PERMISSIONS, type Permission } from '@/lib/permissions';

type Role = 'ADMIN' | 'PROGRAMMER' | 'VIEWER' | 'INTERVIEWER';
type Scope = 'ALL' | 'ASSIGNED';

interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  projectScope: Scope;
  disabledAt: string | null;
  ssoSubject: string | null;
  scimExternalId: string | null;
  /** Ticked permissions of a programmer; null = all of them. */
  permissions?: Permission[] | null;
  createdAt: string;
  _count?: { projects: number };
}

const ROLE_HELP: Record<Role, string> = {
  ADMIN: 'everything, including settings and team',
  PROGRAMMER: 'builds, publishes and reviews surveys',
  VIEWER: 'read only',
  INTERVIEWER: 'only the offline CAPI app, for surveys assigned to them',
};

const scoped = (role: Role) => role === 'PROGRAMMER' || role === 'VIEWER';

/** The permission checkboxes of one programmer (or of the new member form). */
function PermissionBoxes({ value, onChange, who }: { value: Permission[]; onChange: (next: Permission[]) => void; who: string }) {
  return (
    <fieldset className="sc-permissions" aria-label={`Permissions of ${who}`} data-testid="permission-boxes">
      <legend className="muted small">Permissions</legend>
      {PERMISSIONS.map(([k, label]) => (
        <label key={k} className="check small">
          <input
            type="checkbox"
            checked={value.includes(k)}
            onChange={(e) => onChange(ALL_PERMISSIONS.filter((p) => (p === k ? e.target.checked : value.includes(p))))}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

const permissionSummary = (m: Member) =>
  m.role === 'ADMIN'
    ? 'Everything'
    : m.role !== 'PROGRAMMER'
      ? m.role === 'VIEWER'
        ? 'View only'
        : 'Interviews only'
      : !m.permissions
        ? 'All permissions'
        : m.permissions.length
          ? `${m.permissions.length} of ${ALL_PERMISSIONS.length}`
          : 'None (view only)';

export function Team() {
  const confirm = useConfirm();
  const me = useMe();
  const [members, setMembers] = useState<Member[]>([]);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'PROGRAMMER' as Role,
    projectScope: 'ALL' as Scope,
    permissions: ALL_PERMISSIONS,
  });
  // The member whose permission checkboxes are open, and the boxes ticked so far.
  const [editing, setEditing] = useState<{ id: string; permissions: Permission[] } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<{ name: string; url: string; expiresAt: string; emailed: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      setMembers(await api<Member[]>('/users'));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const change = async (
    m: Member,
    body: Partial<Pick<Member, 'role' | 'projectScope'>> & { disabled?: boolean; permissions?: Permission[] | null },
  ) => {
    setError(null);
    setNote(null);
    try {
      await api(`/users/${m.id}`, { method: 'PATCH', body });
      setNote(
        body.disabled === true
          ? `Disabled ${m.name}. They are signed out and their API keys stop working.`
          : body.disabled === false
            ? `Enabled ${m.name}.`
            : `Updated ${m.name}. It applies to their next action.`,
      );
      await load();
    } catch (e) {
      setError(e);
    }
  };

  const reset = async (m: Member) => {
    if (
      !(await confirm({
        title: `Create a password reset link for ${m.name}?`,
        message: 'Older reset links for them stop working.',
        confirmLabel: 'Create link',
      }))
    )
      return;
    setError(null);
    setNote(null);
    try {
      const r = await api<{ url: string; expiresAt: string; emailed: boolean }>(`/users/${m.id}/password-reset`, { method: 'POST' });
      setResetLink({ name: m.name, ...r });
    } catch (e) {
      setError(e);
    }
  };

  return (
    <section className="panel stack wide" data-testid="team">
      <h2>
        Users and permissions
        <InfoTip k="section.team" />
      </h2>
      <table className="data">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Survey access</th>
            <th>Permissions</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.id} className={m.disabledAt ? 'muted' : undefined}>
              <td>
                {m.name}
                {m.ssoSubject ? (
                  <span className="badge" title="Has signed in with single sign-on">
                    SSO
                  </span>
                ) : null}
                {m.scimExternalId ? (
                  <span className="badge" title="Managed by your identity provider (SCIM)">
                    SCIM
                  </span>
                ) : null}
              </td>
              <td className="mono small">{m.email}</td>
              <td>
                {m.id === me?.id ? (
                  <span className="badge">{m.role.toLowerCase()} (you)</span>
                ) : (
                  <select
                    aria-label={`Role of ${m.name}`}
                    value={m.role}
                    onChange={(e) => void change(m, { role: e.target.value as Role })}
                  >
                    {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                      <option key={r} value={r}>
                        {r.toLowerCase()}
                      </option>
                    ))}
                  </select>
                )}
              </td>
              <td>
                {scoped(m.role) ? (
                  <select
                    aria-label={`Survey access of ${m.name}`}
                    value={m.projectScope}
                    onChange={(e) => void change(m, { projectScope: e.target.value as Scope })}
                  >
                    <option value="ALL">All surveys</option>
                    <option value="ASSIGNED">Assigned surveys ({m._count?.projects ?? 0})</option>
                  </select>
                ) : (
                  <span className="muted small">{m.role === 'INTERVIEWER' ? 'Assigned surveys only' : 'All surveys'}</span>
                )}
              </td>
              <td data-testid="member-permissions">
                <span className="small">{permissionSummary(m)}</span>
                {m.role === 'PROGRAMMER' && m.id !== me?.id ? (
                  editing?.id === m.id ? (
                    <div className="stack" style={{ gap: 4 }}>
                      <PermissionBoxes
                        who={m.name}
                        value={editing.permissions}
                        onChange={(p) => setEditing({ id: m.id, permissions: p })}
                      />
                      <span className="row" style={{ gap: 6 }}>
                        <button
                          className="primary"
                          onClick={async () => {
                            await change(m, { permissions: editing.permissions });
                            setEditing(null);
                          }}
                        >
                          Save permissions
                        </button>
                        <button onClick={() => setEditing(null)}>Cancel</button>
                      </span>
                    </div>
                  ) : (
                    <>
                      {' '}
                      <button className="link" onClick={() => setEditing({ id: m.id, permissions: m.permissions ?? ALL_PERMISSIONS })}>
                        Change permissions of {m.name}
                      </button>
                    </>
                  )
                ) : null}
              </td>
              <td>
                {m.disabledAt ? <span className="badge bad">disabled</span> : <span className="badge good">active</span>}{' '}
                {m.id === me?.id ? null : (
                  <button className="link" onClick={() => void change(m, { disabled: !m.disabledAt })}>
                    {m.disabledAt ? `Enable ${m.name}` : `Disable ${m.name}`}
                  </button>
                )}
                {m.id === me?.id || m.disabledAt ? null : (
                  <>
                    {' '}
                    <button className="link" onClick={() => void reset(m)}>
                      Reset password
                    </button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {resetLink ? (
        <div className="stack" role="status" data-testid="reset-link">
          <p className="small" style={{ margin: 0 }}>
            Password reset link for {resetLink.name}
            {resetLink.emailed ? ' (also emailed to them)' : ''}. It works once, until {new Date(resetLink.expiresAt).toLocaleString()}.
            Send it to them privately; it is shown only now.
          </p>
          <input readOnly className="mono small" value={resetLink.url} onFocus={(e) => e.currentTarget.select()} aria-label="Reset link" />
        </div>
      ) : null}
      <p className="muted small" style={{ margin: 0 }}>
        Members with assigned survey access only see the surveys an administrator adds them to, in the survey's Vendors &amp; redirects tab
        under Survey access.
      </p>
      {note ? (
        <p className="ok-text small" role="status" style={{ margin: 0 }}>
          {note}
        </p>
      ) : null}
      <form
        className="stack"
        style={{ gap: 6 }}
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          setNote(null);
          try {
            const { permissions, ...rest } = form;
            const m = await api<Member>('/users', { body: { ...rest, ...(rest.role === 'PROGRAMMER' ? { permissions } : {}) } });
            setNote(`Added ${m.email}`);
            setForm({ ...form, name: '', email: '', password: '', permissions: ALL_PERMISSIONS });
            await load();
          } catch (err) {
            setError(err);
          }
        }}
      >
        <strong className="small">Add a team member</strong>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field">
            Member name
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label className="field">
            Member email
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label className="field">
            Initial password
            <input
              required
              type="password"
              minLength={10}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          <label className="field">
            Role
            <select aria-label="Role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {r.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          {scoped(form.role) ? (
            <label className="field">
              Survey access
              <select
                aria-label="Survey access"
                value={form.projectScope}
                onChange={(e) => setForm({ ...form, projectScope: e.target.value as Scope })}
              >
                <option value="ALL">All surveys</option>
                <option value="ASSIGNED">Assigned surveys only</option>
              </select>
            </label>
          ) : null}
        </div>
        {form.role === 'PROGRAMMER' ? (
          <PermissionBoxes who="the new member" value={form.permissions} onChange={(p) => setForm({ ...form, permissions: p })} />
        ) : null}
        <p className="muted small" style={{ margin: 0 }}>
          {form.role.toLowerCase()}: {ROLE_HELP[form.role]}. Passwords need at least 10 characters; share them privately.
        </p>
        <div className="row">
          <button className="primary">Add member</button>
        </div>
        <ErrorNote error={error} />
      </form>
    </section>
  );
}
