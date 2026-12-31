'use client';
/**
 * Settings > Plan & billing (Kunal 2026-12-30): the current plan, every plan side by side, how much of each
 * limit the organization has used so far, upgrade / downgrade, and a row of invoices for the current plan with
 * a PDF download each. Moved out of Settings > Organization (the old "Plan" and "Billing" panels).
 *
 * Changes go through Stripe when online billing is on and the plan has a Stripe price; otherwise the change is
 * sent to the super admin as a request. A downgrade that the current usage does not fit is refused until the
 * usage is below the smaller plan's limits. Card details and Stripe keys never reach this page.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowRight,
  ArrowUpCircle,
  Check,
  CreditCard,
  Download,
  FileText,
  Gauge,
  Info,
  Minus,
  Sparkles,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { InfoTip } from '@/components/neon/InfoTip';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { SettingsNav } from '@/components/SettingsNav';

interface Limits {
  seats: number | null;
  interviewers: number | null;
  liveSurveys: number | null;
  completesPerMonth: number | null;
  sso: boolean;
  scim: boolean;
}

interface Issue {
  limit: keyof Limits;
  used: number;
  allowed: number | null;
  message: string;
}

interface PlanRow {
  code: string;
  name: string;
  description: string;
  priceCents: number;
  currency: string;
  interval: string;
  limits: Limits;
  webFeatures: number;
  mobileFeatures: number;
  current: boolean;
  direction: 'current' | 'upgrade' | 'downgrade';
  changeBy: 'stripe_checkout' | 'stripe_update' | 'stripe_portal' | 'request' | null;
  blockers: Issue[];
  warnings: Issue[];
}

interface Overview {
  current: PlanRow;
  plans: PlanRow[];
  usage: {
    seats: number;
    interviewers: number;
    liveSurveys: number;
    completesThisMonth: number;
    clicksThisMonth: number;
    surveys: number;
    projects: number;
  };
  periodStart: string;
  billing: {
    enabled: boolean;
    status: string | null;
    periodEnd: string | null;
    hasSubscription: boolean;
    paying: boolean;
    canManage: boolean;
  };
  subscription: { status: string; endsAt: string | null };
  request: { plan: string; requestedAt: string; requestedByName: string | null } | null;
}

interface Invoice {
  id: string;
  number: string | null;
  status: string | null;
  date: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  total: number;
  amountPaid: number;
  currency: string;
  plan: string | null;
  description: string | null;
  pdfUrl: string | null;
  hostedUrl: string | null;
}

type ChangeResult =
  { result: 'checkout' | 'portal'; url: string } | { result: 'changed'; plan: string } | { result: 'requested'; request: { plan: string } };

const STRIPE_STATUS: Record<string, string> = {
  active: 'Active',
  trialing: 'Trial',
  past_due: 'Payment failed: Stripe is retrying. Update the payment method to keep the plan.',
  canceled: 'Cancelled',
  unpaid: 'Unpaid',
  incomplete: 'Waiting for the first payment',
  incomplete_expired: 'The first payment did not complete',
};

const OPERATOR_STATUS: Record<string, string> = {
  active: 'Active',
  trialing: 'Trial',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

const date = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—');

function money(cents: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

/** The price as the super admin set it in the console (display only; Stripe shows the real price before paying). */
function price(p: PlanRow) {
  if (p.priceCents > 0) return `${money(p.priceCents, p.currency)} / ${p.interval}`;
  return p.code === 'free' ? 'Free' : 'Price on request';
}

const num = (n: number | null) => (n === null ? 'Unlimited' : n.toLocaleString());

const ROWS: Array<{ key: keyof Limits; label: string; usage?: keyof Overview['usage'] }> = [
  { key: 'seats', label: 'Team members', usage: 'seats' },
  { key: 'interviewers', label: 'Interviewers', usage: 'interviewers' },
  { key: 'liveSurveys', label: 'Live surveys at a time', usage: 'liveSurveys' },
  { key: 'completesPerMonth', label: 'Completes a month', usage: 'completesThisMonth' },
  { key: 'sso', label: 'Single sign-on' },
  { key: 'scim', label: 'SCIM provisioning' },
];

