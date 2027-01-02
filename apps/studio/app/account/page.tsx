'use client';
/**
 * My account (Kunal 2026-12-30): my details, my organization's plan (limits, this month's use, features), the
 * state of its subscription, and changing my password (signs out my other sessions, keeps this one).
 * Everything comes from GET /api/me/account; a value the server does not have shows as "Not available".
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { BadgeCheck, CalendarClock, Sparkles, UserRound } from 'lucide-react';
import { InfoTip } from '@/components/neon/InfoTip';

type SubscriptionState = 'active' | 'trial' | 'past_due' | 'expired' | 'cancelled' | 'suspended' | 'unpaid' | 'incomplete';

interface Account {
  profile: {
    name: string;
    email: string;
    role: 'ADMIN' | 'PROGRAMMER' | 'VIEWER' | 'INTERVIEWER';
    organization: string;
    projectScope: 'ALL' | 'ASSIGNED';
    memberSince: string;
    lastSignInAt: string | null;
    lastSignInMethod: 'password' | 'sso' | null;
    lastActiveAt: string | null;
    singleSignOn: boolean;
    accessStartsAt: string | null;
    accessExpiresAt: string | null;
  };
  plan: {
    code: string;
    name: string;
    limits: {
      seats: number | null;
      interviewers: number | null;
      liveSurveys: number | null;
      completesPerMonth: number | null;
      sso: boolean;
      scim: boolean;
    };
    usage: { seats: number; interviewers: number; liveSurveys: number; completesThisMonth: number };
    periodStart: string;
    features: Array<{ key: string; label: string; group: string }>;
    featuresTotal: number;
    mobileFeatures: number;
  };
  subscription: {
    state: SubscriptionState;
    source: 'stripe' | 'operator';
    endsAt: string | null;
    since: string | null;
    billingOnline: boolean;
    canManage: boolean;
  };
}

const NA = 'Not available';

const ROLE: Record<Account['profile']['role'], string> = {
  ADMIN: 'Administrator',
  PROGRAMMER: 'Programmer',
  VIEWER: 'Viewer',
  INTERVIEWER: 'Interviewer',
};

const STATE: Record<SubscriptionState, { label: string; tone: 'good' | 'warn' | 'bad'; note: string }> = {
  active: { label: 'Active', tone: 'good', note: 'Your subscription is active.' },
  trial: { label: 'Trial', tone: 'warn', note: 'Your organization is on a trial.' },
  past_due: {
    label: 'Past due',
    tone: 'warn',
    note: 'The last payment failed and is being retried. Update the payment method to keep the plan.',
  },
  unpaid: { label: 'Unpaid', tone: 'bad', note: 'Payments failed. Update the payment method to keep the plan.' },
  incomplete: { label: 'Waiting for payment', tone: 'warn', note: 'The first payment has not completed yet.' },
  expired: { label: 'Expired', tone: 'bad', note: 'The subscription has ended. Renew it to keep using SampCode.' },
  cancelled: { label: 'Cancelled', tone: 'bad', note: 'The subscription was cancelled.' },
  suspended: { label: 'Suspended', tone: 'bad', note: 'Your organization is suspended. Contact your SampCode operator.' },
};

const dateTime = (v: string | null) =>
  v ? new Date(v).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : NA;
const date = (v: string | null) =>
  v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : NA;

/** Whole days from now to `v` (negative when past). */
const daysUntil = (v: string) => Math.ceil((new Date(v).getTime() - Date.now()) / 86_400_000);

