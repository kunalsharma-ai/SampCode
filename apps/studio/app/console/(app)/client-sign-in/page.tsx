'use client';
/**
 * Console: signing in to SampCode with a Sampledge account, through the company's OpenID Connect server (ADR 0103). These are the same settings as the Master Console's OIDC page. The secret is never shown.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, History, KeyRound, Link2, Plus, Trash2, Zap } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { Switch } from '@/components/quantum';
import { SuperAdminFrame, fmtTime } from '@/components/super-admin/SuperAdminFrame';
import { Allowed, consoleApi } from '@/lib/console';

interface OidcStatus {
  version: string;
  live: boolean;
  enabled: boolean;
  source: 'saved' | 'none';
  issuer: string | null;
  clientId: string | null;
  hasSecret: boolean;
  buttons: Array<{ id: string; name: string }>;
  redirectUris: string[];
  lastTest: { at: string; ok: boolean; message: string } | null;
  recent: Array<{
    at: string;
    email: string | null;
    button: string | null;
    result: 'signed-in' | 'refused';
    detail: string | null;
  }>;
}

const formOf = (s: OidcStatus) => ({
  enabled: s.source === 'none' ? true : s.enabled,
  issuer: s.issuer ?? '',
  clientId: s.clientId ?? '',
  clientSecret: '',
  buttons: s.buttons,
});
const RESULT = { 'signed-in': ['good', 'Signed in'], refused: ['bad', 'Refused'] } as const;
/** The server answers with one message per wrong value: as `fields`, or as issues with a path. */
const issuesOf = (e: unknown): Record<string, string> =>
  Object.fromEntries(
    ((e as { body?: { issues?: Array<{ path: string; message: string }> } }).body?.issues ?? []).map((i) => [
      String(i.path).replace(/^settings\.?/, ''),
      i.message,
    ]),
  );

