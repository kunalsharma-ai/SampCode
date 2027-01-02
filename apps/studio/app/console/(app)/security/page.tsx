'use client';
/** Console: sign-in rules for every Console administrator. Owners only. */
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ErrorNote } from '@/components/Shell';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { consoleApi, useConsole } from '@/lib/console';

interface Security {
  requireTwoStep: boolean;
  sessionHours: number;
}

export default function ConsoleSecurity() {
  const { me } = useConsole();
  const [s, setS] = useState<Security | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => void consoleApi<Security>('/security').then(setS, setError), []);
  const change = (patch: Partial<Security>) => {
    setSaved(false);
    setS((cur) => cur && { ...cur, ...patch });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    await consoleApi<Security>('/security', { method: 'PUT', body: s }).then((r) => {
      setS(r);
      setSaved(true);
    }, setError);
    setBusy(false);
  };
  return (
    <SuperAdminFrame title="Sign-in rules" intro="These apply to everyone who signs in to this Console. Studio sign-in is not affected.">
      {s ? (
        <form className="panel nx-card stack cs-narrow" onSubmit={(e) => void save(e)} data-testid="console-security">
          <label className="check">
            <input
              type="checkbox"
              checked={s.requireTwoStep}
              disabled={!me.twoStep && !s.requireTwoStep}
              onChange={(e) => change({ requireTwoStep: e.target.checked })}
            />
            <span>
              Everyone must use two-step sign-in
              <span className="muted small cs-block">Administrators without it set it up before they can open anything else.</span>
            </span>
          </label>
          {me.twoStep ? null : (
            <p className="muted small" style={{ margin: 0 }}>
              Turn on two-step sign-in <Link href="/console/account">for yourself</Link> first.
            </p>
          )}
          <label className="field">
            Sign out after this many hours
            <input
              type="number"
              min={1}
              max={72}
              required
              value={Number.isNaN(s.sessionHours) ? '' : s.sessionHours}
              onChange={(e) => change({ sessionHours: e.target.valueAsNumber })}
            />
            <span className="muted small">Between 1 and 72. A change counts from the next sign-in.</span>
          </label>
          <ErrorNote error={error} />
          <div className="row">
            <button className="primary" disabled={busy}>
              Save
            </button>
            {saved ? (
              <span className="ok-text small" role="status">
                Saved.
              </span>
            ) : null}
          </div>
        </form>
      ) : error ? (
        <ErrorNote error={error} />
      ) : (
        <div className="nx-skeleton" style={{ height: 200 }} />
      )}
    </SuperAdminFrame>
  );
}
