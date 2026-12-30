'use client';
/**
 * Users & permissions (administrators): list, add, and change a member's role, survey access, what they may do in
 * each option of SampCode (ADR 0072: Access, Edit and Delete per option, full access in one click), and for
 * viewers and interviewers an access period that ends on its own. Changes apply to the member's next request.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';
import { PasswordConfirmDialog } from '@/components/neon/PasswordConfirmDialog';
import {
  ACTIONS,
  ACTION_LABEL,
  OPTION_DEFS,
  emptyGrid,
  fullGrid,
  gridCount,
  gridFrom,
  toggleCell,
  type Grid,
  type OptionKey,
} from '@/lib/permissions';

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
  /** What a programmer or viewer may do per option; null = full access. */
  access?: Partial<Grid> | null;
  accessStartsAt?: string | null;
  accessExpiresAt?: string | null;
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
/** Roles with a permissions grid (ADR 0072). */
const gridRole = (role: Role) => role === 'PROGRAMMER' || role === 'VIEWER';
/** Roles with an access period (ADR 0072). */
const periodRole = (role: Role) => role === 'VIEWER' || role === 'INTERVIEWER';

/** The grid as a viewer can use it: Access only. */
const forRole = (g: Grid, role: Role): Grid =>
  role === 'VIEWER' ? (Object.fromEntries(OPTION_DEFS.map((o) => [o.key, g[o.key].filter((a) => a === 'view')])) as Grid) : g;
/** Full access for the role: everything for a programmer, Access to every option for a viewer. */
const fullFor = (role: Role) => forRole(fullGrid(), role);

/** The grid as the API stores it: null when it is the role's full access. */
const toBody = (g: Grid, role: Role): Grid | null => {
  const full = fullFor(role);
  const same = OPTION_DEFS.every((o) => o.actions.every((a) => g[o.key].includes(a) === full[o.key].includes(a)));
  return same ? null : g;
};

/**
 * The permissions grid of one member (or of the new member form): one row per option with Access, Edit and
 * Delete, "Full" per row, and full access or no access for everything in one click.
 */
