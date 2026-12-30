'use client';
/**
 * Settings > Security checks (ADR 0075): the organization's default for each security check at survey entry.
 * Vendor companies (Companies page), surveys and vendors on a survey (survey > Vendors & redirects) can
 * override each check; the most specific saved choice wins. Every change is in the audit log.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SettingsNav } from '@/components/SettingsNav';
import { SecurityChecks, type SecurityCatalog, type SecurityLayer } from '@/components/SecurityChecks';

type OrgSecurity = SecurityCatalog & { layer: SecurityLayer };

export default function SecuritySettingsPage() {
  const me = useMe();
  const [data, setData] = useState<OrgSecurity | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<OrgSecurity>('/organization/security'));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const crumbs = (
    <>
      <Link href="/">Projects</Link> / <Link href="/settings">Settings</Link>
    </>
  );
  const admin = me?.role === 'ADMIN';
  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={ShieldCheck} tone={3} eyebrow="Administration" title="Security checks" help="page.securityChecks">
        Defaults for every survey of the organization. A vendor company (on the <Link href="/companies">Companies</Link> page), a survey or
        one vendor on a survey (survey › Vendors &amp; redirects) can turn each check on or off for itself; the most specific saved choice
        wins. The checks apply only to real respondents once a survey is published, never to test links or previews. Every change is
        recorded in the <Link href="/settings/audit">audit log</Link>.
      </PageHeader>
      <SettingsNav />
      <ErrorNote error={error} />
      {data ? (
        <section className="panel stack" style={{ marginTop: 16 }} data-testid="org-security">
          <h2 style={{ margin: 0 }}>
            <ShieldCheck size={18} aria-hidden="true" /> Organization defaults
          </h2>
          <p className="muted small" style={{ margin: 0 }}>
            Order of precedence: vendor on a survey › survey › vendor company › these defaults.
            {admin ? null : ' Only administrators can change the defaults.'}
          </p>
          <SecurityChecks
            catalog={data}
            layer={data.layer}
            mode="defaults"
            readOnly={!admin}
            testId="org-security-checks"
            onSave={async (layer) => setData(await api<OrgSecurity>('/organization/security', { method: 'PUT', body: layer }))}
          />
        </section>
      ) : null}
    </Shell>
  );
}
