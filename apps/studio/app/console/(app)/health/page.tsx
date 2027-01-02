'use client';
/** Console: whether SampCode's own parts work, and whether the Master Console is connected. Refreshes every 30 seconds. */
import { useState } from 'react';
import { CircleAlert, CircleCheck, Link2 } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { usePolling } from '@/components/support/SupportChat';
import { consoleApi } from '@/lib/console';

interface Health {
  status: 'ok' | 'degraded' | 'down';
  checks: Array<{ name: string; ok: boolean; detail?: string }>;
  master: { on: boolean; keyIds: string[] };
}

const HEADLINE = { ok: 'Everything works', degraded: 'Something needs a look', down: 'SampCode cannot reach its database' };

export default function ConsoleHealth() {
  const [h, setH] = useState<Health | null>(null);
  const [error, setError] = useState<unknown>(null);
  usePolling(
    () =>
      void consoleApi<Health>('/health').then((r) => {
        setH(r);
        setError(null);
      }, setError),
    30_000,
  );
  return (
    <SuperAdminFrame title="System health" intro="Checked again every 30 seconds while this page is open.">
      <ErrorNote error={error} />
      {h ? (
        <div className="stack">
          <section className={`panel nx-card stack cs-health ${h.status}`} data-testid="health">
            <h2>
              {h.status === 'ok' ? <CircleCheck size={22} aria-hidden="true" /> : <CircleAlert size={22} aria-hidden="true" />}
              {HEADLINE[h.status]}
            </h2>
            <ul className="cs-checks">
              {h.checks.map((c) => (
                <li key={c.name}>
                  <span className={c.ok ? 'badge good' : 'badge bad'}>{c.ok ? 'Works' : 'Look here'}</span>
                  <strong>{c.name}</strong>
                  {c.detail ? <span className="muted small">{c.detail}</span> : null}
                </li>
              ))}
            </ul>
          </section>
          <section className="panel nx-card stack" data-testid="master-connection">
            <div className="nx-card-head">
              <h2>
                <Link2 size={18} aria-hidden="true" /> Master Console
              </h2>
              <span className={h.master.on ? 'badge good' : 'badge'}>{h.master.on ? 'Can connect' : 'Off'}</span>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              {h.master.on
                ? `The Master Console can read and change SampCode with ${h.master.keyIds.length === 1 ? 'the key' : 'the keys'} ${h.master.keyIds.join(', ')}. Everything it does is in the audit log with the person's name.`
                : 'The Master Console cannot reach SampCode. It is turned on with the setting MASTER_CONSOLE_KEYS on the server, using the key the Master Console shows for SampCode.'}
            </p>
          </section>
        </div>
      ) : error ? null : (
        <div className="nx-skeleton" style={{ height: 240 }} />
      )}
    </SuperAdminFrame>
  );
}
