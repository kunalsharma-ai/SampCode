'use client';
/** Console: my password and two-step sign-in. */
import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import { KeyRound, Smartphone } from 'lucide-react';
import { CopyField, ErrorNote } from '@/components/Shell';
import { PasswordConfirmDialog } from '@/components/neon/PasswordConfirmDialog';
import { ROLE_HINT, ROLE_LABEL } from '@/components/console/roles';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { consoleApi, useConsole } from '@/lib/console';

function Password() {
  const empty = { currentPassword: '', newPassword: '', again: '' };
  const [f, setF] = useState(empty);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF({ ...f, [k]: e.target.value });
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.newPassword !== f.again) return setError(new Error('The two new passwords are not the same.'));
    setBusy(true);
    setError(null);
    await consoleApi('/me/password', { body: { currentPassword: f.currentPassword, newPassword: f.newPassword } }).then(() => {
      setF(empty);
      setSaved(true);
    }, setError);
    setBusy(false);
  };
  return (
    <form className="panel nx-card stack" onSubmit={(e) => void save(e)} data-testid="console-password">
      <h2>
        <KeyRound size={18} aria-hidden="true" /> Password
      </h2>
      <label className="field">
        Current password
        <input type="password" required autoComplete="current-password" value={f.currentPassword} onChange={set('currentPassword')} />
      </label>
      <label className="field">
        New password
        <input type="password" required minLength={10} autoComplete="new-password" value={f.newPassword} onChange={set('newPassword')} />
        <span className="muted small">At least 10 characters.</span>
      </label>
      <label className="field">
        New password again
        <input type="password" required autoComplete="new-password" value={f.again} onChange={set('again')} />
      </label>
      <ErrorNote error={error} />
      <div className="row">
        <button className="primary" disabled={busy}>
          Change password
        </button>
        {saved ? (
          <span className="ok-text small" role="status">
            Changed. Your other devices are signed out.
          </span>
        ) : null}
      </div>
    </form>
  );
}

function TwoStep() {
  const { me, reload } = useConsole();
  const [asking, setAsking] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<unknown>(null);
  const begin = async (currentPassword: string) => {
    setError(null);
    if (me.twoStep) await consoleApi('/me/two-step/off', { body: { currentPassword } });
    else {
      const r = await consoleApi<{ secret: string; url: string }>('/me/two-step', { body: { currentPassword } });
      setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.url, { margin: 1, width: 400 }) });
      setCode('');
    }
    setAsking(false);
    await reload();
  };
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    void consoleApi('/me/two-step/confirm', { body: { code } }).then(async () => {
      setSetup(null);
      await reload();
    }, setError);
  };
  return (
    <section className="panel nx-card stack" data-testid="console-two-step">
      <div className="nx-card-head">
        <h2>
          <Smartphone size={18} aria-hidden="true" /> Two-step sign-in
        </h2>
        <span className={me.twoStep ? 'badge good' : 'badge warn'}>{me.twoStep ? 'On' : 'Off'}</span>
      </div>
      {me.twoStepRequired ? <p className="error-text">This Console asks everyone to use it. Set it up to continue.</p> : null}
      <p className="muted small" style={{ margin: 0 }}>
        After your password you type a 6-digit code from an authenticator app on your phone. A stolen password alone then opens nothing.
      </p>
      {setup ? (
        <form className="stack" onSubmit={confirm}>
          <div className="cs-qr">
            <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} />
            <ol className="small">
              <li>Open your authenticator app and add an account.</li>
              <li>Scan this code, or type the key below.</li>
              <li>Type the 6-digit code the app shows.</li>
            </ol>
          </div>
          <CopyField label="Key for your authenticator app" value={setup.secret} />
          <label className="field">
            6-digit code
            <input
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <ErrorNote error={error} />
          <div className="row">
            <button className="primary">Turn on</button>
            <button type="button" onClick={() => setSetup(null)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <ErrorNote error={error} />
          <div>
            <button className={me.twoStep ? undefined : 'primary'} onClick={() => setAsking(true)}>
              {me.twoStep ? 'Turn off' : 'Set up two-step sign-in'}
            </button>
          </div>
        </>
      )}
      {asking ? (
        <PasswordConfirmDialog
          title={me.twoStep ? 'Turn off two-step sign-in?' : 'Set up two-step sign-in'}
          confirmLabel={me.twoStep ? 'Turn off' : 'Continue'}
          onConfirm={begin}
          onCancel={() => setAsking(false)}
          onError={(e) => {
            setAsking(false);
            setError(e);
          }}
        />
      ) : null}
    </section>
  );
}

export default function ConsoleAccount() {
  const { me } = useConsole();
  useEffect(() => {
    if (me.twoStepRequired) document.querySelector('[data-testid="console-two-step"]')?.scrollIntoView({ block: 'nearest' });
  }, [me.twoStepRequired]);
  return (
    <SuperAdminFrame title="My account" intro="Your sign-in to this Console. It is separate from any studio account.">
      <div className="stack">
        <section className="panel nx-card cs-me">
          <span className="cs-avatar big" aria-hidden="true">
            {me.name.trim()[0]?.toUpperCase()}
          </span>
          <div>
            <strong>{me.name}</strong>
            <div className="muted small">{me.email}</div>
            <div className="small">
              <span className="badge">{ROLE_LABEL[me.role]}</span>{' '}
              {me.role === 'CUSTOM' ? 'The parts an owner picked for you.' : ROLE_HINT[me.role]}
            </div>
          </div>
        </section>
        <div className="sa-grid">
          <TwoStep />
          <Password />
        </div>
      </div>
    </SuperAdminFrame>
  );
}