export function PermissionGrid({ value, onChange, role, who }: { value: Grid; onChange: (next: Grid) => void; role: Role; who: string }) {
  const viewer = role === 'VIEWER';
  const usable = (key: OptionKey, a: (typeof ACTIONS)[number]) =>
    OPTION_DEFS.find((o) => o.key === key)!.actions.includes(a) && !(viewer && a !== 'view');
  const full = fullFor(role);
  const rowFull = (key: OptionKey) => full[key].length > 0 && full[key].every((a) => value[key].includes(a));
  const everything = OPTION_DEFS.every((o) => rowFull(o.key) || full[o.key].length === 0);
  return (
    <div className="sc-perm-grid stack" role="group" aria-label={`Permissions of ${who}`} data-testid="permission-grid">
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => onChange(fullFor(role))} aria-pressed={everything} data-testid="grid-full-access">
          Full access
        </button>
        <button type="button" onClick={() => onChange(emptyGrid())} data-testid="grid-no-access">
          No access
        </button>
        <span className="muted small">
          {viewer
            ? 'Viewers are read only: switch options on or off with Access.'
            : 'Access switches an option on or off; Edit and Delete need Access.'}
        </span>
      </div>
      <table className="data sc-perm-table">
        <thead>
          <tr>
            <th scope="col">Option</th>
            {ACTIONS.map((a) => (
              <th key={a} scope="col">
                {ACTION_LABEL[a]}
              </th>
            ))}
            <th scope="col">Full</th>
          </tr>
        </thead>
        <tbody>
          {OPTION_DEFS.map((o) => {
            const enabled = o.actions.includes('view') ? value[o.key].includes('view') : value[o.key].length > 0;
            return (
              <tr key={o.key} className={enabled ? undefined : 'muted'} data-testid={`grid-row-${o.key}`}>
                <th scope="row" title={o.description}>
                  {o.label}
                  <span className="muted small sc-perm-desc">{o.description}</span>
                </th>
                {ACTIONS.map((a) => (
                  <td key={a}>
                    {o.actions.includes(a) ? (
                      <input
                        type="checkbox"
                        role={a === 'view' ? 'switch' : undefined}
                        aria-label={`${ACTION_LABEL[a]} ${o.label}`}
                        checked={value[o.key].includes(a)}
                        disabled={!usable(o.key, a)}
                        title={usable(o.key, a) ? undefined : 'Viewers are read only. Make them a programmer to allow this.'}
                        onChange={(e) => onChange(toggleCell(value, o.key, a, e.target.checked))}
                      />
                    ) : (
                      <span className="muted" aria-hidden="true">
                        –
                      </span>
                    )}
                  </td>
                ))}
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Full access to ${o.label}`}
                    checked={rowFull(o.key)}
                    disabled={full[o.key].length === 0}
                    onChange={(e) => onChange({ ...value, [o.key]: e.target.checked ? [...full[o.key]] : [] })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** A date input's value (local day) for an ISO time. */
const inputDay = (iso: string | null | undefined) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Start of a local day, or the end of it (access lasts the whole "until" day). */
const fromDay = (v: string, end = false) => (v ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}`).toISOString() : null);
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return inputDay(d.toISOString());
};

type PeriodState = 'none' | 'active' | 'soon' | 'expired' | 'future';
function periodState(m: Pick<Member, 'accessStartsAt' | 'accessExpiresAt'>, now = Date.now()): PeriodState {
  if (m.accessStartsAt && new Date(m.accessStartsAt).getTime() > now) return 'future';
  if (m.accessExpiresAt) {
    const end = new Date(m.accessExpiresAt).getTime();
    if (end <= now) return 'expired';
    if (end - now < 3 * 86_400_000) return 'soon';
    return 'active';
  }
  return m.accessStartsAt ? 'active' : 'none';
}

function PeriodSummary({ m }: { m: Member }) {
  if (!periodRole(m.role)) return <span className="muted small">No limit</span>;
  const st = periodState(m);
  if (st === 'none') return <span className="muted small">No end date</span>;
  if (st === 'expired')
    return (
      <span className="badge bad" data-testid="access-expired">
        expired {day(m.accessExpiresAt!)}
      </span>
    );
  if (st === 'future') return <span className="badge warn">starts {day(m.accessStartsAt!)}</span>;
  return (
    <span className={st === 'soon' ? 'badge warn' : 'small'}>
      {m.accessExpiresAt ? `until ${day(m.accessExpiresAt)}` : `from ${day(m.accessStartsAt!)}`}
    </span>
  );
}

/** From and until dates of an access period, with 7 / 30 / 90 day shortcuts. */
function PeriodFields({
  from,
  until,
  onChange,
}: {
  from: string;
  until: string;
  onChange: (next: { from: string; until: string }) => void;
}) {
  return (
    <div className="row sc-period" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }} data-testid="access-period">
      <label className="field">
        Access from
        <input type="date" value={from} onChange={(e) => onChange({ from: e.target.value, until })} />
      </label>
      <label className="field">
        Access until
        <input type="date" value={until} min={from || undefined} onChange={(e) => onChange({ from, until: e.target.value })} />
      </label>
      {[7, 30, 90].map((n) => (
        <button key={n} type="button" onClick={() => onChange({ from: '', until: inDays(n) })}>
          {n} days
        </button>
      ))}
      <button type="button" className="link" onClick={() => onChange({ from: '', until: '' })}>
        No end date
      </button>
    </div>
  );
}

function permissionSummary(m: Member) {
  if (m.role === 'ADMIN') return 'Full access (administrator)';
  if (m.role === 'INTERVIEWER') return 'Interviews only';
  const full = m.role === 'VIEWER' ? 'View everything' : 'Full access';
  if (!m.access) return full;
  const on = gridCount(forRole(gridFrom(m.access), m.role)).on;
  const max = gridCount(fullFor(m.role)).on;
  return on === 0 ? 'No access' : on === max ? full : `${on} of ${max}`;
}

