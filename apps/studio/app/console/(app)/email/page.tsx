'use client';
/**
 * Console: SampCode's own mail server, the automatic invitation for new clients, and what was sent. These are the same
 * settings as the SMTP integration and the Master Console's email form. The saved password is never shown.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { History, MailCheck, Send, Server } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { Switch } from '@/components/quantum';
import { SuperAdminFrame, fmtTime } from '@/components/super-admin/SuperAdminFrame';
import { Allowed, consoleApi, useCan, useConsole } from '@/lib/console';

interface EmailStatus {
  version: string;
  configured: boolean;
  source: 'saved' | 'none';
  host: string | null;
  port: number | null;
  security: 'tls' | 'starttls' | null;
  username: string | null;
  hasPassword: boolean;
  fromName: string | null;
  fromEmail: string | null;
  replyTo: string | null;
  automatic: Array<{ key: string; label: string; description: string; enabled: boolean }>;
  lastTest: { at: string; ok: boolean; message: string } | null;
  recent: Array<{ at: string; label: string; to: string; status: 'queued' | 'sent' | 'failed' | 'skipped'; detail: string | null }>;
}
type Field = 'host' | 'username' | 'password' | 'fromName' | 'fromEmail' | 'replyTo';

const formOf = (s: EmailStatus) => ({
  host: s.host ?? '',
  security: s.security ?? 'tls',
  username: s.username ?? '',
  password: '',
  fromName: s.fromName ?? 'SampCode',
  fromEmail: s.fromEmail ?? '',
  replyTo: s.replyTo ?? '',
});
const SENT = {
  sent: ['good', 'Sent'],
  queued: ['warn', 'Waiting'],
  failed: ['bad', 'Failed'],
  skipped: ['', 'Not needed'],
} as const;

function ServerForm({ s, onStatus }: { s: EmailStatus; onStatus: (s: EmailStatus) => void }) {
  const [f, setF] = useState(() => formOf(s));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const sendgrid = s.configured && !s.host;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    setSaved(false);
    try {
      const r = await consoleApi<{ outcome: string; message?: string; fields?: Record<string, string>; status: EmailStatus }>('/email', {
        body: {
          baseVersion: s.version,
          settings: {
            host: f.host,
            port: f.security === 'tls' ? 465 : 587,
            security: f.security,
            username: f.username.trim() || null,
            ...(f.password ? { password: f.password } : {}),
            fromName: f.fromName,
            fromEmail: f.fromEmail.trim() || f.username.trim(),
            replyTo: f.replyTo.trim() || null,
            automatic: Object.fromEntries(s.automatic.map((a) => [a.key, a.enabled])),
          },
        },
      });
      onStatus(r.status);
      if (r.outcome === 'applied') {
        setF(formOf(r.status));
        setSaved(true);
      } else {
        setFields(r.fields ?? {});
        setError(new Error(r.message ?? 'The settings were not saved.'));
        if (r.outcome === 'conflict') setF(formOf(r.status));
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const input = (k: Field, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <label className="field">
      {label}
      <input
        {...props}
        value={f[k]}
        aria-invalid={fields[k] ? true : undefined}
        onChange={(e) => {
          setSaved(false);
          setF({ ...f, [k]: e.target.value });
        }}
      />
      {fields[k] ? <span className="error-text small">{fields[k]}</span> : hint ? <span className="muted small">{hint}</span> : null}
    </label>
  );
  return (
    <form className="panel nx-card stack" onSubmit={(e) => void save(e)} data-testid="email-form">
      <div className="nx-card-head">
        <h2>
          <Server size={18} aria-hidden="true" /> Mail server
        </h2>
        <span className={s.configured ? 'badge good' : 'badge warn'}>
          {sendgrid ? 'Sending through SendGrid' : s.configured ? 'On' : s.host ? 'Off' : 'Not set up'}
        </span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        SampCode sends invitations, password links and support emails through this account. Organizations that set up their own mail server
        keep using it.
        {sendgrid ? ' SendGrid sends them now; saving a mail server here adds SMTP as well.' : ''}
      </p>
      <div className="sa-form cs-top">
        {input('host', 'Server name', { required: true, placeholder: 'smtp.example.com', spellCheck: false })}
        <label className="field">
          Security
          <select
            value={f.security}
            onChange={(e) => {
              setSaved(false);
              setF({ ...f, security: e.target.value as 'tls' | 'starttls' });
            }}
          >
            <option value="tls">TLS (port 465)</option>
            <option value="starttls">STARTTLS (port 587)</option>
          </select>
          {fields.port ? <span className="error-text small">{fields.port}</span> : null}
        </label>
        {input('username', 'Mailbox', { required: true, type: 'email', autoComplete: 'off', placeholder: 'hello@example.com' })}
        {input(
          'password',
          'Password',
          { type: 'password', autoComplete: 'new-password', required: !s.hasPassword },
          s.hasPassword ? 'Saved. Leave empty to keep it.' : 'Use an app password if your provider has them.',
        )}
        {input('fromName', 'Sender name', { required: true, maxLength: 100 })}
        {input('fromEmail', 'Sender address', { type: 'email' }, 'Empty: the mailbox above.')}
        {input('replyTo', 'Replies go to', { type: 'email' }, 'Empty: the sender address.')}
      </div>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save mail server'}
        </button>
        {saved ? (
          <span className="ok-text small" role="status">
            Saved. Send a test to be sure it works.
          </span>
        ) : null}
      </div>
    </form>
  );
}

function TestEmail({ s, onStatus }: { s: EmailStatus; onStatus: (s: EmailStatus) => void }) {
  const { me } = useConsole();
  const [to, setTo] = useState(me.email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    await consoleApi<{ status: EmailStatus }>('/email/test', { body: { to } }).then((r) => onStatus(r.status), setError);
    setBusy(false);
  };
  return (
    <form className="panel nx-card stack" onSubmit={(e) => void send(e)} data-testid="email-test">
      <h2>
        <Send size={18} aria-hidden="true" /> Send a test
      </h2>
      <label className="field">
        To
        <input type="email" required value={to} onChange={(e) => setTo(e.target.value)} />
      </label>
      <div>
        <button disabled={busy || !s.configured}>{busy ? 'Sending…' : 'Send test email'}</button>
      </div>
      <ErrorNote error={error} />
      {s.lastTest ? (
        <p className="small" style={{ margin: 0 }} role="status">
          <span className={s.lastTest.ok ? 'badge good' : 'badge bad'}>{s.lastTest.ok ? 'Worked' : 'Failed'}</span> {s.lastTest.message}
          <span className="muted"> · {fmtTime(s.lastTest.at)}</span>
        </p>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {s.configured ? 'No test sent with these settings yet.' : 'Save a mail server first.'}
        </p>
      )}
    </form>
  );
}

export default function ConsoleEmail() {
  const can = useCan();
  const [s, setS] = useState<EmailStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => void consoleApi<EmailStatus>('/email').then(setS, setError), []);
  useEffect(load, [load]);
  return (
    <SuperAdminFrame title="Email" intro="The mail server SampCode sends with, and the emails it sends by itself.">
      <ErrorNote error={error} />
      {s ? (
        <div className="stack">
          <Allowed to="settings.manage">
            <div className="cs-email">
              <ServerForm s={s} onStatus={setS} />
              <div className="stack">
                <section className="panel nx-card stack" data-testid="automatic-emails">
                  <h2>
                    <MailCheck size={18} aria-hidden="true" /> Automatic emails
                  </h2>
                  {s.automatic.map((a) => (
                    <Switch
                      key={a.key}
                      checked={a.enabled}
                      disabled={!can('settings.manage')}
                      label={a.label}
                      description={a.description}
                      onChange={(enabled) =>
                        void consoleApi<EmailStatus>('/email/automatic', {
                          method: 'PUT',
                          body: { automatic: { [a.key]: enabled } },
                        }).then(setS, setError)
                      }
                    />
                  ))}
                </section>
                <TestEmail s={s} onStatus={setS} />
              </div>
            </div>
          </Allowed>
          <section className="panel nx-card stack" data-testid="recent-emails">
            <div className="nx-card-head">
              <h2>
                <History size={18} aria-hidden="true" /> Latest invitations
              </h2>
              <button className="small" onClick={load}>
                Refresh
              </button>
            </div>
            {s.recent.length ? (
              <div className="scroll-x">
                <table className="data small">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>To</th>
                      <th>Status</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.recent.map((r) => (
                      <tr key={`${r.to}${r.at}`}>
                        <td>{fmtTime(r.at)}</td>
                        <td>{r.to}</td>
                        <td>
                          <span className={`badge ${SENT[r.status][0]}`}>{SENT[r.status][1]}</span>
                        </td>
                        <td>{r.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No invitation yet. The next new organization gets the first one.</p>
            )}
          </section>
        </div>
      ) : error ? null : (
        <div className="nx-skeleton" style={{ height: 300 }} />
      )}
    </SuperAdminFrame>
  );
}