function Connection({ s, onStatus }: { s: OidcStatus; onStatus: (s: OidcStatus) => void }) {
  const [f, setForm] = useState(() => formOf(s));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const setF = (next: typeof f) => {
    setSaved(false);
    setForm(next);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const { clientSecret, ...rest } = f;
      const r = await consoleApi<{ outcome: string; message?: string; fields?: Record<string, string>; status: OidcStatus }>('/oidc', {
        body: { baseVersion: s.version, settings: { ...rest, newAccounts: 'off', ...(clientSecret ? { clientSecret } : {}) } },
      });
      onStatus(r.status);
      if (r.outcome !== 'refused') setForm(formOf(r.status));
      if (r.outcome === 'applied') setSaved(true);
      else {
        setFields(r.fields ?? {});
        setError(new Error(r.message ?? 'The settings were not saved.'));
      }
    } catch (err) {
      setFields(issuesOf(err));
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const note = (key: string, hint?: string) =>
    fields[key] ? <span className="error-text small">{fields[key]}</span> : hint ? <span className="muted small">{hint}</span> : null;
  const button = (i: number, change: Partial<{ id: string; name: string }>) =>
    setF({ ...f, buttons: f.buttons.map((b, n) => (n === i ? { ...b, ...change } : b)) });
  return (
    <form className="panel nx-card stack" onSubmit={(e) => void save(e)} data-testid="oidc-form">
      <div className="nx-card-head">
        <h2>
          <KeyRound size={18} aria-hidden="true" /> Connection
        </h2>
        <span className={s.live ? 'badge good' : 'badge warn'}>{s.live ? 'On' : s.source === 'none' ? 'Not set up' : 'Off'}</span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Clients sign in with their Sampledge account. SampCode passwords and the login provider of each organization keep working. The
        Master Console fills this in when you press Connect there.
      </p>
      <Switch
        checked={f.enabled}
        label="Show it on the sign-in page"
        description="Switching it off also stops sign-ins that are under way."
        onChange={(enabled) => setF({ ...f, enabled })}
      />
      <div className="sa-form cs-top">
        <label className="field">
          Server address (issuer)
          <input
            required
            value={f.issuer}
            placeholder="https://login.example.com"
            spellCheck={false}
            aria-invalid={fields.issuer ? true : undefined}
            onChange={(e) => setF({ ...f, issuer: e.target.value })}
          />
          {note('issuer', 'Exactly as the server writes it.')}
        </label>
        <label className="field">
          Client ID
          <input
            required
            value={f.clientId}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={fields.clientId ? true : undefined}
            onChange={(e) => setF({ ...f, clientId: e.target.value })}
          />
          {note('clientId')}
        </label>
        <label className="field">
          Client secret
          <input
            type="password"
            autoComplete="new-password"
            required={!s.hasSecret}
            value={f.clientSecret}
            aria-invalid={fields.clientSecret ? true : undefined}
            onChange={(e) => setF({ ...f, clientSecret: e.target.value })}
          />
          {note('clientSecret', s.hasSecret ? 'Saved. Leave empty to keep it.' : undefined)}
        </label>
      </div>
      <fieldset className="cs-oidc-set stack">
        <legend>Buttons</legend>
        {f.buttons.map((b, i) => (
          <div className="cs-oidc-button" key={i}>
            <label className="field">
              Shown name
              <input required maxLength={40} value={b.name} placeholder="Google" onChange={(e) => button(i, { name: e.target.value })} />
              {note(`buttons.${i}.name`)}
            </label>
            <label className="field">
              Provider on the server
              <input
                required
                maxLength={64}
                value={b.id}
                placeholder="google"
                spellCheck={false}
                onChange={(e) => button(i, { id: e.target.value })}
              />
              {note(`buttons.${i}.id`)}
            </label>
            <button
              type="button"
              className="nx-icon-btn"
              aria-label={`Remove ${b.name || 'button'}`}
              onClick={() => setF({ ...f, buttons: f.buttons.filter((_, n) => n !== i) })}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
        {f.buttons.length ? null : (
          <p className="muted small">One general button, &ldquo;Continue with Sampledge account&rdquo;, opens the server&apos;s page.</p>
        )}
        {note('buttons')}
        <div>
          <button
            type="button"
            className="small"
            disabled={f.buttons.length >= 12}
            onClick={() => setF({ ...f, buttons: [...f.buttons, { id: '', name: '' }] })}
          >
            <Plus size={14} aria-hidden="true" /> Add a button
          </button>
        </div>
      </fieldset>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {saved ? (
          <span className="ok-text small" role="status">
            Saved. Check the connection to be sure it works.
          </span>
        ) : null}
      </div>
    </form>
  );
}

function Check({ s, onStatus }: { s: OidcStatus; onStatus: (s: OidcStatus) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    await consoleApi<{ status: OidcStatus }>('/oidc/test', { body: {} }).then((r) => onStatus(r.status), setError);
    setBusy(false);
  };
  return (
    <section className="panel nx-card stack" data-testid="oidc-test">
      <h2>
        <Zap size={18} aria-hidden="true" /> Check the connection
      </h2>
      <div>
        <button onClick={() => void run()} disabled={busy || s.source === 'none'}>
          {busy ? 'Checking…' : 'Check now'}
        </button>
      </div>
      <ErrorNote error={error} />
      {s.lastTest ? (
        <p className="small" style={{ margin: 0 }} role="status">
          <span className={s.lastTest.ok ? 'badge good' : 'badge bad'}>{s.lastTest.ok ? 'Worked' : 'Failed'}</span> {s.lastTest.message}
          <span className="muted"> · {fmtTime(s.lastTest.at)}</span>
        </p>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {s.source === 'none' ? 'Save the connection first.' : 'Not checked with these settings yet.'}
        </p>
      )}
    </section>
  );
}

function ReturnAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="panel nx-card stack">
      <h2>
        <Link2 size={18} aria-hidden="true" /> Return address
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        Register this address for SampCode on the OpenID Connect server.
      </p>
      <code className="cs-oidc-address">{address}</code>
      <div>
        <button
          className="small"
          onClick={() =>
            void navigator.clipboard.writeText(address).then(
              () => setCopied(true),
              () => undefined,
            )
          }
        >
          <Copy size={14} aria-hidden="true" /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </section>
  );
}

export default function ConsoleClientSignIn() {
  const [s, setS] = useState<OidcStatus | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => void consoleApi<OidcStatus>('/oidc').then(setS, setError), []);
  useEffect(load, [load]);
  return (
    <SuperAdminFrame title="Client sign-in" intro="Sign-in with one Sampledge account for every application.">
      <ErrorNote error={error} />
      {s ? (
        <div className="stack">
          <div className="cs-email">
            <Allowed to="settings.manage">
              <Connection s={s} onStatus={setS} />
            </Allowed>
            <div className="stack">
              <ReturnAddress address={s.redirectUris[0]!} />
              <Allowed to="settings.manage">
                <Check s={s} onStatus={setS} />
              </Allowed>
            </div>
          </div>
          <section className="panel nx-card stack" data-testid="oidc-recent">
            <div className="nx-card-head">
              <h2>
                <History size={18} aria-hidden="true" /> Latest sign-ins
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
                      <th>Email</th>
                      <th>Button</th>
                      <th>Result</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.recent.map((r, i) => (
                      <tr key={`${r.at}${i}`}>
                        <td>{fmtTime(r.at)}</td>
                        <td>{r.email ?? 'Unknown'}</td>
                        <td>{r.button}</td>
                        <td>
                          <span className={`badge ${RESULT[r.result][0]}`}>{RESULT[r.result][1]}</span>
                        </td>
                        <td>{r.detail}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">Nobody has signed in this way in the last 30 days.</p>
            )}
          </section>
        </div>
      ) : error ? null : (
        <div className="nx-skeleton" style={{ height: 300 }} />
      )}
    </SuperAdminFrame>
  );
}
