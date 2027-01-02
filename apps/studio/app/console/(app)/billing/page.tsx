'use client';
/** Console: who pays online through Stripe, and plan changes clients asked for. Amounts stay in Stripe. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CreditCard, Hourglass } from 'lucide-react';
import { ErrorNote } from '@/components/Shell';
import { SuperAdminFrame, fmtDate, fmtTime } from '@/components/super-admin/SuperAdminFrame';
import { consoleApi, useCan } from '@/lib/console';

interface Billing {
  stripeOn: boolean;
  online: Array<{ id: string; name: string; planName: string; status: string | null; periodEnd: string | null; ended: boolean }>;
  requests: Array<{ id: string; name: string; planName: string; wants: string; at: string; by: string | null }>;
}

export default function ConsoleBilling() {
  const can = useCan();
  const [data, setData] = useState<Billing | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => void consoleApi<Billing>('/billing').then(setData, setError), []);
  const client = (c: { id: string; name: string }) =>
    can('clients.view') ? <Link href={`/console/organizations/${c.id}`}>{c.name}</Link> : c.name;
  return (
    <SuperAdminFrame title="Billing" intro="Clients who pay online, and plan changes clients asked for.">
      <ErrorNote error={error} />
      {data ? (
        <div className="stack">
          <section className="panel nx-card stack" data-testid="plan-requests">
            <div className="nx-card-head">
              <h2>
                <Hourglass size={18} aria-hidden="true" /> Plan changes clients asked for
              </h2>
              <span className="muted small">Open the organization to change its plan.</span>
            </div>
            {data.requests.length ? (
              <div className="scroll-x">
                <table className="data small">
                  <thead>
                    <tr>
                      <th>Organization</th>
                      <th>Now</th>
                      <th>Wants</th>
                      <th>Asked by</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.requests.map((r) => (
                      <tr key={r.id}>
                        <td>{client(r)}</td>
                        <td>{r.planName}</td>
                        <td>
                          <span className="badge good">{r.wants}</span>
                        </td>
                        <td>{r.by ?? 'A former member'}</td>
                        <td>{fmtTime(r.at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No client is waiting for a plan change.</p>
            )}
          </section>
          <section className="panel nx-card stack" data-testid="online-clients">
            <div className="nx-card-head">
              <h2>
                <CreditCard size={18} aria-hidden="true" /> Paying online
              </h2>
              <span className={data.stripeOn ? 'badge good' : 'badge'}>{data.stripeOn ? 'Stripe is on' : 'Stripe is not set up'}</span>
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Stripe sets the plan of these clients, so the Console does not change it. Amounts and invoices are in Stripe.
            </p>
            {data.online.length ? (
              <div className="scroll-x">
                <table className="data small">
                  <thead>
                    <tr>
                      <th>Organization</th>
                      <th>Plan</th>
                      <th>Stripe says</th>
                      <th>Paid until</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.online.map((o) => (
                      <tr key={o.id}>
                        <td>{client(o)}</td>
                        <td>{o.planName}</td>
                        <td>
                          <span
                            className={o.ended ? 'badge' : o.status === 'active' || o.status === 'trialing' ? 'badge good' : 'badge warn'}
                          >
                            {o.status?.replace(/_/g, ' ') ?? 'unknown'}
                          </span>
                        </td>
                        <td>{fmtDate(o.periodEnd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">No client has paid online yet.</p>
            )}
          </section>
        </div>
      ) : error ? null : (
        <div className="nx-skeleton" style={{ height: 240 }} />
      )}
    </SuperAdminFrame>
  );
}