type Editing = { id: string; kind: 'grid'; grid: Grid } | { id: string; kind: 'period'; from: string; until: string };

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
    grid: fullGrid(),
    from: '',
    until: '',
  });
  // The member whose permissions grid or access period is open, with the changes so far.
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  // ADR 0076: the role change waiting for the admin's password confirmation.
  const [roleChange, setRoleChange] = useState<{ m: Member; role: Role } | null>(null);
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
    body: Partial<Pick<Member, 'role' | 'projectScope' | 'accessStartsAt' | 'accessExpiresAt'>> & {
      disabled?: boolean;
      access?: Grid | null;
    },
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
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  };

  /** ADR 0076: saves a role change with the admin's own password; throws so the dialog can show a wrong password. */
  const saveRole = async (m: Member, role: Role, currentPassword: string) => {
    await api(`/users/${m.id}`, { method: 'PATCH', body: { role, currentPassword } });
    setRoleChange(null);
    setNote(`Changed ${m.name}'s role from ${m.role.toLowerCase()} to ${role.toLowerCase()}. It applies to their next action.`);
    await load();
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
      <div className="sc-team-scroll">
        <table className="data">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Survey access</th>
              <th>Permissions</th>
              <th>Access period</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const self = m.id === me?.id;
              const open = editing?.id === m.id ? editing : null;
              return (
                <Fragment key={m.id}>
                  <tr className={m.disabledAt ? 'muted' : undefined} data-testid={`member-${m.email}`}>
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
                      {self ? (
                        <span className="badge">{m.role.toLowerCase()} (you)</span>
                      ) : (
                        <select
                          aria-label={`Role of ${m.name}`}
                          value={m.role}
                          onChange={(e) => {
                            setError(null);
                            setNote(null);
                            if (e.target.value !== m.role) setRoleChange({ m, role: e.target.value as Role });
                          }}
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
                      {gridRole(m.role) && !self ? (
                        <>
                          {' '}
                          <button
                            className="link"
                            aria-expanded={open?.kind === 'grid'}
                            aria-label={`Permissions of ${m.name}`}
                            onClick={() =>
                              setEditing(
                                open?.kind === 'grid' ? null : { id: m.id, kind: 'grid', grid: forRole(gridFrom(m.access), m.role) },
                              )
                            }
                          >
                            Permissions
                          </button>
                        </>
                      ) : null}
                    </td>
                    <td data-testid="member-period">
                      <PeriodSummary m={m} />
                      {periodRole(m.role) && !self ? (
                        <>
                          {' '}
                          <button
                            className="link"
                            aria-expanded={open?.kind === 'period'}
                            aria-label={`Access period of ${m.name}`}
                            onClick={() =>
                              setEditing(
                                open?.kind === 'period'
                                  ? null
                                  : { id: m.id, kind: 'period', from: inputDay(m.accessStartsAt), until: inputDay(m.accessExpiresAt) },
                              )
                            }
                          >
                            Change
                          </button>
                        </>
                      ) : null}
                    </td>
                    <td>
                      {m.disabledAt ? <span className="badge bad">disabled</span> : <span className="badge good">active</span>}{' '}
                      {self ? null : (
                        <button className="link" onClick={() => void change(m, { disabled: !m.disabledAt })}>
                          {m.disabledAt ? `Enable ${m.name}` : `Disable ${m.name}`}
                        </button>
                      )}
                      {self || m.disabledAt ? null : (
                        <>
                          {' '}
                          <button className="link" onClick={() => void reset(m)}>
                            Reset password
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                  {open ? (
                    <tr className="sc-team-editor">
                      <td colSpan={7}>
                        {open.kind === 'grid' ? (
                          <div className="stack" style={{ gap: 8 }}>
                            <PermissionGrid
                              who={m.name}
                              role={m.role}
                              value={open.grid}
                              onChange={(grid) => setEditing({ ...open, grid })}
                            />
                            <span className="row" style={{ gap: 6 }}>
                              <button
                                className="primary"
                                onClick={async () => {
                                  if (await change(m, { access: toBody(open.grid, m.role) })) setEditing(null);
                                }}
                              >
                                Save permissions
                              </button>
                              <button onClick={() => setEditing(null)}>Cancel</button>
                            </span>
                          </div>
                        ) : (
                          <div className="stack" style={{ gap: 8 }}>
                            <p className="muted small" style={{ margin: 0 }}>
                              {m.name} can sign in only during this period. When it ends they are signed out at once; extend it to let them
                              back in.
                            </p>
                            <PeriodFields
                              from={open.from}
                              until={open.until}
                              onChange={(p) => setEditing({ ...open, from: p.from, until: p.until })}
                            />
                            <span className="row" style={{ gap: 6 }}>
                              <button
                                className="primary"
                                onClick={async () => {
                                  const ok = await change(m, {
                                    accessStartsAt: fromDay(open.from),
                                    accessExpiresAt: fromDay(open.until, true),
                                  });
                                  if (ok) setEditing(null);
                                }}
                              >
                                Save access period
                              </button>
                              <button onClick={() => setEditing(null)}>Cancel</button>
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {roleChange ? (
        <PasswordConfirmDialog
          title={`Change ${roleChange.m.name}'s role?`}
          confirmLabel="Change role"
          message={
            <div className="stack" style={{ gap: 6 }} data-testid="role-change-summary">
              <span>
                {roleChange.m.name} ({roleChange.m.email}) goes from <strong>{roleChange.m.role.toLowerCase()}</strong> to{' '}
                <strong>{roleChange.role.toLowerCase()}</strong>: {ROLE_HELP[roleChange.role]}.
              </span>
              {gridRole(roleChange.m.role) && !gridRole(roleChange.role) && roleChange.m.access ? (
                <span>Their per-option permissions are removed.</span>
              ) : null}
              {periodRole(roleChange.m.role) &&
              !periodRole(roleChange.role) &&
              (roleChange.m.accessStartsAt || roleChange.m.accessExpiresAt) ? (
                <span>Their access period is removed.</span>
              ) : null}
              <span>Enter your own password to confirm.</span>
            </div>
          }
          onConfirm={(pw) => saveRole(roleChange.m, roleChange.role, pw)}
          onCancel={() => setRoleChange(null)}
          onError={(e) => {
            setRoleChange(null);
            setError(e);
          }}
        />
      ) : null}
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
        Members with assigned survey access only see the surveys an administrator adds them to, in the survey&apos;s Vendors &amp; redirects
        tab under Survey access. Administrators always have full access; to limit one, make them a programmer.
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
            const { grid, from, until, ...rest } = form;
            const m = await api<Member>('/users', {
              body: {
                ...rest,
                ...(gridRole(rest.role) ? { access: toBody(forRole(grid, rest.role), rest.role) } : {}),
                ...(periodRole(rest.role) ? { accessStartsAt: fromDay(from), accessExpiresAt: fromDay(until, true) } : {}),
              },
            });
            setNote(`Added ${m.email}`);
            setForm({ ...form, name: '', email: '', password: '', grid: fullGrid(), from: '', until: '' });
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
            <select
              aria-label="Role"
              value={form.role}
              onChange={(e) => {
                const role = e.target.value as Role;
                setForm({ ...form, role, grid: fullFor(role) });
              }}
            >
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
        {periodRole(form.role) ? (
          <PeriodFields from={form.from} until={form.until} onChange={(p) => setForm({ ...form, from: p.from, until: p.until })} />
        ) : null}
        {gridRole(form.role) ? (
          <PermissionGrid who="the new member" role={form.role} value={form.grid} onChange={(grid) => setForm({ ...form, grid })} />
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
