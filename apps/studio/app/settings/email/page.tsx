'use client';
/**
 * Settings > Email (SMTP) (ADR 0074): the organization's mail server and its notification emails.
 *
 * - Mail server: SampCode's shared server, or the organization's own SMTP server (host, port, encryption,
 *   user name, password, From address). The password is stored encrypted and never shown again.
 * - Connection status, "Test connection" and "Send test email".
 * - Events that send email (thank-you to the respondent, survey live / on hold / closed, quota full,
 *   target reached, every N completes), each with recipients and an editable template.
 * - Delivery log of the last emails.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Mail, RotateCcw, Send, Plug } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SettingsNav } from '@/components/SettingsNav';
import { useConfirm } from '@/components/neon/ConfirmDialog';

type Status = 'connected' | 'untested' | 'failed' | 'incomplete' | 'off';

interface EventSetting {
  enabled: boolean;
  team: boolean;
  admins: boolean;
  extra: string[];
  subject: string;
  body: string;
  every: number;
}

interface EventView {
  key: string;
  label: string;
  description: string;
  audience: 'respondent' | 'team';
  placeholders: string[];
  defaultSubject: string;
  defaultBody: string;
  setting: EventSetting;
}

interface Settings {
  mode: 'platform' | 'own';
  smtp: {
    host: string;
    port: string;
    security: 'ssl' | 'starttls';
    user: string;
    passwordSet: boolean;
    passwordHint: string | null;
    fromEmail: string;
  };
  fromName: string;
  replyTo: string;
  platform: { service: 'smtp' | 'sendgrid' | null; fromEmail: string | null };
  status: { state: Status; message: string };
  lastTest: { ok: boolean; message: string; at: string } | null;
  events: EventView[];
  sampleValues: Record<string, string>;
  ports: string[];
  respondentEmailsPerHour: number;
}

interface Message {
  id: string;
  event: string;
  toEmail: string;
  subject: string;
  state: 'PENDING' | 'SENT' | 'FAILED';
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

interface TestResult {
  ok: boolean;
  message: string;
  status: Settings['status'];
}

const STATUS: Record<Status, { text: string; cls: string }> = {
  connected: { text: 'Connected', cls: 'badge good' },
  untested: { text: 'Not tested yet', cls: 'badge warn' },
  failed: { text: 'Not working', cls: 'badge bad' },
  incomplete: { text: 'Incomplete', cls: 'badge warn' },
  off: { text: 'Off', cls: 'badge' },
};

const PLACEHOLDER = /\{\{\s*([a-z]+(?:\.[a-z]+)?)\s*\}\}/gi;
const fill = (t: string, v: Record<string, string>) => t.replace(PLACEHOLDER, (m, k: string) => v[k] ?? m);

function EventCard({
  ev,
  value,
  onChange,
  sample,
}: {
  ev: EventView;
  value: EventSetting;
  onChange: (v: EventSetting) => void;
  sample: Record<string, string>;
}) {
  const [editing, setEditing] = useState(false);
  const [extra, setExtra] = useState(value.extra.join(', '));
  const set = (patch: Partial<EventSetting>) => onChange({ ...value, ...patch });
  const subject = value.subject || ev.defaultSubject;
  const body = value.body || ev.defaultBody;
  const id = `ev-${ev.key}`;
  return (
    <section className="panel stack email-event" data-testid={`email-event-${ev.key}`}>
      <label className="check" htmlFor={id} style={{ fontWeight: 600 }}>
        <input id={id} type="checkbox" checked={value.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        {ev.label}
      </label>
      <p className="muted small" style={{ margin: 0 }}>
        {ev.description}
      </p>
      {value.enabled ? (
        <div className="stack" style={{ gap: 10 }}>
          {ev.audience === 'team' ? (
            <div className="stack" style={{ gap: 6 }}>
              <span className="small">Send to</span>
              <div className="row" style={{ flexWrap: 'wrap', gap: 16 }}>
                <label className="check small">
                  <input type="checkbox" checked={value.team} onChange={(e) => set({ team: e.target.checked })} />
                  Survey team (members with access to the project)
                </label>
                <label className="check small">
                  <input type="checkbox" checked={value.admins} onChange={(e) => set({ admins: e.target.checked })} />
                  All organization admins
                </label>
              </div>
              <label className="field small">
                Other addresses (comma separated, up to 10)
                <input
                  value={extra}
                  placeholder="pm@client.com, ops@yourcompany.com"
                  onChange={(e) => {
                    setExtra(e.target.value);
                    set({
                      extra: e.target.value
                        .split(/[,;\s]+/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                    });
                  }}
                />
              </label>
            </div>
          ) : (
            <p className="small" style={{ margin: 0 }}>
              Sent to: the respondent&apos;s email address.
            </p>
          )}
          {ev.key === 'completes_milestone' ? (
            <label className="field small" style={{ maxWidth: 220 }}>
              Every how many completes
              <input
                type="number"
                min={1}
                max={100000}
                value={value.every}
                onChange={(e) => set({ every: Math.max(1, Number(e.target.value) || 1) })}
              />
            </label>
          ) : null}
          {editing ? (
            <div className="stack" style={{ gap: 8 }}>
              <label className="field small">
                Subject
                <input
                  value={subject}
                  maxLength={200}
                  onChange={(e) => set({ subject: e.target.value })}
                  aria-label={`${ev.label} subject`}
                />
              </label>
              <label className="field small">
                Email text
                <textarea
                  rows={7}
                  value={body}
                  maxLength={5000}
                  onChange={(e) => set({ body: e.target.value })}
                  aria-label={`${ev.label} text`}
                />
              </label>
              <p className="muted small" style={{ margin: 0 }}>
                Placeholders: {ev.placeholders.map((p) => `{{${p}}}`).join(' ')}
              </p>
              <div className="row">
                <button type="button" className="link small" onClick={() => set({ subject: '', body: '' })}>
                  Use the default text
                </button>
                <button type="button" className="link small" onClick={() => setEditing(false)}>
                  Done
                </button>
              </div>
            </div>
          ) : null}
          <div className="email-preview" data-testid="email-preview">
            <div className="small">
              <strong>Subject:</strong> {fill(subject, sample)}
            </div>
            <pre className="small" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0', fontFamily: 'inherit' }}>
              {fill(body, sample)}
            </pre>
          </div>
          {!editing ? (
            <button type="button" className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setEditing(true)}>
              Edit template
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export default function EmailSettingsPage() {
  const me = useMe();
  const confirm = useConfirm();
  const [s, setS] = useState<Settings | null>(null);
  const [mode, setMode] = useState<'platform' | 'own'>('platform');
  const [smtp, setSmtp] = useState({ host: '', port: '465', security: 'ssl' as 'ssl' | 'starttls', user: '', password: '', fromEmail: '' });
  const [fromName, setFromName] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [events, setEvents] = useState<Record<string, EventSetting>>({});
  const [testTo, setTestTo] = useState('');
  const [result, setResult] = useState<TestResult | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const apply = useCallback((next: Settings) => {
    setS(next);
    setMode(next.mode);
    setSmtp({
      host: next.smtp.host,
      port: next.smtp.port,
      security: next.smtp.security,
      user: next.smtp.user,
      password: '',
      fromEmail: next.smtp.fromEmail,
    });
    setFromName(next.fromName);
    setReplyTo(next.replyTo);
    setEvents(Object.fromEntries(next.events.map((e) => [e.key, e.setting])));
  }, []);

  const loadMessages = useCallback(() => api<Message[]>('/email-settings/messages').then(setMessages).catch(setError), []);

  useEffect(() => {
    if (me?.role !== 'ADMIN') return;
    api<Settings>('/email-settings').then(apply).catch(setError);
    void loadMessages();
  }, [me, apply, loadMessages]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await fn();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const body = useMemo(
    () => ({
      mode,
      ...(mode === 'own'
        ? {
            smtp: {
              host: smtp.host,
              port: smtp.port,
              security: smtp.security,
              user: smtp.user,
              fromEmail: smtp.fromEmail,
              ...(smtp.password ? { password: smtp.password } : {}),
            },
          }
        : {}),
      fromName,
      replyTo,
      events,
    }),
    [mode, smtp, fromName, replyTo, events],
  );

  const save = () =>
    run(async () => {
      apply(await api<Settings>('/email-settings', { method: 'PUT', body }));
      setSaved(true);
      setResult(null);
    });

  const test = (kind: 'test' | 'send-test') =>
    run(async () => {
      // Unsaved changes are saved first, so the test checks what is on screen.
      apply(await api<Settings>('/email-settings', { method: 'PUT', body }));
      const r = await api<TestResult>(`/email-settings/${kind}`, {
        method: 'POST',
        body: kind === 'send-test' && testTo ? { to: testTo } : {},
      });
      setResult(r);
      setS((prev) => (prev ? { ...prev, status: r.status } : prev));
      if (kind === 'send-test') void loadMessages();
    });

  const resetServer = () =>
    run(async () => {
      if (
        !(await confirm({
          title: 'Forget your own SMTP server?',
          message: "The server, user name and password are deleted, and emails go through SampCode's shared mail server again.",
          confirmLabel: 'Forget server',
          tone: 'danger',
        }))
      )
        return;
      apply(await api<Settings>('/email-settings/server', { method: 'DELETE' }));
      setResult(null);
    });

  const resend = (id: string) =>
    run(async () => {
      await api(`/email-settings/messages/${id}/resend`, { method: 'POST' });
      await loadMessages();
    });

  const crumbs = (
    <>
      <Link href="/">Dashboard</Link> / <Link href="/settings">Settings</Link> / <span>Email (SMTP)</span>
    </>
  );
  if (me && me.role !== 'ADMIN')
    return (
      <Shell crumbs={crumbs}>
        <p className="muted">Only administrators can change the email settings.</p>
      </Shell>
    );

  const st = s ? STATUS[s.status.state] : null;
  const label = (e: string) => s?.events.find((x) => x.key === e)?.label ?? (e === 'test' ? 'Test email' : e);

  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={Mail} tone={2} eyebrow="Administration" title="Email (SMTP)" help="page.email">
        The mail server your organization&apos;s emails are sent from, and which survey events send a notification or acknowledgement email.
      </PageHeader>
      <SettingsNav />
      <ErrorNote error={error} />
      {!s ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          <section className="panel stack" data-testid="email-server">
            <div className="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Mail server</h2>
              <span className={st!.cls} data-testid="email-status">
                {st!.text}
              </span>
            </div>
            <p className="small" style={{ margin: 0 }} data-testid="email-status-message">
              {s.status.message}
            </p>
            {s.lastTest ? (
              <p className="muted small" style={{ margin: 0 }}>
                Last test {new Date(s.lastTest.at).toLocaleString()}: {s.lastTest.ok ? 'worked' : 'failed'}.
              </p>
            ) : null}
            <div className="row" style={{ flexWrap: 'wrap', gap: 16 }} role="radiogroup" aria-label="Mail server">
              <label className="check">
                <input type="radio" name="mode" checked={mode === 'platform'} onChange={() => setMode('platform')} />
                SampCode&apos;s shared mail server
              </label>
              <label className="check">
                <input type="radio" name="mode" checked={mode === 'own'} onChange={() => setMode('own')} />
                Our own SMTP server
              </label>
            </div>
            {mode === 'platform' ? (
              <p className="muted small" style={{ margin: 0 }}>
                {s.platform.service
                  ? `Emails are sent from ${s.platform.fromEmail ?? 'the shared sender address'}. Set a From name and a reply-to address below so replies reach you.`
                  : 'The shared mail server is not set up on this installation yet (super admin > Integrations). Use your own SMTP server instead.'}
              </p>
            ) : (
              <div className="grid2 email-smtp-grid">
                <label className="field" htmlFor="smtp-host">
                  SMTP server
                  <input
                    id="smtp-host"
                    className="mono"
                    value={smtp.host}
                    placeholder="smtppro.zoho.in"
                    onChange={(e) => setSmtp({ ...smtp, host: e.target.value })}
                  />
                  <span className="muted small">
                    Zoho: smtppro.zoho.in (organizations, India) or smtp.zoho.com. Gmail: smtp.gmail.com. Office 365: smtp.office365.com.
                  </span>
                </label>
                <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                  <label className="field" htmlFor="smtp-port">
                    Port
                    <select
                      id="smtp-port"
                      value={smtp.port}
                      onChange={(e) => setSmtp({ ...smtp, port: e.target.value, security: e.target.value === '465' ? 'ssl' : 'starttls' })}
                    >
                      {s.ports.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field" htmlFor="smtp-security">
                    Security
                    <select
                      id="smtp-security"
                      value={smtp.security}
                      onChange={(e) => {
                        const v = e.target.value as 'ssl' | 'starttls';
                        setSmtp({ ...smtp, security: v, port: v === 'ssl' ? '465' : smtp.port === '465' ? '587' : smtp.port });
                      }}
                    >
                      <option value="ssl">SSL/TLS (port 465)</option>
                      <option value="starttls">STARTTLS (port 587 or 2525)</option>
                    </select>
                  </label>
                </div>
                <label className="field" htmlFor="smtp-user">
                  User name
                  <input
                    id="smtp-user"
                    autoComplete="off"
                    value={smtp.user}
                    placeholder="surveys@yourcompany.com"
                    onChange={(e) => setSmtp({ ...smtp, user: e.target.value })}
                  />
                  <span className="muted small">Usually the mailbox address.</span>
                </label>
                <label className="field" htmlFor="smtp-password">
                  Password
                  <input
                    id="smtp-password"
                    type="password"
                    autoComplete="new-password"
                    value={smtp.password}
                    placeholder={s.smtp.passwordSet ? `Saved (ends in ${s.smtp.passwordHint ?? '••••'}). Type to replace it.` : ''}
                    onChange={(e) => setSmtp({ ...smtp, password: e.target.value })}
                  />
                  <span className="muted small">Stored encrypted and never shown again. With two-factor sign-in, use an app password.</span>
                </label>
                <label className="field" htmlFor="smtp-from">
                  From address
                  <input
                    id="smtp-from"
                    value={smtp.fromEmail}
                    placeholder={smtp.user.includes('@') ? smtp.user : 'surveys@yourcompany.com'}
                    onChange={(e) => setSmtp({ ...smtp, fromEmail: e.target.value })}
                  />
                  <span className="muted small">Left empty, the user name is used. The server must allow sending from it.</span>
                </label>
              </div>
            )}
            <div className="grid2">
              <label className="field" htmlFor="from-name">
                From name
                <input
                  id="from-name"
                  value={fromName}
                  maxLength={100}
                  placeholder="Acme Research surveys"
                  onChange={(e) => setFromName(e.target.value)}
                />
              </label>
              <label className="field" htmlFor="reply-to">
                Reply-to address
                <input id="reply-to" value={replyTo} placeholder="support@yourcompany.com" onChange={(e) => setReplyTo(e.target.value)} />
              </label>
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
              <button className="primary" disabled={busy} onClick={() => void save()}>
                Save
              </button>
              <button disabled={busy} onClick={() => void test('test')}>
                <Plug size={14} aria-hidden="true" /> Test connection
              </button>
              <input
                aria-label="Send the test email to"
                style={{ maxWidth: 260 }}
                value={testTo}
                placeholder={me?.email ?? 'you@yourcompany.com'}
                onChange={(e) => setTestTo(e.target.value)}
              />
              <button disabled={busy} onClick={() => void test('send-test')}>
                <Send size={14} aria-hidden="true" /> Send test email
              </button>
              {s.mode === 'own' ? (
                <button className="link small" disabled={busy} onClick={() => void resetServer()}>
                  Forget our server
                </button>
              ) : null}
              {saved ? <span className="ok-text small">Saved.</span> : null}
            </div>
            {result ? (
              <p className={result.ok ? 'ok-text small' : 'error-text small'} role="status" data-testid="email-test-result">
                {result.message}
              </p>
            ) : null}
          </section>

          <section className="stack" data-testid="email-events">
            <div>
              <h2 style={{ margin: 0 }}>Notification emails</h2>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                Choose which events send an email, who gets it and what it says. The preview uses sample values. Thank-you emails are capped
                at {s.respondentEmailsPerHour} an hour. Test responses never send email.
              </p>
            </div>
            <div className="grid2">
              {s.events.map((ev) =>
                events[ev.key] ? (
                  <EventCard
                    key={ev.key}
                    ev={ev}
                    value={events[ev.key]!}
                    sample={s.sampleValues}
                    onChange={(v) => setEvents((prev) => ({ ...prev, [ev.key]: v }))}
                  />
                ) : null,
              )}
            </div>
            <div className="row">
              <button className="primary" disabled={busy} onClick={() => void save()}>
                Save notification settings
              </button>
              {saved ? <span className="ok-text small">Saved.</span> : null}
            </div>
          </section>

          <section className="panel stack" data-testid="email-log">
            <div className="row" style={{ alignItems: 'baseline' }}>
              <h2 style={{ margin: 0 }}>Delivery log</h2>
              <span className="muted small">Last 50 emails, kept 30 days</span>
              <button className="link small" onClick={() => void loadMessages()}>
                <RotateCcw size={13} aria-hidden="true" /> Refresh
              </button>
            </div>
            <table className="data small">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Email</th>
                  <th>To</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {messages.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted">
                      No emails yet.
                    </td>
                  </tr>
                ) : null}
                {messages.map((m) => (
                  <tr key={m.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{new Date(m.createdAt).toLocaleString()}</td>
                    <td>
                      {label(m.event)}
                      <div className="muted">{m.subject}</div>
                    </td>
                    <td className="mono" style={{ wordBreak: 'break-all' }}>
                      {m.toEmail}
                    </td>
                    <td>
                      <span className={m.state === 'SENT' ? 'badge good' : m.state === 'FAILED' ? 'badge bad' : 'badge warn'}>
                        {m.state === 'SENT' ? 'Sent' : m.state === 'FAILED' ? 'Failed' : m.attempts ? 'Retrying' : 'Queued'}
                      </span>
                      {m.lastError ? <div className="error-text">{m.lastError}</div> : null}
                    </td>
                    <td>
                      {m.state === 'FAILED' && m.event !== 'test' ? (
                        <button className="link small" disabled={busy} onClick={() => void resend(m.id)}>
                          Send again
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </Shell>
  );
}