function Meter({ label, used, limit, testid, note }: { label: string; used: number; limit: number | null; testid: string; note?: string }) {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  return (
    <div className="acct-usage" data-testid={testid}>
      <div className="acct-usage-head">
        <span>{label}</span>
        <strong>
          {used.toLocaleString()} {limit === null ? <span className="muted">of unlimited</span> : `of ${limit.toLocaleString()}`}
        </strong>
      </div>
      {limit !== null ? (
        <div className={`bar${pct >= 80 ? ' near' : ''}`} role="progressbar" aria-label={label} aria-valuenow={Math.round(pct)}>
          <div style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {limit !== null && used > limit ? (
        <span className="plan-chip" data-testid={`${testid}-over`}>
          {(used - limit).toLocaleString()} over your plan's limit
        </span>
      ) : null}
      {note ? <span className="muted small">{note}</span> : null}
    </div>
  );
}

/** Where to go to bring a limit down, so a blocked downgrade says what to do next. */
const FIX_LINK: Partial<Record<keyof Limits, { href: string; label: string }>> = {
  seats: { href: '/settings/users', label: 'Manage team members' },
  interviewers: { href: '/settings/users', label: 'Manage interviewers' },
  liveSurveys: { href: '/surveys?status=LIVE', label: 'See live surveys' },
};

/**
 * Kunal 2026-12-31: a downgrade the usage does not fit used to show plain red text, which read like a coding
 * error. It is a normal situation, so it is a calm notice card: what is over, by how much, and a link to fix it.
 * Red stays for real errors only.
 */
function PlanBlockers({ plan }: { plan: PlanRow }) {
  return (
    <div className="plan-notice" role="note" data-testid={`plan-blocked-${plan.code}`}>
      <div className="plan-notice-head">
        <Info size={15} aria-hidden="true" /> Not available yet
      </div>
      <ul>
        {plan.blockers.map((b) => {
          const fix = FIX_LINK[b.limit];
          return (
            <li key={b.limit}>
              <span>{b.message}</span>
              {fix ? (
                <Link href={fix.href} className="plan-notice-link">
                  {fix.label} <ArrowRight size={13} aria-hidden="true" />
                </Link>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function PlanBillingPage() {
  const me = useMe();
  const confirm = useConfirm();
  const [o, setO] = useState<Overview | null>(null);
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [invoiceError, setInvoiceError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [returned] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('billing')));

  const load = useCallback(async () => {
    try {
      setO(await api<Overview>('/billing/overview'));
    } catch (e) {
      setError(e);
    }
  }, []);
  const loadInvoices = useCallback(async () => {
    try {
      setInvoices((await api<{ invoices: Invoice[] }>('/billing/invoices')).invoices);
    } catch (e) {
      setInvoiceError(e);
      setInvoices([]);
    }
  }, []);
  useEffect(() => {
    void load();
    void loadInvoices();
  }, [load, loadInvoices]);

  const change = async (p: PlanRow) => {
    if (!o) return;
    const up = p.direction === 'upgrade';
    const how =
      p.changeBy === 'stripe_checkout'
        ? 'You will go to Stripe to pay; the plan changes as soon as Stripe confirms the payment.'
        : p.changeBy === 'stripe_update'
          ? 'Your subscription changes now. Stripe charges or credits the difference for the rest of this billing period on the next invoice.'
          : p.changeBy === 'stripe_portal'
            ? 'You will go to the Stripe billing portal to cancel the paid subscription; the plan moves at the end of the paid period.'
            : 'This plan cannot be bought online here, so your request goes to your SampCode operator, who changes the plan for you.';
    const ok = await confirm({
      title: `${up ? 'Upgrade' : 'Downgrade'} to ${p.name}?`,
      message: (
        <div className="stack" style={{ gap: 8 }}>
          <span>{how}</span>
          {p.warnings.length ? (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }} data-testid="plan-change-warnings">
              {p.warnings.map((w) => (
                <li key={w.limit}>{w.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ),
      confirmLabel: p.changeBy === 'request' ? 'Send request' : up ? 'Upgrade' : 'Downgrade',
      tone: up ? 'default' : 'danger',
    });
    if (!ok) return;
    setBusy(p.code);
    setError(null);
    setNotice(null);
    try {
      const r = await api<ChangeResult>('/billing/change', { method: 'POST', body: { plan: p.code } });
      if (r.result === 'checkout' || r.result === 'portal') {
        window.location.assign(r.url);
        return;
      }
      setNotice(
        r.result === 'changed'
          ? `Your plan is now ${p.name}.`
          : `Request sent: your SampCode operator will move you to ${p.name}. You can withdraw it until then.`,
      );
      await load();
      if (r.result === 'changed') await loadInvoices();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async () => {
    setBusy('withdraw');
    setError(null);
    try {
      await api('/billing/change', { method: 'DELETE' });
      setNotice('Request withdrawn.');
      await load();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  const portal = async () => {
    setBusy('portal');
    setError(null);
    try {
      const { url } = await api<{ url: string }>('/billing/portal', { method: 'POST' });
      window.location.assign(url);
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  };

  const crumbs = (
    <>
      <Link href="/">Projects</Link> / <Link href="/settings">Settings</Link>
    </>
  );
  const month = o ? new Date(o.periodStart).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
  const requested = o?.request ? o.plans.find((p) => p.code === o.request!.plan) : null;
  const admin = me?.role === 'ADMIN';

  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={CreditCard} tone={2} title="Plan & billing" help="page.planBilling">
        Your current plan, how much of it you have used, every plan side by side to upgrade or downgrade, and the invoices of your current
        plan.
      </PageHeader>
      <SettingsNav />
      {me && !admin ? <p className="muted">Only administrators can see and change the plan.</p> : null}
      {returned === 'success' ? (
        <p className="ok-text small" role="status">
          Thank you. Your plan changes as soon as Stripe confirms the payment, usually within a minute.
        </p>
      ) : returned === 'cancelled' ? (
        <p className="muted small" role="status">
          Checkout was cancelled; nothing was charged.
        </p>
      ) : null}
      {notice ? (
        <p className="ok-text small" role="status" data-testid="plan-notice">
          {notice}
        </p>
      ) : null}
      <ErrorNote error={error} />

      {o ? (
        <div className="stack" style={{ gap: 16, marginTop: 16 }}>
          {o.request && requested ? (
            <div
              className="panel row"
              data-testid="plan-request"
              style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}
            >
              <span>
                <strong>Plan change requested:</strong> {requested.name}, asked {date(o.request.requestedAt)}
                {o.request.requestedByName ? ` by ${o.request.requestedByName}` : ''}. Your SampCode operator will change the plan.
              </span>
              <button disabled={!!busy} onClick={() => void withdraw()}>
                {busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw request'}
              </button>
            </div>
          ) : null}

          <div className="plan-top">
            <section className="panel stack acct-card" data-testid="plan-current">
              <h2>
                <Sparkles size={18} aria-hidden="true" /> Current plan
                <InfoTip k="section.plan" />
              </h2>
              <div className="acct-plan-name" data-testid="plan-current-name">
                {o.current.name}
              </div>
              <div className="small">{price(o.current)}</div>
              {o.current.description ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {o.current.description}
                </p>
              ) : null}
              <dl className="acct-list">
                <div className="acct-row">
                  <dt>Status</dt>
                  <dd data-testid="plan-status">
                    {o.billing.enabled && o.billing.hasSubscription
                      ? (STRIPE_STATUS[o.billing.status ?? ''] ?? o.billing.status ?? '—')
                      : (OPERATOR_STATUS[o.subscription.status] ?? o.subscription.status)}
                  </dd>
                </div>
                <div className="acct-row">
                  <dt>{o.billing.paying ? 'Renews' : 'Ends'}</dt>
                  <dd>
                    {o.billing.enabled && o.billing.hasSubscription
                      ? date(o.billing.periodEnd)
                      : o.subscription.endsAt
                        ? date(o.subscription.endsAt)
                        : 'No end date'}
                  </dd>
                </div>
                <div className="acct-row">
                  <dt>Billing</dt>
                  <dd>
                    {o.billing.paying
                      ? 'Paid online (Stripe)'
                      : o.billing.enabled
                        ? 'Online billing available'
                        : 'Set by your SampCode operator'}
                  </dd>
                </div>
              </dl>
              {o.billing.canManage ? (
                <div>
                  <button disabled={!!busy} onClick={() => void portal()} data-testid="plan-portal">
                    {busy === 'portal' ? 'Opening Stripe…' : 'Payment method and billing details'}
                  </button>
                </div>
              ) : null}
            </section>

            <section className="panel stack acct-card" data-testid="plan-usage-now">
              <h2>
                <Gauge size={18} aria-hidden="true" /> Usage so far
              </h2>
              <Meter testid="use-seats" label="Team members" used={o.usage.seats} limit={o.current.limits.seats} />
              <Meter testid="use-interviewers" label="Interviewers" used={o.usage.interviewers} limit={o.current.limits.interviewers} />
              <Meter testid="use-live" label="Live surveys" used={o.usage.liveSurveys} limit={o.current.limits.liveSurveys} />
              <Meter
                testid="use-completes"
                label={`Completes in ${month}`}
                used={o.usage.completesThisMonth}
                limit={o.current.limits.completesPerMonth}
                note="When they are used, new respondents see surveys as closed until next month; people already in a survey can finish."
              />
              <div className="plan-counters" data-testid="use-counters">
                <div>
                  <strong>{o.usage.clicksThisMonth.toLocaleString()}</strong>
                  <span className="muted small">Clicks in {month}</span>
                </div>
                <div>
                  <strong>{o.usage.surveys.toLocaleString()}</strong>
                  <span className="muted small">Surveys</span>
                </div>
                <div>
                  <strong>{o.usage.projects.toLocaleString()}</strong>
                  <span className="muted small">Projects</span>
                </div>
              </div>
              <p className="muted small" style={{ margin: 0 }}>
                Clicks, surveys and projects have no limit on any plan; they are shown for reference.
              </p>
            </section>
          </div>

          <section className="panel stack" data-testid="plan-compare">
            <h2 style={{ margin: 0 }}>Compare plans</h2>
            <p className="muted small" style={{ margin: 0 }}>
              {o.billing.enabled
                ? 'Plans with an online price change through Stripe; others are sent to your SampCode operator as a request.'
                : 'Online billing is not turned on, so a change is sent to your SampCode operator as a request.'}{' '}
              A downgrade needs your current usage to fit the smaller plan.
            </p>
            <div className="plan-compare-wrap">
              <table className="data plan-compare">
                <thead>
                  <tr>
                    <th scope="col">Plan</th>
                    {o.plans.map((p) => (
                      <th key={p.code} scope="col" className={p.current ? 'is-current' : undefined} data-testid={`plan-col-${p.code}`}>
                        <div className="plan-col-head">
                          <span>{p.name}</span>
                          {p.current ? <span className="badge good">Current</span> : null}
                        </div>
                        <div className="muted small" style={{ fontWeight: 400 }}>
                          {price(p)}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((r) => (
                    <tr key={r.key}>
                      <th scope="row">{r.label}</th>
                      {o.plans.map((p) => {
                        const v = p.limits[r.key];
                        const issue = p.blockers.find((b) => b.limit === r.key) ?? p.warnings.find((w) => w.limit === r.key);
                        return (
                          <td key={p.code} className={`${p.current ? 'is-current' : ''}${issue ? ' is-over' : ''}`}>
                            {typeof v === 'boolean' ? (
                              v ? (
                                <Check size={16} aria-label="Included" />
                              ) : (
                                <Minus size={16} aria-label="Not included" className="muted" />
                              )
                            ) : (
                              num(v)
                            )}
                            {issue ? (
                              <div>
                                <span className="plan-chip" title={issue.message}>
                                  {r.usage ? `You have ${o.usage[r.usage].toLocaleString()}` : 'You use it now'}
                                </span>
                              </div>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <th scope="row">Features (web / mobile app)</th>
                    {o.plans.map((p) => (
                      <td key={p.code} className={p.current ? 'is-current' : undefined}>
                        {p.webFeatures} / {p.mobileFeatures}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row" />
                    {o.plans.map((p) => (
                      <td key={p.code} className={p.current ? 'is-current' : undefined}>
                        {p.current ? (
                          <span className="muted small">Your plan</span>
                        ) : (
                          <div className="stack" style={{ gap: 6 }}>
                            <button
                              className={p.direction === 'upgrade' ? 'primary' : undefined}
                              disabled={!!busy || !admin || p.blockers.length > 0 || o.request?.plan === p.code}
                              onClick={() => void change(p)}
                              data-testid={`plan-change-${p.code}`}
                            >
                              {p.direction === 'upgrade' ? (
                                <ArrowUpCircle size={15} aria-hidden="true" />
                              ) : (
                                <ArrowDownCircle size={15} aria-hidden="true" />
                              )}
                              {busy === p.code
                                ? 'Working…'
                                : o.request?.plan === p.code
                                  ? 'Requested'
                                  : `${p.direction === 'upgrade' ? 'Upgrade' : 'Downgrade'}${p.changeBy === 'request' ? ' (request)' : ''}`}
                            </button>
                            {p.blockers.length ? <PlanBlockers plan={p} /> : null}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel stack" data-testid="plan-invoices">
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileText size={18} aria-hidden="true" /> Invoices for your current plan
            </h2>
            <ErrorNote error={invoiceError} />
            {invoices === null ? (
              <p className="muted small">Loading invoices…</p>
            ) : invoices.length ? (
              <div className="plan-compare-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Invoice</th>
                      <th scope="col">Period</th>
                      <th scope="col">Plan</th>
                      <th scope="col" className="num">
                        Amount
                      </th>
                      <th scope="col">Status</th>
                      <th scope="col">Download</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((i) => (
                      <tr key={i.id} data-testid="invoice-row">
                        <td>{date(i.date)}</td>
                        <td>{i.number ?? i.id}</td>
                        <td>
                          {date(i.periodStart)} – {date(i.periodEnd)}
                        </td>
                        <td>{i.plan ?? i.description ?? '—'}</td>
                        <td className="num">{money(i.total, i.currency)}</td>
                        <td>
                          <span className={`badge ${i.status === 'paid' ? 'good' : i.status === 'open' ? 'warn' : ''}`}>
                            {i.status ?? '—'}
                          </span>
                        </td>
                        <td>
                          {i.pdfUrl ? (
                            <a
                              className="btn"
                              href={i.pdfUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              data-testid="invoice-download"
                            >
                              <Download size={14} aria-hidden="true" /> PDF
                            </a>
                          ) : i.hostedUrl ? (
                            <a href={i.hostedUrl} target="_blank" rel="noopener noreferrer">
                              View
                            </a>
                          ) : (
                            <span className="muted small">Not ready</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small" style={{ margin: 0 }} data-testid="invoices-empty">
                {o.billing.enabled
                  ? 'No invoices yet. Invoices appear here after the first online payment.'
                  : 'No invoices yet. Online billing is not turned on for this SampCode installation, so invoices for your plan come from your SampCode operator.'}
              </p>
            )}
          </section>
        </div>
      ) : null}
    </Shell>
  );
}
