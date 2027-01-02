'use client';
/** On a client's page in the Console: send the invitation email (again) to its first administrator. */
import { useState } from 'react';
import { MailPlus } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { Allowed, consoleApi } from '@/lib/console';

export function Invitation({ orgId, waiting }: { orgId: string; waiting: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<{ sent: boolean; to: string; detail: string | null } | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    await consoleApi<NonNullable<typeof result>>(`/organizations/${orgId}/invite`, { method: 'POST' }).then(setResult, setError);
    setBusy(false);
  };
  return (
    <section className="panel nx-card stack" style={{ marginTop: 16 }} data-testid="org-invitation">
      <h2>
        <MailPlus size={18} aria-hidden="true" /> Invitation
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        {waiting
          ? 'A new organization gets one email with the link to sign in. Nobody has signed in yet, so you can send it again.'
          : 'This organization already uses SampCode, so it needs no invitation.'}
      </p>
      {waiting ? (
        <Allowed to="clients.manage">
          <button disabled={busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send the invitation again'}
          </button>
        </Allowed>
      ) : null}
      <ErrorNote error={error} />
      {result ? (
        <p className={result.sent ? 'ok-text small' : 'error-text small'} role="status" style={{ margin: 0 }}>
          {result.sent ? `Sent to ${result.to}.` : `Not sent to ${result.to} yet${result.detail ? `: ${result.detail}` : ''}.`}
        </p>
      ) : null}
    </section>
  );
}