function Row({ label, children, testid }: { label: string; children: React.ReactNode; testid?: string }) {
  return (
    <div className="acct-row" data-testid={testid}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function ProfileCard({ p }: { p: Account['profile'] }) {
  const period = p.accessStartsAt || p.accessExpiresAt;
  return (
    <section className="panel stack acct-card" data-testid="account-profile">
      <h2>
        <UserRound size={18} aria-hidden="true" /> Your details
        <InfoTip k="section.profile" />
      </h2>
      <dl className="acct-list">
        <Row label="Name">{p.name}</Row>
        <Row label="Email">{p.email}</Row>
        <Row label="Role" testid="account-role">
          {ROLE[p.role]}
        </Row>
        <Row label="Organization">{p.organization}</Row>
        <Row label="Projects">{p.projectScope === 'ALL' ? 'All projects' : 'Only projects you are added to'}</Row>
        <Row label="Member since">{date(p.memberSince)}</Row>
        <Row label="Last sign-in" testid="account-last-sign-in">
          {dateTime(p.lastSignInAt)}
          {p.lastSignInMethod ? (
            <span className="muted small"> · {p.lastSignInMethod === 'sso' ? 'single sign-on' : 'password'}</span>
          ) : null}
        </Row>
        <Row label="Last active">{dateTime(p.lastActiveAt)}</Row>
        {period ? (
          <Row label="Access period" testid="account-access-period">
            {p.accessStartsAt ? `From ${date(p.accessStartsAt)}` : 'From now'}{' '}
            {p.accessExpiresAt ? `until ${date(p.accessExpiresAt)}` : '(no end date)'}
            {p.accessExpiresAt && daysUntil(p.accessExpiresAt) > 0 && daysUntil(p.accessExpiresAt) <= 14 ? (
              <span className="badge warn acct-inline-badge">{daysUntil(p.accessExpiresAt)} days left</span>
            ) : null}
          </Row>
        ) : null}
      </dl>
    </section>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="acct-usage">
      <div className="acct-usage-head">
        <span>{label}</span>
        <strong>
          {used.toLocaleString()}{' '}
          {max === null ? (
            <span className="muted small">of unlimited</span>
          ) : (
            <span className="muted small">of {max.toLocaleString()}</span>
          )}
        </strong>
      </div>
      {max !== null ? (
        <div
          className={`nx-meter${pct >= 90 ? ' acct-meter-full' : ''}`}
          role="progressbar"
          aria-label={label}
          aria-valuenow={pct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {max !== null && used > max ? <span className="plan-chip">{(used - max).toLocaleString()} over your plan's limit</span> : null}
    </div>
  );
}

function PlanCard({ plan }: { plan: Account['plan'] }) {
  const { limits, usage } = plan;
  return (
    <section className="panel stack acct-card" data-testid="account-plan">
      <h2>
        <Sparkles size={18} aria-hidden="true" /> Plan
        <InfoTip k="section.accountPlan" />
      </h2>
      <div className="acct-plan-name" data-testid="account-plan-name">
        SampCode {plan.name}
      </div>
      <Usage
        label={`Completes this month (since ${date(plan.periodStart)})`}
        used={usage.completesThisMonth}
        max={limits.completesPerMonth}
      />
      <Usage label="Team members" used={usage.seats} max={limits.seats} />
      <Usage label="Interviewers" used={usage.interviewers} max={limits.interviewers} />
      <Usage label="Live surveys at a time" used={usage.liveSurveys} max={limits.liveSurveys} />
      <div className="acct-chips">
        <span className={`badge${limits.sso ? ' good' : ''}`}>Single sign-on {limits.sso ? 'included' : 'not included'}</span>
        <span className={`badge${limits.scim ? ' good' : ''}`}>SCIM {limits.scim ? 'included' : 'not included'}</span>
      </div>
      <details className="acct-features" data-testid="account-features">
        <summary>
          Features: {plan.features.length} of {plan.featuresTotal} web features
          {plan.mobileFeatures ? `, ${plan.mobileFeatures} in the mobile app` : ''}
        </summary>
        {plan.features.length ? (
          <ul>
            {plan.features.map((f) => (
              <li key={f.key}>
                <BadgeCheck size={13} aria-hidden="true" /> {f.label}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No features are included.</p>
        )}
      </details>
    </section>
  );
}

function SubscriptionCard({ sub }: { sub: Account['subscription'] }) {
  const s = STATE[sub.state];
  const renews = sub.source === 'stripe' && (sub.state === 'active' || sub.state === 'trial');
  const left = sub.endsAt ? daysUntil(sub.endsAt) : null;
  const endLabel =
    sub.state === 'expired' || sub.state === 'cancelled'
      ? 'Ended'
      : renews
        ? 'Renews or ends on'
        : sub.state === 'trial'
          ? 'Trial ends'
          : 'Ends on';
  return (
    <section className="panel stack acct-card" data-testid="account-subscription">
      <h2>
        <CalendarClock size={18} aria-hidden="true" /> Subscription
        <InfoTip k="section.subscription" />
      </h2>
      <div>
        <span className={`badge ${s.tone} acct-state`} data-testid="account-subscription-state">
          {s.label}
        </span>
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {s.note}
      </p>
      <dl className="acct-list">
        {sub.state === 'suspended' ? (
          <Row label="Suspended since">{date(sub.since)}</Row>
        ) : (
          <Row label={endLabel} testid="account-subscription-end">
            {sub.endsAt ? date(sub.endsAt) : sub.source === 'operator' ? 'No end date' : NA}
            {left !== null && left > 0 && sub.state !== 'cancelled' ? <span className="muted small"> · {left} days left</span> : null}
          </Row>
        )}
        <Row label="Billing">
          {sub.source === 'stripe' ? 'Paid online (Stripe)' : sub.billingOnline ? 'Not paid online yet' : 'Set by your SampCode operator'}
        </Row>
      </dl>
      {sub.canManage ? (
        <Link href="/settings/plan" className="acct-link" data-testid="account-manage-plan">
          Manage plan
        </Link>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          To change the plan, ask an administrator of your organization.
        </p>
      )}
    </section>
  );
}

function ChangePassword() {
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', repeat: '' });
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (form.newPassword !== form.repeat) {
      setError(new Error('The new passwords do not match.'));
      return;
    }
    setBusy(true);
    try {
      await api('/auth/change-password', { body: { currentPassword: form.currentPassword, newPassword: form.newPassword } });
      setForm({ currentPassword: '', newPassword: '', repeat: '' });
      setDone(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel stack acct-card" onSubmit={submit} data-testid="change-password">
      <h2>
        Change password
        <InfoTip k="section.password" />
      </h2>
      <p className="small muted">Your other signed-in devices are signed out. This one stays signed in.</p>
      <label className="field">
        Current password
        <input type="password" required autoComplete="current-password" value={form.currentPassword} onChange={set('currentPassword')} />
      </label>
      <label className="field">
        New password (at least 10 characters)
        <input type="password" required minLength={10} autoComplete="new-password" value={form.newPassword} onChange={set('newPassword')} />
      </label>
      <label className="field">
        Repeat new password
        <input type="password" required minLength={10} autoComplete="new-password" value={form.repeat} onChange={set('repeat')} />
      </label>
      <ErrorNote error={error} />
      {done ? (
        <p className="small" role="status">
          Password changed.
        </p>
      ) : null}
      <button className="primary" disabled={busy}>
        {busy ? 'Please wait…' : 'Change password'}
      </button>
    </form>
  );
}

interface Linked {
  offered: boolean;
  linked: boolean;
  since: string | null;
  ownPassword: boolean;
}

/** Linking the one Sampledge account to this member, or taking it off again (ADR 0107). Hidden while that is not offered. */
function SampledgeAccount() {
  const [s, setS] = useState<Linked | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<Linked>('/auth/oidc/account').then(setS, () => undefined);
  useEffect(() => void load(), []);
  if (!s?.offered) return null;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (!s.linked) {
        window.location.href = (await api<{ url: string }>('/auth/oidc/connect', { body: { password } })).url;
        return;
      }
      await api('/auth/oidc/disconnect', { body: { password } });
      setPassword('');
      await load();
    } catch (err) {
      setError(err);
    }
    setBusy(false);
  };
  return (
    <form className="panel stack acct-card" onSubmit={submit} data-testid="sampledge-account">
      <h2>Sampledge account</h2>
      <p className="small muted" style={{ margin: 0 }}>
        {s.linked
          ? `Linked since ${date(s.since)}. It signs you in to SampCode without the SampCode password.`
          : 'Link it to sign in to SampCode with the same account as the Sampledge website. Your SampCode password keeps working.'}
      </p>
      {s.linked && !s.ownPassword ? (
        <p className="small" style={{ margin: 0 }}>
          To unlink it, first choose a SampCode password: sign out and use &ldquo;Forgot your password?&rdquo;.
        </p>
      ) : (
        <>
          <label className="field">
            SampCode password
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <ErrorNote error={error} />
          <button className={s.linked ? undefined : 'primary'} disabled={busy}>
            {busy ? 'Please wait…' : s.linked ? 'Unlink' : 'Link Sampledge account'}
          </button>
        </>
      )}
    </form>
  );
}

export default function AccountPage() {
  const me = useMe();
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    void api<Account>('/me/account').then(setAccount, setError);
  }, []);

  return (
    <Shell forViewers>
      <PageHeader icon={UserRound} tone={4} title="My account" help="page.account">
        {me ? (
          <>
            {me.name} · {me.email} · {me.role.toLowerCase()}
          </>
        ) : null}
      </PageHeader>
      <ErrorNote error={error} />
      <div className="acct-grid">
        {account ? (
          <>
            <ProfileCard p={account.profile} />
            <PlanCard plan={account.plan} />
            <SubscriptionCard sub={account.subscription} />
          </>
        ) : null}
        <ChangePassword />
        <SampledgeAccount />
      </div>
    </Shell>
  );
}
