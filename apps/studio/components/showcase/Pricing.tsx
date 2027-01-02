/**
 * Pricing from the plan catalogue (GET /api/public/plan-catalogue), which the Master Samp Console and the super admin
 * change. Nothing is typed in here: no plan, no price. A plan without a price says "Contact sales". When the plans
 * cannot be read, the section says so and offers a conversation instead of showing made-up or old prices.
 */
import { Fragment } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Minus } from 'lucide-react';
import type { PublicPlan, PublicPlans } from '@/lib/showcase/seo';

const SALES = 'mailto:support@sampledge.com?subject=SampCode%20plans';
const PER = { month: 'per month', quarter: 'per quarter', year: 'per year' };

function money(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency, ...(amount % 1 ? {} : { maximumFractionDigits: 0 }) }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function pricesOf(p: PublicPlan, per: string): Array<{ amount: string; per: string; text?: boolean }> {
  if (p.priceText) return [{ amount: p.priceText, per: '', text: true }];
  if (!p.prices.length) return [{ amount: 'Contact sales', per: '', text: true }];
  return p.prices.map((x) =>
    x.amount
      ? { amount: money(x.amount, x.currency), per: [per && `per ${per}`, PER[x.every]].filter(Boolean).join(', ') }
      : { amount: 'Free', per: '' },
  );
}

const limit = (l: PublicPlan['limits'][number]) =>
  l.value === null ? 'Unlimited' : `${l.value.toLocaleString('en')}${l.unit ? ` ${l.unit}` : ''}`;

export function Pricing({ data }: { data: PublicPlans | null }) {
  const plans = data?.plans ?? [];
  if (!plans.length)
    return (
      <div className="sx-price-empty" data-reveal data-testid="sx-pricing-empty">
        <p>
          {data
            ? 'Plans are arranged with the Sampledge team for each organization. Tell us about your team and fieldwork volume.'
            : 'The plans cannot be shown right now. Please try again in a few minutes, or ask us for the current prices.'}
        </p>
        <a className="sx-btn sx-btn-primary" href={SALES}>
          Contact sales <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>
    );
  const features = plans[0]!.features;
  return (
    <>
      <div className={`sx-prices n${Math.min(plans.length, 4)}`} data-testid="sx-pricing">
        {plans.map((p, i) => {
          const included = p.features.filter((f) => f.included);
          const points = p.points.length ? p.points : included.slice(0, 6).map((f) => f.name);
          return (
            <article
              key={p.key}
              className={`sx-price${p.highlighted ? ' is-highlighted' : ''}`}
              data-reveal
              style={{ ['--i' as string]: i }}
              data-testid={`sx-plan-${p.key}`}
            >
              {p.highlighted ? <span className="sx-price-flag">Recommended</span> : null}
              <h3>{p.name}</h3>
              {p.text ? <p className="sx-price-desc">{p.text}</p> : null}
              {pricesOf(p, data!.per).map((x) => (
                <p key={x.amount + x.per} className={`sx-price-amount${x.text ? ' is-text' : ''}`}>
                  <strong>{x.amount}</strong>
                  {x.per ? <span>{x.per}</span> : null}
                </p>
              ))}
              <ul className="sx-price-limits">
                {p.limits.map((l) => (
                  <li key={l.name}>
                    {l.name}: <strong>{limit(l)}</strong>
                  </li>
                ))}
              </ul>
              <p className="sx-price-count">
                {included.length} of {p.features.length} features included
              </p>
              <ul className="sx-price-features">
                {points.map((f) => (
                  <li key={f}>
                    <Check size={14} aria-hidden="true" /> {f}
                  </li>
                ))}
              </ul>
              <div className="sx-price-cta">
                {p.prices.length ? (
                  <Link className="sx-btn sx-btn-primary" href="/login">
                    Get started
                  </Link>
                ) : (
                  <a className="sx-btn sx-btn-primary" href={SALES}>
                    Contact sales
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {features.length ? (
        <details className="sx-compare">
          <summary>Compare every feature</summary>
          <div className="sx-compare-scroll" tabIndex={0} role="region" aria-label="Features of every plan">
            <table>
              <thead>
                <tr>
                  <th scope="col">Feature</th>
                  {plans.map((p) => (
                    <th key={p.key} scope="col">
                      {p.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {features.map((f, row) => (
                  <Fragment key={`${f.group} ${f.name}`}>
                    {f.group && f.group !== features[row - 1]?.group ? (
                      <tr className="sx-compare-group">
                        <th scope="colgroup" colSpan={plans.length + 1}>
                          {f.group}
                        </th>
                      </tr>
                    ) : null}
                    <tr>
                      <th scope="row">{f.name}</th>
                      {plans.map((p) => (
                        <td key={p.key}>
                          {p.features[row]?.included ? (
                            <Check size={16} aria-label="Included" />
                          ) : (
                            <Minus size={16} aria-label="Not included" />
                          )}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
      <p className="sx-price-note">
        Prices are before tax. Upgrades and downgrades are made any time in Settings &gt; Plan &amp; billing; support is available to every
        plan through Support Assistance and support@sampledge.com.
      </p>
    </>
  );
}
