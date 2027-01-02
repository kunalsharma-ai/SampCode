'use client';
/** Console: who may sign in here and what they may do, and the studio's super admins, who can be given access. Owners only. */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { CopyField, ErrorNote } from '@/components/Shell';
import { ROLE_LABEL, RolePicker, type Role } from '@/components/console/roles';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { SuperAdminFrame, ago, fmtTime } from '@/components/super-admin/SuperAdminFrame';
import { consoleApi, useConsole, type ConsoleAdmin, type ConsolePermission } from '@/lib/console';

interface SuperAdmin {
  id: string;
  name: string;
  email: string;
  disabled: boolean;
  lastSeenAt: string | null;
  inConsole: boolean;
}
interface Invite {
  url: string;
  expiresAt: string;
  emailed: boolean;
}
type Rights = { role: Role; permissions: ConsolePermission[] };
/** Only a custom role carries its own list. */
const rights = (r: Rights) => ({ role: r.role, permissions: r.role === 'CUSTOM' ? r.permissions : [] });

const STATUS = { active: ['good', 'Active'], invited: ['warn', 'Invited'], disabled: ['bad', 'Disabled'] } as const;

function InviteLink({ invite, who }: { invite: Invite; who: string }) {
  return (
    <div className="stack cs-invite" data-testid="console-invite" role="status">
      <span className="small">
        {invite.emailed
          ? `The link was emailed to ${who}.`
          : `Email is not set up or did not go out, so send this link to ${who} yourself.`}{' '}
        It works once, until {fmtTime(invite.expiresAt)}.
      </span>
      <CopyField label="Console setup link" value={invite.url} />
    </div>
  );
}

function AddAdmin({ start, onDone, onCancel }: { start: { name: string; email: string }; onDone: () => void; onCancel: () => void }) {
  const [f, setF] = useState<{ name: string; email: string } & Rights>({ ...start, role: 'ADMIN', permissions: [] });
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Invite | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    await consoleApi<Invite>('/admins', { body: { name: f.name, email: f.email, ...rights(f) } }).then((r) => {
      setDone(r);
      onDone();
    }, setError);
    setBusy(false);
  };
  if (done)
    return (
      <section className="panel nx-card stack">
        <h2>{f.name} can now join the Console</h2>
        <InviteLink invite={done} who={f.name} />
        <div>
          <button onClick={onCancel}>Done</button>
        </div>
      </section>
    );
  return (
    <form className="panel nx-card stack" onSubmit={(e) => void submit(e)} data-testid="add-console-admin">
      <h2>Give Console access</h2>
      <div className="sa-form">
        <label className="field">
          Name
          <input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </label>
        <label className="field">
          Email
          <input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </label>
      </div>
      <RolePicker role={f.role} permissions={f.permissions} onChange={(role, permissions) => setF({ ...f, role, permissions })} />
      <p className="muted small" style={{ margin: 0 }}>
        They get a link to choose their own Console password. Their studio account, if they have one, stays as it is.
      </p>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {busy ? 'Adding…' : 'Give access'}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function AdminCard({ a, onSaved }: { a: ConsoleAdmin; onSaved: () => void }) {
  const { me } = useConsole();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<{ name: string } & Rights>({ name: a.name, role: a.role, permissions: a.permissions });
  const [error, setError] = useState<unknown>(null);
  const [link, setLink] = useState<Invite | null>(null);
  const self = a.id === me.id;
  const [tone, label] = STATUS[a.status];
  const act = async (run: () => Promise<unknown>) => {
    setError(null);
    await run().then(onSaved, setError);
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      await consoleApi(`/admins/${a.id}`, { method: 'PATCH', body: { name: f.name, ...(self ? {} : rights(f)) } });
      setOpen(false);
    });
  };
  return (
    <li className="cs-admin" data-testid={`console-admin-${a.email}`}>
      <div className="cs-admin-row">
        <span className="cs-avatar" aria-hidden="true">
          {a.name.trim()[0]?.toUpperCase()}
        </span>
        <div className="cs-admin-who">
          <strong>{a.name}</strong>
          {self ? <span className="muted small"> (you)</span> : null}
          <div className="muted small">{a.email}</div>
        </div>
        <div className="cs-admin-facts small">
          <span className="badge">{ROLE_LABEL[a.role]}</span>
          <span className={`badge ${tone}`}>{label}</span>
          <span className={`badge ${a.twoStep ? 'good' : ''}`}>{a.twoStep ? 'Two-step on' : 'Two-step off'}</span>
          <span className="muted">Signed in {ago(a.lastLoginAt)}</span>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="small" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            Edit
          </button>
          {a.status !== 'disabled' && !self ? (
            <button
              className="small"
              onClick={async () => {
                if (
                  a.status === 'invited' ||
                  (await confirm({
                    title: `Send ${a.name} a new password link?`,
                    message: 'Their current password works until they choose a new one with the link.',
                    confirmLabel: 'Send link',
                  }))
                )
                  void act(async () => setLink(await consoleApi<Invite>(`/admins/${a.id}/setup-link`, { method: 'POST' })));
              }}
            >
              New link
            </button>
          ) : null}
          {a.twoStep && !self ? (
            <button
              className="small"
              onClick={async () => {
                if (
                  await confirm({
                    title: `Reset two-step sign-in for ${a.name}?`,
                    message:
                      'For a lost phone. They are signed out, and can then sign in with the password only until they set it up again.',
                    confirmLabel: 'Reset',
                    tone: 'danger',
                  })
                )
                  void act(() => consoleApi(`/admins/${a.id}/two-step-reset`, { method: 'POST' }));
              }}
            >
              Reset two-step
            </button>
          ) : null}
          {self ? null : (
            <button
              className={a.status === 'disabled' ? 'small' : 'small danger'}
              onClick={async () => {
                const disabled = a.status !== 'disabled';
                if (
                  !disabled ||
                  (await confirm({
                    title: `Take Console access from ${a.name}?`,
                    message: 'They are signed out at once. You can give access back at any time. Their studio account stays as it is.',
                    confirmLabel: 'Disable',
                    tone: 'danger',
                  }))
                )
                  void act(() => consoleApi(`/admins/${a.id}`, { method: 'PATCH', body: { disabled } }));
              }}
            >
              {a.status === 'disabled' ? 'Enable' : 'Disable'}
            </button>
          )}
        </div>
      </div>
      <ErrorNote error={error} />
      {link ? <InviteLink invite={link} who={a.name} /> : null}
      {open ? (
        <form className="stack" onSubmit={save}>
          <label className="field cs-narrow">
            Name
            <input required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <RolePicker
            role={f.role}
            permissions={f.permissions}
            disabled={self}
            onChange={(role, permissions) => setF({ ...f, role, permissions })}
          />
          {self ? <p className="muted small">Another owner can change your role.</p> : null}
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : null}
    </li>
  );
}

