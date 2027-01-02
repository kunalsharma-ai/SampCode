'use client';
/**
 * Users & permissions (administrators): list, add, and change a member's role, survey access, what they may do in
 * each option of SampCode (ADR 0072: Access, Edit and Delete per option, full access in one click), and for
 * viewers and interviewers an access period that ends on its own. Changes apply to the member's next request.
 * ADR 0084: team members (administrators and programmers, with the grid) and viewers or interviewers (surveys and an
 * access period, no grid) are added in two separate forms.
 * ADR 0091: "sales person" is a choice in the role lists. It is stored as a programmer marked as sales person
 * (User.salesPerson, ADR 0089), and a new sales person starts with the sales person pages in the grid.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { useTable } from '@/lib/useTable';
import { NoMatchRow, SortTh, TableToolbar } from '@/components/table/TableTools';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';
import { surveyStatusClass, surveyStatusLabel } from '@/lib/surveyStatus';
import { PasswordConfirmDialog } from '@/components/neon/PasswordConfirmDialog';
import {
  ACTIONS,
  ACTION_LABEL,
  OPTION_DEFS,
  emptyGrid,
  fullGrid,
  gridCount,
  gridFrom,
  salesGrid,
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
  /** ADR 0089: marked as a sales person (admins and programmers only). */
  salesPerson?: boolean;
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
  /** Viewers (ADR 0080): the surveys shared with them. */
  surveyIds?: string[];
}

/** A survey that can be shared with a viewer (GET /api/users/survey-options). */
interface SurveyOption {
  id: string;
  name: string;
  status: string;
}

/**
 * ADR 0091: the role as picked on this page. "Sales person" (SALES) is a programmer marked as sales person; an
 * administrator marked as sales person before ADR 0091 shows as ADMIN_SALES ("admin (sales person)").
 */
type RolePick = Role | 'SALES' | 'ADMIN_SALES';

const ROLE_HELP: Record<RolePick, string> = {
  ADMIN: 'everything, including settings and team',
  ADMIN_SALES: 'everything, and can be picked as the sales person of client companies and in the Reports filters',
  PROGRAMMER: 'builds, publishes and reviews surveys',
  SALES:
    'picked as the sales person of client companies and in the Reports filters; starts with the sales person pages (dashboard, surveys and analysis to look at, clients, invoices and Reports), which you can change',
  VIEWER: 'an outside person who only sees the live status of the surveys you tick',
  INTERVIEWER: 'the SampCode mobile app (My surveys, with voice recording) and the offline CAPI app, for surveys assigned to them',
};

const PICK_LABEL: Record<RolePick, string> = {
  ADMIN: 'admin',
  ADMIN_SALES: 'admin (sales person)',
  PROGRAMMER: 'programmer',
  SALES: 'sales person',
  VIEWER: 'viewer',
  INTERVIEWER: 'interviewer',
};
/** ADR 0091: the choices of a member's role list; "admin (sales person)" only for a member who already is one. */
const MEMBER_PICKS = ['ADMIN', 'PROGRAMMER', 'SALES', 'VIEWER', 'INTERVIEWER'] as const satisfies readonly RolePick[];
/** A member's role as this page shows it. */
const pickOf = (m: { role: Role; salesPerson?: boolean }): RolePick =>
  m.salesPerson && m.role === 'PROGRAMMER' ? 'SALES' : m.salesPerson && m.role === 'ADMIN' ? 'ADMIN_SALES' : m.role;
/** The stored role of a pick. */
const roleOf = (p: RolePick): Role => (p === 'SALES' ? 'PROGRAMMER' : p === 'ADMIN_SALES' ? 'ADMIN' : p);
const salesPick = (p: RolePick) => p === 'SALES' || p === 'ADMIN_SALES';

/** ADR 0084: roles added with "Add a team member" (permission grid) and with "Add a viewer or interviewer" (no grid). */
const TEAM_ROLES = ['ADMIN', 'PROGRAMMER', 'SALES'] as const;
const GUEST_ROLES = ['VIEWER', 'INTERVIEWER'] as const;
type TeamRole = (typeof TEAM_ROLES)[number];
type GuestRole = (typeof GUEST_ROLES)[number];

