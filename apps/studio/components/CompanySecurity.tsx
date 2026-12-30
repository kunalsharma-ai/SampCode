'use client';
/**
 * Security checks for a vendor company (ADR 0075), below the company form on the Companies page: they apply
 * to this vendor on every survey, unless the survey or the vendor on that survey has its own choice.
 */
import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { SecurityChecks, resolveLayers, type SecurityCatalog, type SecurityLayer } from './SecurityChecks';

interface CompanySecurityData extends SecurityCatalog {
  organization: SecurityLayer;
  layer: SecurityLayer;
}

export function CompanySecurity({ companyId, name }: { companyId: string; name: string }) {
  const me = useMe();
  const [data, setData] = useState<CompanySecurityData | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    void api<CompanySecurityData>(`/companies/${companyId}/security`).then(setData, setError);
  }, [companyId]);
  const inheritFrom = useMemo(() => (data ? resolveLayers(data, [['organization', data.organization]]) : undefined), [data]);
  return (
    <section className="panel stack" data-testid="company-security">
      <h2 style={{ margin: 0 }}>
        <ShieldCheck size={18} aria-hidden="true" /> Security checks for {name}
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        For this vendor on every survey. A survey, or this vendor on one survey, can still choose differently there. Inherit follows the
        organization defaults.
      </p>
      <ErrorNote error={error} />
      {data ? (
        <SecurityChecks
          catalog={data}
          layer={data.layer}
          inheritFrom={inheritFrom}
          mode="override"
          readOnly={me?.role === 'VIEWER'}
          testId="company-security-checks"
          onSave={async (layer) =>
            setData(await api<CompanySecurityData>(`/companies/${companyId}/security`, { method: 'PUT', body: layer }))
          }
        />
      ) : null}
    </section>
  );
}