export default function ConsoleAdmins() {
  const [admins, setAdmins] = useState<ConsoleAdmin[] | null>(null);
  const [supers, setSupers] = useState<SuperAdmin[] | null>(null);
  const [adding, setAdding] = useState<{ name: string; email: string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    void consoleApi<ConsoleAdmin[]>('/admins').then(setAdmins, setError);
    void consoleApi<SuperAdmin[]>('/admins/super').then(setSupers, setError);
  }, []);
  useEffect(load, [load]);
  return (
    <SuperAdminFrame
      title="Console admins"
      intro="Who may sign in to this Console, and what each person may do."
      actions={
        <button className="primary" onClick={() => setAdding({ name: '', email: '' })} data-testid="new-console-admin">
          <UserPlus size={15} aria-hidden="true" /> Give access
        </button>
      }
    >
      <ErrorNote error={error} />
      <div className="stack">
        {adding ? <AddAdmin key={adding.email} start={adding} onDone={load} onCancel={() => setAdding(null)} /> : null}
        <section className="panel nx-card stack">
          <h2>Who has access</h2>
          <ul className="cs-list" data-testid="console-admins">
            {admins?.map((a) => (
              <AdminCard key={`${a.id}${a.role}${a.permissions.join()}${a.name}`} a={a} onSaved={load} />
            ))}
          </ul>
        </section>
        <section className="panel nx-card stack" data-testid="studio-super-admins">
          <div className="nx-card-head">
            <h2>
              <ShieldCheck size={18} aria-hidden="true" /> Super admins of the studio
            </h2>
            <span className="muted small">Their studio sign-in and Super admin pages keep working as before.</span>
          </div>
          {supers?.length ? (
            <ul className="cs-list">
              {supers.map((u) => (
                <li key={u.id} className="cs-admin cs-admin-row">
                  <span className="cs-avatar" aria-hidden="true">
                    {u.name.trim()[0]?.toUpperCase()}
                  </span>
                  <div className="cs-admin-who">
                    <strong>{u.name}</strong>
                    <div className="muted small">{u.email}</div>
                  </div>
                  <span className="muted small">In the studio {ago(u.lastSeenAt)}</span>
                  {u.inConsole ? (
                    <span className="badge good">Has Console access</span>
                  ) : u.disabled ? (
                    <span className="badge bad">Disabled in the studio</span>
                  ) : (
                    <button
                      className="small primary"
                      onClick={() => {
                        setAdding({ name: u.name, email: u.email });
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      Give Console access
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : supers ? (
            <p className="muted small">The studio has no super admin.</p>
          ) : null}
        </section>
      </div>
    </SuperAdminFrame>
  );
}
