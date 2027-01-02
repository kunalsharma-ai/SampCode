'use client';
/** Signed in with a Sampledge account that has no SampCode account (ADR 0103). Nothing was created. */
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AuthBrand, AuthFrame } from '@/components/neon/AuthFrame';
import { useOidcOptions } from '@/components/neon/OidcButtons';

export default function NoAccess() {
  const oidc = useOidcOptions();
  return (
    <AuthFrame>
      <section className="panel stack nx-auth-card au-auth-card" data-testid="no-access">
        <AuthBrand />
        <div className="au-auth-card-head">
          <h1>You have no access to SampCode yet</h1>
          <p className="muted small">
            Your Sampledge account works, but it has no SampCode account. If your team uses SampCode, ask its administrator to invite you.
          </p>
        </div>
        {oidc?.registerUrl ? (
          <a className="au-auth-oidc-btn" href={oidc.registerUrl}>
            Get SampCode <ArrowRight size={17} aria-hidden />
          </a>
        ) : null}
        <p className="muted small" style={{ margin: 0 }}>
          Do you have a SampCode account with another email? Sign in with its password, then link your Sampledge account under My account.
        </p>
        <div className="au-auth-links">
          <Link href="/login" className="link">
            Back to sign in
          </Link>
          <a href="/api/auth/oidc/start?again=1" className="link">
            Use another Sampledge account
          </a>
        </div>
      </section>
    </AuthFrame>
  );
}