/** Roles given a list of surveys: what a viewer watches (ADR 0080), what an interviewer works on (ADR 0082). */
const listRole = (role: Role) => role === 'VIEWER' || role === 'INTERVIEWER';

/** Programmers choose all or assigned surveys; viewers (ADR 0080) get a list of surveys instead. */
const scoped = (role: Role) => role === 'PROGRAMMER';
/** Roles with a permissions grid (ADR 0072). Viewers have none (ADR 0080): they only see survey status. */
const gridRole = (role: Role) => role === 'PROGRAMMER';
/** Roles with an access period (ADR 0072). */
const periodRole = (role: Role) => role === 'VIEWER' || role === 'INTERVIEWER';

/** The grid as a viewer can use it: Access only. */
const forRole = (g: Grid, role: Role): Grid =>
  role === 'VIEWER' ? (Object.fromEntries(OPTION_DEFS.map((o) => [o.key, g[o.key].filter((a) => a === 'view')])) as Grid) : g;
/** Full access for the role: everything for a programmer, Access to every option for a viewer. */
const fullFor = (role: Role) => forRole(fullGrid(), role);
/** ADR 0091: where the grid of a new team member starts: the sales person pages for a sales person, else full access. */
const startGrid = (pick: RolePick) => (pick === 'SALES' ? salesGrid() : fullFor(roleOf(pick)));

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
export function PermissionGrid({
  value,
  onChange,
  role,
  who,
  sales = false,
}: {
  value: Grid;
  onChange: (next: Grid) => void;
  role: Role;
  who: string;
  /** ADR 0091: a sales person's grid offers "Sales person pages" to go back to where a new sales person starts. */
  sales?: boolean;
}) {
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
        {viewer || !sales ? null : (
          <button
            type="button"
            onClick={() => onChange(salesGrid())}
            data-testid="grid-sales-pages"
            title="Dashboard, surveys and analysis to look at, clients on Companies, invoices and Reports"
          >
            Sales person pages
          </button>
        )}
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

/** From and until dates of an access period, plus "No end date" to clear them. */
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
      <button type="button" className="link" onClick={() => onChange({ from: '', until: '' })}>
        No end date
      </button>
    </div>
  );
}

function permissionSummary(m: Member) {
  if (m.role === 'ADMIN') return 'Full access (administrator)';
  if (m.role === 'INTERVIEWER') return 'Interviews only';
  if (m.role === 'VIEWER') return 'Survey status only';
  const full = 'Full access';
  if (!m.access) return full;
  const on = gridCount(forRole(gridFrom(m.access), m.role)).on;
  const max = gridCount(fullFor(m.role)).on;
  return on === 0 ? 'No access' : on === max ? full : `${on} of ${max}`;
}

/** Survey statuses a viewer may see (ADR 0085; the API enforces the same list). */
const VIEWER_STATUSES: readonly string[] = ['LIVE', 'PAUSED', 'CLOSED'];

/**
 * ADR 0080: tick the surveys a viewer may watch on their status dashboard. Every survey is listed with its status (ADR 0085: the
 * viewer sees it only while Live, On hold or Closed);
 * search narrows the list, and "Tick all shown" / "Clear" work on what is shown.
 */
