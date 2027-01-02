/**
 * Pricing from the plan catalogue (GET /api/public/plans; the super admin edits plans in Super admin > Plans).
 * Nothing is hardcoded: no plan, no price. A plan with no public price (0) says "Contact sales". When the plans
 * cannot be read, the section offers a conversation with sales instead of showing made-up tiers.
 */
import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import type { PublicPlan, PublicPlans } from '@/lib/showcase/seo';

const SALES = 'mailto:support@sampledge.com?subject=SampCode%20plans';

function price(p: PublicPlan): { amount: string; per: string; text?: boolean } {
  // The built-in free plan costs nothing; any other plan without a public price is agreed with sales.
  if (!p.priceCents) return p.code === 'free' ? { amount: 'Free', per: '' } : { amount: 'Contact sales', per: '', text: true };
  let amount: string;
  try {
    amount = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: p.currency || 'USD',
      maximumFractionDigits: p.priceCents % 100 ? 2 : 0,
    }).format(p.priceCents / 100);
  } catch {
    amount = `${(p.priceCents / 100).toFixed(2)} ${p.currency}`;
  }
  return { amount, per: p.interval ? `per ${p.interval}` : '' };
}

const limit = (n: number | null, word: string) => (n === null ? `Unlimited ${word}` : `${n.toLocaleString('en')} ${word}`);

export function Pricing({ data }: { data: PublicPlans | null }) {
  const plans = data?.plans ?? [];
  if (!plans.length)
    return (
      <div className="sx-price-empty" data-reveal>
        <p>Plans are arranged with the Sampledge team for each organization. Tell us about your team and fieldwork volume.</p>
        <a className="sx-btn sx-btn-primary" href={SALES}>
          Contact sales <ArrowRight size={17} aria-hidden="true" />
        </a>
      </div>
    );
  return (
    <>
      <div className={`sx-prices n${Math.min(plans.length, 4)}`} data-testid="sx-pricing">
        {plans.map((p, i) => {
          const pr = price(p);
          return (
            <article key={p.code} className="sx-price" data-reveal style={{ ['--i' as string]: i }}>
              <h3>{p.name}</h3>
              {p.description ? <p className="sx-price-desc">{p.description}</p> : null}
              <p className={`sx-price-amount${pr.text ? ' is-text' : ''}`}>
                <strong>{pr.amount}</strong>
                {pr.per ? <span>{pr.per}</span> : null}
              </p>
              <ul className="sx-price-limits">
                <li>{limit(p.limits.seats, 'team seats')}</li>
                <li>{limit(p.limits.interviewers, 'interviewers')}</li>
                <li>{limit(p.limits.liveSurveys, 'live surveys')}</li>
                <li>{limit(p.limits.completesPerMonth, 'completes a month')}</li>
                {p.limits.sso ? <li>Single sign-on{p.limits.scim ? ' and SCIM' : ''}</li> : null}
              </ul>
              <p className="sx-price-count">
                {p.features.length} of {data?.totalFeatures ?? p.features.length} modules included
              </p>
              <ul className="sx-price-features">
                {p.features.slice(0, 6).map((f) => (
                  <li key={f}>
                    <Check size={14} aria-hidden="true" /> {f}
                  </li>
                ))}
              </ul>
              <div className="sx-price-cta">
                {p.priceCents || p.code === 'free' ? (
                  <Link className={`sx-btn sx-btn-primary`} href="/login">
                    Get started
                  </Link>
                ) : (
                  <a className={`sx-btn sx-btn-primary`} href={SALES}>
                    Contact sales
                  </a>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <p className="sx-price-note">
        Prices and limits come from the live plan catalogue. Upgrades and downgrades are made any time in Settings &gt; Plan &amp; billing;
        support is available to every plan through Support Assistance and support@sampledge.com.
      </p>
    </>
  );
}
