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
import { useTable } from '@/lib/useTable';
import { SurveyEmailTemplates } from '@/components/SurveyEmailTemplates';
import { SURVEY_EMAIL_KIND_INFO, type SurveyEmailKind } from '@zapx/survey-schema';
import { NoMatchRow, SortTh, TableToolbar } from '@/components/table/TableTools';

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

interface MailAccount {
  id: 'own' | 'shared_smtp' | 'sendgrid' | 'support_mailbox';
  name: string;
  setUpIn: string;
  state: Status | 'standby';
  stateText: string;
  details: Array<{ label: string; value: string }>;
  usedFor: string;
  inUse: boolean;
  editHref: string | null;
}

interface Settings {
  accounts: MailAccount[];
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

/** A result shown right under the button that was pressed (the page is long, so a note at the top is missed). */
interface Notice {
  tone: 'ok' | 'warn' | 'error';
  text: string;
  items?: string[];
}
type NoticeAt = 'server' | 'events';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const FIELD: Record<string, string> = {
  mode: 'Mail server',
  'smtp.host': 'SMTP server',
  'smtp.port': 'Port',
  'smtp.security': 'Security',
  'smtp.user': 'User name',
  'smtp.password': 'Password',
  'smtp.fromEmail': 'From address',
  fromName: 'From name',
  replyTo: 'Reply-to address',
};
const EVENT_FIELD: Record<string, string> = {
  extra: 'other addresses',
  subject: 'subject',
  body: 'email text',
  every: 'every how many completes',
};

const ACCOUNT_BADGE: Record<MailAccount['state'], string> = {
  connected: 'badge good',
  untested: 'badge warn',
  failed: 'badge bad',
  incomplete: 'badge warn',
  off: 'badge',
  standby: 'badge',
};

const STATUS: Record<Status, { text: string; cls: string }> = {
  connected: { text: 'Connected', cls: 'badge good' },
  untested: { text: 'Not tested yet', cls: 'badge warn' },
  failed: { text: 'Not working', cls: 'badge bad' },
  incomplete: { text: 'Incomplete', cls: 'badge warn' },
  off: { text: 'Off', cls: 'badge' },
};

const PLACEHOLDER = /\{\{\s*([a-z]+(?:\.[a-z]+)?)\s*\}\}/gi;
const fill = (t: string, v: Record<string, string>) => t.replace(PLACEHOLDER, (m, k: string) => v[k] ?? m);

function NoticeBox({ notice, testId }: { notice: Notice | null; testId: string }) {
  if (!notice) return null;
  return (
    <div
      className={`email-notice ${notice.tone === 'ok' ? 'ok-text' : notice.tone === 'warn' ? 'warn-text' : 'error-text'} small`}
      role={notice.tone === 'error' ? 'alert' : 'status'}
      data-testid={testId}
      data-tone={notice.tone}
    >
      {notice.text}
      {notice.items?.length ? (
        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
          {notice.items.map((i) => (
            <li key={i}>{i}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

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
  const [notice, setNotice] = useState<{ at: NoticeAt; notice: Notice } | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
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

  const eventLabel = useCallback((key: string) => s?.events.find((x) => x.key === key)?.label ?? key, [s]);

  /** An API error as a plain-language note: "Not saved" with one line per wrong field. */
  const errorNotice = useCallback(
    (e: unknown, verb: string): Notice => {
      const err = e as { message?: string; body?: { issues?: Array<{ path: string; message: string }> } };
      const issues = err.body?.issues ?? [];
      if (!issues.length) return { tone: 'error', text: `${verb}: ${err.message ?? String(e)}` };
      const items = issues.slice(0, 10).map((i) => {
        const [first, key, field] = i.path.split('.');
        if (first === 'events' && key) return `${eventLabel(key)}, ${EVENT_FIELD[field ?? ''] ?? field ?? ''}: ${i.message}`;
        return `${FIELD[i.path] ?? i.path}: ${i.message}`;
      });
      return { tone: 'error', text: `${verb}. Fix these and try again:`, items };
    },
    [eventLabel],
  );

  /** Checks on screen before anything is sent, so a wrong field is named at once. */
  const problems = (): string[] => {
    const out: string[] = [];
    if (mode === 'own') {
      const host = smtp.host.trim().toLowerCase();
      if (!host) out.push('SMTP server: enter the server name, such as smtppro.zoho.in.');
      else if (!HOST_RE.test(host))
        out.push(`SMTP server: "${smtp.host.trim()}" is not a server name. Use a name such as smtppro.zoho.in (no http://, no port).`);
      if (!smtp.user.trim()) out.push('User name: enter the SMTP user name (usually the mailbox address).');
      if (!smtp.password && !s?.smtp.passwordSet) out.push('Password: enter the SMTP password.');
      const from = smtp.fromEmail.trim();
      if (from && !EMAIL_RE.test(from)) out.push(`From address: "${from}" is not an email address.`);
      if (!from && smtp.user.trim() && !EMAIL_RE.test(smtp.user.trim()))
        out.push('From address: enter it, because the user name is not an email address.');
    }
    if (replyTo.trim() && !EMAIL_RE.test(replyTo.trim())) out.push(`Reply-to address: "${replyTo.trim()}" is not an email address.`);
    for (const [key, v] of Object.entries(events)) {
      if (!v.enabled) continue;
      const bad = v.extra.filter((x) => !EMAIL_RE.test(x));
      if (bad.length)
        out.push(
          `${eventLabel(key)}: ${bad.map((b) => `"${b}"`).join(', ')} ${bad.length > 1 ? 'are not email addresses' : 'is not an email address'}.`,
        );
      if (v.extra.length > 10) out.push(`${eventLabel(key)}: at most 10 other addresses.`);
    }
    return out;
  };

  const run = async (at: NoticeAt, verb: string, fn: () => Promise<Notice | null>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const n = await fn();
      if (n) setNotice({ at, notice: n });
    } catch (e) {
      setNotice({ at, notice: errorNotice(e, verb) });
    } finally {
      setBusy(false);
    }
  };

  /** After a test: the status, last test and account list again, without touching what is typed. */
  const refreshStatus = async () => {
    const fresh = await api<Settings>('/email-settings');
    setS((prev) => (prev ? { ...prev, status: fresh.status, lastTest: fresh.lastTest, accounts: fresh.accounts } : fresh));
  };

  /** What the status means for the emails, after a save. */
  const afterSave = (next: Settings): Notice => {
    const st = next.status;
    if (st.state === 'connected') return { tone: 'ok', text: 'Saved.' };
    if (st.state === 'untested') return { tone: 'ok', text: 'Saved.' };
    const anyOn = next.events.some((e) => e.setting.enabled);
    return {
      tone: 'warn',
      text: `Saved, but ${anyOn ? 'no email can be sent yet' : 'the mail server is not working yet'}: ${st.message}`,
    };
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

  const save = (at: NoticeAt) =>
    run(at, 'Not saved', async () => {
      const bad = problems();
      if (bad.length) return { tone: 'error', text: 'Not saved. Fix these and try again:', items: bad };
      const next = await api<Settings>('/email-settings', { method: 'PUT', body });
      apply(next);
      // A new or changed own server is checked at once, so a wrong host or password shows up now,
      // not when the first notification fails.
      if (next.mode === 'own' && next.status.state === 'untested') {
        const r = await api<TestResult>('/email-settings/test', { method: 'POST', body: {} });
        await refreshStatus();
        return r.ok
          ? { tone: 'ok', text: `Saved. ${r.message}` }
          : { tone: 'error', text: `Saved, but the mail server does not work with these settings: ${r.message}` };
      }
      return afterSave(next);
    });

  const test = (kind: 'test' | 'send-test') =>
    run('server', kind === 'test' ? 'Connection not tested' : 'Test email not sent', async () => {
      const bad = problems();
      if (bad.length) return { tone: 'error', text: 'Not tested. Fix these first:', items: bad };
      if (kind === 'send-test' && testTo.trim() && !EMAIL_RE.test(testTo.trim()))
        return { tone: 'error', text: `"${testTo.trim()}" is not an email address.` };
      // Unsaved changes are saved first, so the test checks what is on screen.
      apply(await api<Settings>('/email-settings', { method: 'PUT', body }));
      const r = await api<TestResult>(`/email-settings/${kind}`, {
        method: 'POST',
        body: kind === 'send-test' && testTo.trim() ? { to: testTo.trim() } : {},
      });
      await refreshStatus();
      if (kind === 'send-test') void loadMessages();
      return { tone: r.ok ? 'ok' : 'error', text: r.message };
    });

  const resetServer = () =>
    run('server', 'Not changed', async () => {
      if (
        !(await confirm({
          title: 'Forget your own SMTP server?',
          message: "The server, user name and password are deleted, and emails go through SampCode's shared mail server again.",
          confirmLabel: 'Forget server',
          tone: 'danger',
        }))
      )
        return null;
      const next = await api<Settings>('/email-settings/server', { method: 'DELETE' });
      apply(next);
      return afterSave(next);
    });

  const resend = (id: string) =>
    run('events', 'Not sent again', async () => {
      await api(`/email-settings/messages/${id}/resend`, { method: 'POST' });
      await loadMessages();
      return null;
    });

  if (me && me.role !== 'ADMIN')
    return (
      <Shell>
        <p className="muted">Only administrators can change the email settings.</p>
      </Shell>
    );

  const st = s ? STATUS[s.status.state] : null;
  const label = (e: string) =>
    s?.events.find((x) => x.key === e)?.label ??
    (e === 'test'
      ? 'Test email'
      : e.startsWith('survey_') && e.slice(7) in SURVEY_EMAIL_KIND_INFO
        ? `Survey email: ${SURVEY_EMAIL_KIND_INFO[e.slice(7) as SurveyEmailKind].name}`
        : e);

  return (
    <Shell>
      <PageHeader icon={Mail} tone={2} title="Email (SMTP)" help="page.email">
        The mail server your organization&apos;s emails are sent from, and which survey events send a notification or acknowledgement email.
      </PageHeader>
      <SettingsNav />
      <ErrorNote error={error} />
      {!s ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          <section className="panel stack" data-testid="email-accounts">
            <div>
              <h2 style={{ margin: 0 }}>All mail accounts</h2>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                Every account SampCode can send email with, whether it was set up here or in Settings &gt; Integrations. Passwords and keys
                are never shown, only their last characters.
              </p>
            </div>
            <table className="data small">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Status</th>
                  <th>Details</th>
                  <th>Sends</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.accounts.map((a) => (
                  <tr key={a.id} data-testid={`mail-account-${a.id}`}>
                    <td>
                      <strong>{a.name}</strong>
                      {a.inUse ? (
                        <>
                          {' '}
                          <span className="badge good">In use</span>
                        </>
                      ) : null}
                      <div className="muted">Set up in {a.setUpIn}</div>
                    </td>
                    <td>
                      <span className={ACCOUNT_BADGE[a.state]}>{a.stateText}</span>
                    </td>
                    <td>
                      {a.details.length ? (
                        a.details.map((d) => (
                          <div key={d.label}>
                            <span className="muted">{d.label}:</span> <span className="mono">{d.value}</span>
                          </div>
                        ))
                      ) : (
                        <span className="muted">None</span>
                      )}
                    </td>
                    <td>{a.usedFor}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {a.id === 'own' ? (
                        <button
                          type="button"
                          className="link small"
                          onClick={() => {
                            setMode('own');
                            document.getElementById('email-server')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                        >
                          {a.state === 'off' ? 'Set up' : 'Change'}
                        </button>
                      ) : a.editHref ? (
                        <Link className="link small" href={a.editHref}>
                          {a.state === 'off' ? 'Set up' : 'Change'} in Integrations
                        </Link>
                      ) : (
                        <span className="muted">Managed by your platform administrator</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="panel stack" id="email-server" data-testid="email-server">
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
              <button className="primary" disabled={busy} onClick={() => void save('server')}>
                {busy ? 'Working…' : 'Save'}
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
            </div>
            <NoticeBox notice={notice?.at === 'server' ? notice.notice : null} testId="email-test-result" />
          </section>

          <section className="stack" data-testid="email-events">
            <div>
              <h2 style={{ margin: 0 }}>Notification emails</h2>
              <p className="muted small" style={{ margin: '4px 0 0' }}>
                Choose which events send an email, who gets it and what it says. The preview uses sample values. Thank-you emails are capped
                at {s.respondentEmailsPerHour} an hour. Test responses never send email.
              </p>
              {(s.status.state === 'off' || s.status.state === 'failed' || s.status.state === 'incomplete') &&
              Object.values(events).some((e) => e.enabled) ? (
                <p className="warn-text small" style={{ margin: '6px 0 0' }} role="status" data-testid="email-events-warning">
                  Some emails are switched on, but none can be sent until the mail server above works: {s.status.message}
                </p>
              ) : null}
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
              <button className="primary" disabled={busy} onClick={() => void save('events')}>
                Save notification settings
              </button>
            </div>
            <NoticeBox notice={notice?.at === 'events' ? notice.notice : null} testId="email-events-result" />
          </section>

          <section className="panel stack" id="survey-emails">
            <div className="row" style={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0 }}>Survey emails</h2>
              <span className="muted small">
                Branded emails to respondents for each panel: invitations and reminders of branded waves, the thank-you email of surveys
                with a panel, and notices you send to a wave. Panels are never mixed: a survey uses its own panel&apos;s templates.
              </span>
            </div>
            <SurveyEmailTemplates />
          </section>

          <section className="panel stack" data-testid="email-log">
            <div className="row" style={{ alignItems: 'baseline' }}>
              <h2 style={{ margin: 0 }}>Delivery log</h2>
              <span className="muted small">Last 50 emails, kept 30 days</span>
              <button className="link small" onClick={() => void loadMessages()}>
                <RotateCcw size={13} aria-hidden="true" /> Refresh
              </button>
            </div>
            <DeliveryLog messages={messages} label={label} busy={busy} onResend={(id) => void resend(id)} />
          </section>
        </div>
      )}
    </Shell>
  );
}

/** Kunal 2027-01-01: the delivery log sorts by heading and filters by status, email type and date. */
function DeliveryLog({
  messages,
  label,
  busy,
  onResend,
}: {
  messages: Message[];
  label: (e: string) => string;
  busy: boolean;
  onResend: (id: string) => void;
}) {
  const stateLabel = (m: Message) => (m.state === 'SENT' ? 'Sent' : m.state === 'FAILED' ? 'Failed' : m.attempts ? 'Retrying' : 'Queued');
  const table = useTable(messages, {
    columns: [
      { key: 'when', sort: (m) => m.createdAt },
      { key: 'email', sort: (m) => label(m.event) },
      { key: 'to', sort: (m) => m.toEmail },
      { key: 'status', sort: (m) => stateLabel(m) },
    ],
    search: (m) => [m.toEmail, m.subject, label(m.event)],
    date: (m) => m.createdAt,
    filters: [
      { key: 'status', label: 'Statuses', value: (m) => stateLabel(m) },
      { key: 'email', label: 'Email types', value: (m) => label(m.event) },
    ],
    initialSort: { key: 'when', dir: 'desc' },
  });
  return (
    <>
      {messages.length ? <TableToolbar t={table} label="emails" placeholder="Search recipient or subject" dateLabel="Sent" /> : null}
      <table className="data small">
        <thead>
          <tr>
            <SortTh t={table} k="when">
              When
            </SortTh>
            <SortTh t={table} k="email">
              Email
            </SortTh>
            <SortTh t={table} k="to">
              To
            </SortTh>
            <SortTh t={table} k="status">
              Status
            </SortTh>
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
          <NoMatchRow t={table} colSpan={5} />
          {table.shown.map((m) => (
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
                  {stateLabel(m)}
                </span>
                {m.lastError ? <div className="error-text">{m.lastError}</div> : null}
              </td>
              <td>
                {m.state === 'FAILED' && m.event !== 'test' ? (
                  <button className="link small" disabled={busy} onClick={() => onResend(m.id)}>
                    Send again
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