export function SurveyPicker({
  surveys,
  value,
  onChange,
  who,
  interviewer = false,
}: {
  surveys: SurveyOption[] | null;
  value: string[];
  onChange: (next: string[]) => void;
  who: string;
  /** ADR 0082: interviewers get these surveys in their mobile app (interviewer assignments). */
  interviewer?: boolean;
}) {
  const [q, setQ] = useState('');
  if (!surveys) return <p className="muted small">Loading surveys…</p>;
  const picked = new Set(value);
  const term = q.trim().toLowerCase();
  const shown = term ? surveys.filter((s) => s.name.toLowerCase().includes(term)) : surveys;
  const title = interviewer ? `Surveys assigned to ${who}` : `Surveys ${who} can see`;
  return (
    <fieldset className="sc-survey-picker stack" data-testid={interviewer ? 'interviewer-surveys' : 'viewer-surveys'} aria-label={title}>
      <legend className="small">
        <strong>{title}</strong>{' '}
        <span className="muted">
          ({value.length} of {surveys.length} ticked)
        </span>
      </legend>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <input type="search" placeholder="Find a survey" aria-label="Find a survey" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" onClick={() => onChange([...new Set([...value, ...shown.map((s) => s.id)])])}>
          Tick all shown
        </button>
        <button type="button" className="link" onClick={() => onChange(value.filter((id) => !shown.some((s) => s.id === id)))}>
          Clear
        </button>
      </div>
      {surveys.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          There are no surveys yet.
        </p>
      ) : (
        <ul className="sc-survey-picker-list">
          {shown.map((s) => (
            <li key={s.id}>
              <label>
                <input
                  type="checkbox"
                  checked={picked.has(s.id)}
                  onChange={(e) => onChange(e.target.checked ? [...value, s.id] : value.filter((id) => id !== s.id))}
                />
                <span className="sc-survey-picker-name">{s.name}</span>
                <span className={`badge ${surveyStatusClass(s.status)}`}>{surveyStatusLabel(s.status)}</span>
                {!interviewer && !VIEWER_STATUSES.includes(s.status) ? (
                  <span className="muted small" data-testid="viewer-survey-hidden">
                    {s.status === 'DRAFT' ? 'shown once live' : `hidden while ${surveyStatusLabel(s.status).toLowerCase()}`}
                  </span>
                ) : null}
              </label>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small" style={{ margin: 0 }}>
        {interviewer
          ? "These surveys are listed in their SampCode mobile app (and the CAPI app) when they sign in. Only live surveys can be started. Programmers can also assign interviewers in each survey's Interviewers tab."
          : 'They see a ticked survey only while it is Live, On hold or Closed: never as a draft or while it is being invoiced, and never other surveys of the same project. They see only status and totals (clicks, completes, terminates, over quota, drop-outs) of these surveys: no vendor or client names, links, respondents, reports or money.'}
      </p>
    </fieldset>
  );
}

type Editing =
  | { id: string; kind: 'grid'; grid: Grid }
  | { id: string; kind: 'period'; from: string; until: string }
  | { id: string; kind: 'surveys'; surveyIds: string[] };

export function Team() {
  const confirm = useConfirm();
  const me = useMe();
  const [members, setMembers] = useState<Member[]>([]);
  // ADR 0084: "Add a team member" is for administrators and programmers only, with the permissions grid.
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'PROGRAMMER' as TeamRole,
    projectScope: 'ALL' as Scope,
    grid: fullGrid(),
  });
  // ADR 0084: viewers and interviewers are added in their own form: surveys and an access period, no grid.
  const [guest, setGuest] = useState({
    name: '',
    email: '',
    password: '',
    role: 'VIEWER' as GuestRole,
    from: '',
    until: '',
    surveyIds: [] as string[],
  });
  const [teamError, setTeamError] = useState<unknown>(null);
  const [guestError, setGuestError] = useState<unknown>(null);
  // ADR 0080: every survey with its status, to tick the ones a viewer may see (or, ADR 0082, an interviewer works on).
  const [surveyOptions, setSurveyOptions] = useState<SurveyOption[] | null>(null);
  const loadSurveys = useCallback(() => {
    void api<SurveyOption[]>('/users/survey-options').then(setSurveyOptions, setError);
  }, []);
  useEffect(() => loadSurveys(), [loadSurveys]);
  // The member whose permissions grid or access period is open, with the changes so far.
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);
  // ADR 0076: the role change waiting for the admin's password confirmation.
  const [roleChange, setRoleChange] = useState<{ m: Member; pick: RolePick } | null>(null);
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
      salesPerson?: boolean;
      access?: Grid | null;
      surveyIds?: string[];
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

  /**
   * ADR 0076: saves a role change with the admin's own password; throws so the dialog can show a wrong password.
   * ADR 0091: "sales person" is a programmer marked as sales person; becoming one starts the grid at the sales person pages.
   */
  const saveRole = async (m: Member, pick: RolePick, currentPassword: string) => {
    const role = roleOf(pick);
    const becomesSales = pick === 'SALES' && pickOf(m) !== 'SALES';
    await api(`/users/${m.id}`, {
      method: 'PATCH',
      body: {
        role,
        salesPerson: salesPick(pick),
        currentPassword,
        ...(becomesSales ? { access: toBody(salesGrid(), 'PROGRAMMER') } : {}),
      },
    });
    setRoleChange(null);
    setNote(`Changed ${m.name}'s role from ${PICK_LABEL[pickOf(m)]} to ${PICK_LABEL[pick]}. It applies to their next action.`);
    await load();
    // ADR 0080: a new viewer needs the surveys they may see, so their list opens at once (ADR 0082: interviewers too).
    if (listRole(role)) setEditing({ id: m.id, kind: 'surveys', surveyIds: m.surveyIds ?? [] });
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

  // Kunal 2027-01-01: sort, search and filter the members list (on the page; no server work).
  const table = useTable(members, {
    columns: [
      { key: 'name', sort: (m) => m.name },
      { key: 'email', sort: (m) => m.email },
      { key: 'role', sort: (m) => PICK_LABEL[pickOf(m)] },
      { key: 'period', sort: (m) => m.accessExpiresAt ?? null },
      { key: 'status', sort: (m) => (m.disabledAt ? 'Disabled' : 'Active') },
    ],
    search: (m) => [m.name, m.email],
    date: (m) => m.createdAt,
    filters: [
      { key: 'role', label: 'Roles', value: (m) => PICK_LABEL[pickOf(m)] },
      {
        key: 'status',
        label: 'Statuses',
        value: (m) => (m.disabledAt ? 'disabled' : 'active'),
        options: [
          ['active', 'Active'],
          ['disabled', 'Disabled'],
        ],
      },
    ],
  });

  return (
    <section className="panel stack wide" data-testid="team">
      <h2>
        Users and permissions
        <InfoTip k="section.team" />
      </h2>
      <TableToolbar t={table} label="members" placeholder="Search name or email" dateLabel="Added" />
      <div className="sc-team-scroll">
        <table className="data">
          <thead>
            <tr>
              <SortTh t={table} k="name">
                Name
              </SortTh>
              <SortTh t={table} k="email">
                Email
              </SortTh>
              <SortTh t={table} k="role">
                Role
              </SortTh>
              <th>Survey access</th>
              <th>Permissions</th>
              <SortTh t={table} k="period">
                Access period
              </SortTh>
              <SortTh t={table} k="status">
                Status
              </SortTh>
            </tr>
          </thead>
          <tbody>
            <NoMatchRow t={table} colSpan={7} />
            {table.shown.map((m) => {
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
                        <span className="badge">{PICK_LABEL[pickOf(m)]} (you)</span>
                      ) : (
                        <select
                          aria-label={`Role of ${m.name}`}
                          value={pickOf(m)}
                          onChange={(e) => {
                            setError(null);
                            setNote(null);
                            if (e.target.value !== pickOf(m)) setRoleChange({ m, pick: e.target.value as RolePick });
                          }}
                        >
                          {(pickOf(m) === 'ADMIN_SALES' ? (['ADMIN_SALES', ...MEMBER_PICKS] as RolePick[]) : MEMBER_PICKS).map((r) => (
                            <option key={r} value={r}>
                              {PICK_LABEL[r]}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      {listRole(m.role) ? (
                        <span data-testid="member-surveys">
                          <span className="small">
                            {m.surveyIds?.length ?? 0} {m.surveyIds?.length === 1 ? 'survey' : 'surveys'}
                          </span>
                          {self ? null : (
                            <>
                              {' '}
                              <button
                                className="link"
                                aria-expanded={open?.kind === 'surveys'}
                                aria-label={`Surveys of ${m.name}`}
                                onClick={() =>
                                  setEditing(open?.kind === 'surveys' ? null : { id: m.id, kind: 'surveys', surveyIds: m.surveyIds ?? [] })
                                }
                              >
                                Choose surveys
                              </button>
                            </>
                          )}
                        </span>
                      ) : scoped(m.role) ? (
                        <select
                          aria-label={`Survey access of ${m.name}`}
                          value={m.projectScope}
                          onChange={(e) => void change(m, { projectScope: e.target.value as Scope })}
                        >
                          <option value="ALL">All surveys</option>
                          <option value="ASSIGNED">Assigned surveys ({m._count?.projects ?? 0})</option>
                        </select>
                      ) : (
                        <span className="muted small">All surveys</span>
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
                        {open.kind === 'surveys' ? (
                          <div className="stack" style={{ gap: 8 }}>
                            <SurveyPicker
                              who={m.name}
                              interviewer={m.role === 'INTERVIEWER'}
                              surveys={surveyOptions}
                              value={open.surveyIds}
                              onChange={(surveyIds) => setEditing({ ...open, surveyIds })}
                            />
                            <span className="row" style={{ gap: 6 }}>
                              <button
                                className="primary"
                                onClick={async () => {
                                  if (await change(m, { surveyIds: open.surveyIds })) setEditing(null);
                                }}
                              >
                                Save surveys
                              </button>
                              <button onClick={() => setEditing(null)}>Cancel</button>
                            </span>
                          </div>
                        ) : open.kind === 'grid' ? (
                          <div className="stack" style={{ gap: 8 }}>
                            <PermissionGrid
                              who={m.name}
                              role={m.role}
                              sales={!!m.salesPerson}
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
                {roleChange.m.name} ({roleChange.m.email}) goes from <strong>{PICK_LABEL[pickOf(roleChange.m)]}</strong> to{' '}
                <strong>{PICK_LABEL[roleChange.pick]}</strong>: {ROLE_HELP[roleChange.pick]}.
              </span>
              {gridRole(roleChange.m.role) && !gridRole(roleOf(roleChange.pick)) && roleChange.m.access ? (
                <span>Their per-option permissions are removed.</span>
              ) : null}
              {roleChange.pick === 'SALES' ? (
                <span>Their permissions are set to the sales person pages. Change them after with Permissions.</span>
              ) : pickOf(roleChange.m) === 'SALES' && roleChange.pick === 'PROGRAMMER' ? (
                <span>Their permissions stay as they are, and they are no longer offered as a sales person on client companies.</span>
              ) : null}
              {periodRole(roleChange.m.role) &&
              !periodRole(roleOf(roleChange.pick)) &&
              (roleChange.m.accessStartsAt || roleChange.m.accessExpiresAt) ? (
                <span>Their access period is removed.</span>
              ) : null}
              <span>Enter your own password to confirm.</span>
            </div>
          }
          onConfirm={(pw) => saveRole(roleChange.m, roleChange.pick, pw)}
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
        Members with assigned survey access only see the surveys an administrator gives them with Choose surveys in this list (or under
        Survey access in a draft&apos;s QA lab). Viewers sign in with their email and only see the live status of the surveys ticked for
        them. Interviewers sign in to the SampCode mobile app and see only the surveys assigned to them (Choose surveys). Administrators
        always have full access; to limit one, make them a programmer.
      </p>
      {note ? (
        <p className="ok-text small" role="status" style={{ margin: 0 }}>
          {note}
        </p>
      ) : null}
      <ErrorNote error={error} />
      <form
        className="stack sc-team-add"
        style={{ gap: 6 }}
        data-testid="add-team-member"
        aria-label="Add a team member"
        onSubmit={async (e) => {
          e.preventDefault();
          setTeamError(null);
          setNote(null);
          try {
            const { grid, role: pick, ...rest } = form;
            const role = roleOf(pick);
            const m = await api<Member>('/users', {
              body: {
                ...rest,
                role,
                // ADR 0091: a sales person is a programmer marked as sales person.
                ...(pick === 'SALES' ? { salesPerson: true } : {}),
                ...(gridRole(role) ? { access: toBody(grid, role) } : {}),
              },
            });
            setNote(`Added ${m.email}`);
            setForm({ ...form, name: '', email: '', password: '', grid: startGrid(form.role) });
            await load();
          } catch (err) {
            setTeamError(err);
          }
        }}
      >
        <strong className="small">Add a team member</strong>
        <span className="muted small">
          Administrators, programmers and sales people. To add an outside viewer or a field interviewer, use the form below.
        </span>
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
                const role = e.target.value as TeamRole;
                // ADR 0091: a sales person starts with the sales person pages ticked below; every cell can still change.
                setForm({ ...form, role, grid: startGrid(role) });
              }}
            >
              {TEAM_ROLES.map((r) => (
                <option key={r} value={r}>
                  {PICK_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          {scoped(roleOf(form.role)) ? (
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
        {gridRole(roleOf(form.role)) ? (
          <PermissionGrid who="the new member" role={roleOf(form.role)} value={form.grid} onChange={(grid) => setForm({ ...form, grid })} />
        ) : null}
        <p className="muted small" style={{ margin: 0 }}>
          {PICK_LABEL[form.role]}: {ROLE_HELP[form.role]}.{' '}
          {form.role === 'ADMIN' ? 'Administrators always have full access, so there are no permissions to set. ' : ''}Passwords need at
          least 10 characters; share them privately.
        </p>
        <div className="row">
          <button className="primary">Add member</button>
        </div>
        <ErrorNote error={teamError} />
      </form>
      <form
        className="stack sc-team-add"
        style={{ gap: 6 }}
        data-testid="add-viewer-interviewer"
        aria-label="Add a viewer or interviewer"
        // Surveys made since the page opened show up when the form is entered.
        onFocus={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) loadSurveys();
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          setGuestError(null);
          setNote(null);
          try {
            const { from, until, surveyIds, ...rest } = guest;
            if (rest.role === 'VIEWER' && surveyIds.length === 0) {
              setGuestError(new Error('Tick at least one survey this viewer may see.'));
              return;
            }
            const m = await api<Member>('/users', {
              body: {
                ...rest,
                ...(rest.role === 'VIEWER' ? { projectScope: 'ASSIGNED' } : {}),
                surveyIds,
                accessStartsAt: fromDay(from),
                accessExpiresAt: fromDay(until, true),
              },
            });
            setNote(`Added ${m.email}`);
            setGuest({ ...guest, name: '', email: '', password: '', from: '', until: '', surveyIds: [] });
            await load();
          } catch (err) {
            setGuestError(err);
          }
        }}
      >
        <strong className="small">Add a viewer or interviewer</strong>
        <span className="muted small">No page permissions to set: viewers only see survey status, interviewers only run interviews.</span>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <label className="field">
            Viewer or interviewer
            <select
              aria-label="Viewer or interviewer"
              value={guest.role}
              onChange={(e) => {
                setGuestError(null);
                setGuest({ ...guest, role: e.target.value as GuestRole });
              }}
            >
              {GUEST_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r.toLowerCase()}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Name
            <input required value={guest.name} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
          </label>
          <label className="field">
            {guest.role === 'VIEWER' ? 'Viewer email (they sign in with it)' : 'Interviewer email (they sign in with it)'}
            <input required type="email" value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} />
          </label>
          <label className="field">
            Password
            <input
              required
              type="password"
              minLength={10}
              value={guest.password}
              onChange={(e) => setGuest({ ...guest, password: e.target.value })}
            />
          </label>
        </div>
        <PeriodFields from={guest.from} until={guest.until} onChange={(p) => setGuest({ ...guest, from: p.from, until: p.until })} />
        <SurveyPicker
          who={guest.role === 'VIEWER' ? 'this viewer' : 'this interviewer'}
          interviewer={guest.role === 'INTERVIEWER'}
          surveys={surveyOptions}
          value={guest.surveyIds}
          onChange={(surveyIds) => {
            setGuestError(null);
            setGuest({ ...guest, surveyIds });
          }}
        />
        <p className="muted small" style={{ margin: 0 }}>
          {guest.role.toLowerCase()}: {ROLE_HELP[guest.role]}. They sign in with this email. Passwords need at least 10 characters; share
          them privately.
        </p>
        <div className="row">
          <button className="primary">{guest.role === 'VIEWER' ? 'Add viewer' : 'Add interviewer'}</button>
        </div>
        <ErrorNote error={guestError} />
      </form>
    </section>
  );
}
