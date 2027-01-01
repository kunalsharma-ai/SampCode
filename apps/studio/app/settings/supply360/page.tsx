'use client';
/**
 * Settings > Supply360 (Kunal 2027-01-01, ADR 0096): every survey that goes live shows up in the Projects section of
 * Supply360 (Samp360 DIY), the way SampTrek projects do; Supply360 runs the fieldwork from there.
 *
 * One page for the whole connection: the Supply360 vendor (Companies page), the read-only API key and the webhook
 * Supply360's SampCode connection needs (shown once, to paste there), the switch that puts Supply360 on every survey
 * at its first publish, and the log of every survey handed over with Send again.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw, Send, Share2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { CopyField, ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SettingsNav } from '@/components/SettingsNav';
import { useConfirm } from '@/components/neon/ConfirmDialog';

interface Delivery {
  id: string;
  state: 'PENDING' | 'DELIVERED' | 'FAILED' | 'DEAD';
  attempts: number;
  lastHttpStatus: number | null;
  lastError: string | null;
  deliveredAt: string | null;
  nextAttemptAt: string;
}

interface Handoff {
  id: string;
  surveyId: string;
  surveyName: string;
  surveyStatus: string;
  trigger: 'publish' | 'resend' | 'bulk';
  outcome: 'SENT' | 'SYNC' | 'FAILED';
  message: string;
  countries: string[];
  attempts: number;
  at: string;
  delivery: Delivery | null;
}

interface View {
  settings: { enabled: boolean; companyId: string | null; webhookId: string | null; apiKeyId: string | null; defaultCpi: number | null };
  ready: boolean;
  problem: string | null;
  company: { id: string; name: string; code: string | null; endLinks: Record<string, string> } | null;
  vendorCompanies: Array<{ id: string; name: string; code: string | null }>;
  webhook: { id: string; url: string; active: boolean; events: string[]; counts: Record<string, number> } | null;
  apiKey: { id: string; prefix: string; lastUsedAt: string | null; createdAt: string } | null;
  events: string[];
  apiBaseUrl: string | null;
  handoffs: Handoff[];
  webhookSecret?: string | null;
}

const OUTCOME: Record<Handoff['outcome'], { text: string; cls: string }> = {
  SENT: { text: 'Sent', cls: 'badge good' },
  SYNC: { text: 'Waiting for sync', cls: 'badge warn' },
  FAILED: { text: 'Not sent', cls: 'badge bad' },
};
const DELIVERY: Record<Delivery['state'], { text: string; cls: string }> = {
  DELIVERED: { text: 'Received by Supply360', cls: 'badge good' },
  PENDING: { text: 'Sending', cls: 'badge warn' },
  FAILED: { text: 'Retrying', cls: 'badge warn' },
  DEAD: { text: 'Failed', cls: 'badge bad' },
};
const TRIGGER: Record<Handoff['trigger'], string> = { publish: 'Went live', resend: 'Send again', bulk: 'Send all live surveys' };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '');

export default function Supply360Page() {
  const me = useMe();
  const confirm = useConfirm();
  const [view, setView] = useState<View | null>(null);
  const [form, setForm] = useState({ enabled: false, companyId: '', webhookUrl: '', defaultCpi: '' });
  const [shown, setShown] = useState<{ label: string; value: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const apply = useCallback((v: View) => {
    setView(v);
    setForm({
      enabled: v.settings.enabled,
      companyId: v.settings.companyId ?? '',
      webhookUrl: v.webhook?.url ?? '',
      defaultCpi: v.settings.defaultCpi == null ? '' : String(v.settings.defaultCpi),
    });
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await api<View>('/supply360'));
    } catch (e) {
      setError(e);
    }
  }, [apply]);
  useEffect(() => {
    if (me?.role === 'ADMIN') void load();
  }, [me, load]);

  async function act<T>(name: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(name);
    setError(null);
    setNote(null);
    try {
      return await fn();
    } catch (e) {
      setError(e);
      return undefined;
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    const cpi = form.defaultCpi.trim() === '' ? null : Number(form.defaultCpi);
    const v = await act('save', () =>
      api<View>('/supply360', {
        method: 'PUT',
        body: {
          enabled: form.enabled,
          companyId: form.companyId || null,
          webhookUrl: form.webhookUrl.trim() || null,
          defaultCpi: cpi != null && Number.isFinite(cpi) ? cpi : null,
        },
      }),
    );
    if (!v) return;
    apply(v);
    if (v.webhookSecret) setShown({ label: 'Webhook signing secret', value: v.webhookSecret });
    setNote('Saved.');
  }

  async function newKey() {
    if (
      view?.apiKey &&
      !(await confirm({
        title: 'Make a new key for Supply360?',
        message: 'The current key stops working at once. Paste the new one into Supply360 (Replace key) right after.',
        confirmLabel: 'Make new key',
      }))
    )
      return;
    const r = await act('key', () => api<{ key: string }>('/supply360/api-key', { method: 'POST' }));
    if (r) {
      setShown({ label: 'API key for Supply360', value: r.key });
      await load();
    }
  }

  async function rotate() {
    if (
      !(await confirm({
        title: 'New webhook secret?',
        message: 'Supply360 refuses events until you paste the new secret there.',
        confirmLabel: 'Make new secret',
      }))
    )
      return;
    const r = await act('rotate', () => api<{ secret: string }>('/supply360/rotate-secret', { method: 'POST' }));
    if (r) setShown({ label: 'Webhook signing secret', value: r.secret });
  }

  async function resend(h: Handoff) {
    const r = await act(`send-${h.surveyId}`, () =>
      api<{ outcome: string; message: string }>(`/supply360/surveys/${h.surveyId}/send`, { method: 'POST' }),
    );
    if (r) {
      setNote(`${h.surveyName}: ${r.message}`);
      await load();
    }
  }

  async function sendAll() {
    if (
      !(await confirm({
        title: 'Send every live survey to Supply360?',
        message:
          'Supply360 is added as a vendor to every Live or On hold survey that does not have it yet, and each one shows up in Supply360. A survey that already gets sample through SampTrek would then reach the same people twice: remove one of the two there.',
        confirmLabel: 'Send all',
      }))
    )
      return;
    const r = await act('all', () =>
      api<{ total: number; sent: number; sync: number; failed: number }>('/supply360/send-all-live', { method: 'POST' }),
    );
    if (r) {
      setNote(`${r.total} surveys: ${r.sent} sent, ${r.sync} waiting for Supply360's sync, ${r.failed} not sent.`);
      await load();
    }
  }

  if (me && me.role !== 'ADMIN') {
    return (
      <Shell>
        <PageHeader icon={Share2} tone={2} title="Supply360" help="page.supply360" />
        <SettingsNav />
        <p className="muted">Only administrators set up Supply360.</p>
      </Shell>
    );
  }

  const v = view;
  return (
    <Shell>
      <PageHeader icon={Share2} tone={2} title="Supply360" help="page.supply360">
        Every survey that goes live shows up in Supply360&apos;s Projects section, with its link, countries and targets, the same way
        SampTrek projects do. Supply360 runs the fieldwork from there.
      </PageHeader>
      <SettingsNav />
      <ErrorNote error={error} />
      {note && (
        <p className="note" role="status" data-testid="supply360-note">
          {note}
        </p>
      )}
      {shown && (
        <section className="panel stack" data-testid="supply360-secret" aria-live="polite">
          <h2>{shown.label}</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Copy it now and paste it into Supply360 (Settings, SampCode). It is not shown again.
          </p>
          <CopyField value={shown.value} label={shown.label} />
          <div>
            <button type="button" className="btn ghost" onClick={() => setShown(null)}>
              Done
            </button>
          </div>
        </section>
      )}
      {v && (
        <div className="grid2" style={{ marginTop: 16 }}>
          <section className="panel stack" data-testid="supply360-settings">
            <h2>
              Connection{' '}
              <span className={v.ready ? 'badge good' : v.settings.enabled ? 'badge warn' : 'badge'} data-testid="supply360-state">
                {v.ready ? 'On' : v.settings.enabled ? 'Needs attention' : 'Off'}
              </span>
            </h2>
            {v.problem && v.settings.enabled && <p className="note warn">{v.problem}</p>}
            <label className="check" style={{ fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={form.enabled}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                data-testid="supply360-enabled"
              />
              Send every survey to Supply360 when it goes live
            </label>
            <label className="field">
              Supply360 vendor (Companies page)
              <select
                value={form.companyId}
                onChange={(e) => setForm({ ...form, companyId: e.target.value })}
                data-testid="supply360-company"
              >
                <option value="">Choose…</option>
                {v.vendorCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {c.code ? ` (${c.code})` : ' (no vendor ID)'}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted small" style={{ margin: 0 }}>
              Its vendor ID must be the one on Supply360&apos;s SampCode connection (S360), and its four end links the ones Supply360 shows
              there. Not in the list? <Link href="/companies">Add it on the Companies page</Link>.
            </p>
            <label className="field">
              Supply360 webhook address
              <input
                type="url"
                placeholder="https://samp360.sampledge.com/api/v1/webhooks/sampcode/…"
                value={form.webhookUrl}
                onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                data-testid="supply360-webhook"
              />
            </label>
            <p className="muted small" style={{ margin: 0 }}>
              From Supply360&apos;s SampCode page. With it, Supply360 gets a survey the moment it goes live; without it, at its next sync
              (every few minutes).
            </p>
            <label className="field" style={{ maxWidth: 260 }}>
              Default CPI in Supply360&apos;s offer (optional)
              <input
                type="number"
                min={0}
                step="0.01"
                value={form.defaultCpi}
                onChange={(e) => setForm({ ...form, defaultCpi: e.target.value })}
                data-testid="supply360-cpi"
              />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn" onClick={save} disabled={busy === 'save'} data-testid="supply360-save">
                Save
              </button>
            </div>
          </section>

          <section className="panel stack" data-testid="supply360-paste">
            <h2>Paste into Supply360</h2>
            <p className="muted small" style={{ margin: 0 }}>
              In Supply360, open Settings, SampCode, Add connection, choose LIVE and fill in:
            </p>
            {v.apiBaseUrl && (
              <div>
                <span className="small">SampCode&apos;s address</span>
                <CopyField value={v.apiBaseUrl} label="SampCode's address" />
              </div>
            )}
            <div>
              <span className="small">Vendor ID</span>
              <CopyField value={v.company?.code ?? 'S360'} label="Vendor ID" />
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="small">
                API key:{' '}
                {v.apiKey ? (
                  <>
                    <code>zapx_{v.apiKey.prefix}_…</code> {v.apiKey.lastUsedAt ? `last used ${when(v.apiKey.lastUsedAt)}` : 'not used yet'}
                  </>
                ) : (
                  'none yet'
                )}
              </span>
              <button type="button" className="btn ghost" onClick={newKey} disabled={busy === 'key'} data-testid="supply360-new-key">
                <KeyRound size={14} aria-hidden="true" /> {v.apiKey ? 'New key' : 'Make key'}
              </button>
            </div>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="small">
                Webhook:{' '}
                {v.webhook
                  ? `${v.webhook.counts.DELIVERED ?? 0} delivered, ${(v.webhook.counts.FAILED ?? 0) + (v.webhook.counts.DEAD ?? 0)} failed`
                  : 'add the address first'}
              </span>
              {v.webhook && (
                <button type="button" className="btn ghost" onClick={rotate} disabled={busy === 'rotate'} data-testid="supply360-rotate">
                  <RefreshCw size={14} aria-hidden="true" /> New secret
                </button>
              )}
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              The key can only read surveys, links and completes. The webhook sends {v.events.join(', ')}; every delivery is also in{' '}
              <Link href="/settings">Settings › Webhooks</Link>.
            </p>
          </section>
        </div>
      )}

      {v && (
        <section className="panel stack" style={{ marginTop: 16 }} data-testid="supply360-log">
          <div className="row" style={{ alignItems: 'center', gap: 8 }}>
            <h2 style={{ margin: 0 }}>Surveys sent to Supply360</h2>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn ghost"
              onClick={sendAll}
              disabled={!v.ready || busy === 'all'}
              data-testid="supply360-send-all"
            >
              <Send size={14} aria-hidden="true" /> Send all live surveys
            </button>
          </div>
          {v.handoffs.length === 0 ? (
            <p className="muted small">
              No survey has gone to Supply360 yet. Turn it on above; the next survey that goes live appears here.
            </p>
          ) : (
            <table className="data small">
              <thead>
                <tr>
                  <th>Survey</th>
                  <th>Countries</th>
                  <th>Handed over</th>
                  <th>Status</th>
                  <th>Supply360</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {v.handoffs.map((h) => (
                  <tr key={h.id} data-testid="supply360-row">
                    <td>
                      <Link href={`/surveys/${h.surveyId}`}>{h.surveyName}</Link>
                      <div className="muted">{h.surveyStatus}</div>
                    </td>
                    <td>{h.countries.join(', ') || '—'}</td>
                    <td>
                      {when(h.at)}
                      <div className="muted">
                        {TRIGGER[h.trigger]}
                        {h.attempts > 1 ? ` · ${h.attempts} times` : ''}
                      </div>
                    </td>
                    <td>
                      <span className={OUTCOME[h.outcome].cls}>{OUTCOME[h.outcome].text}</span>
                      <div className="muted">{h.message}</div>
                    </td>
                    <td>
                      {h.delivery ? (
                        <>
                          <span className={DELIVERY[h.delivery.state].cls}>{DELIVERY[h.delivery.state].text}</span>
                          <div className="muted">
                            {h.delivery.state === 'DELIVERED'
                              ? when(h.delivery.deliveredAt)
                              : [
                                  h.delivery.lastHttpStatus ? `HTTP ${h.delivery.lastHttpStatus}` : null,
                                  h.delivery.lastError,
                                  h.delivery.state === 'FAILED' ? `next try ${when(h.delivery.nextAttemptAt)}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                          </div>
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => resend(h)}
                        disabled={!v.ready || busy === `send-${h.surveyId}` || h.surveyStatus === 'DELETED'}
                        aria-label={`Send ${h.surveyName} again`}
                      >
                        Send again
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </Shell>
  );
}
