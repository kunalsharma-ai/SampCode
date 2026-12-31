'use client';
/**
 * Security checks of one survey (ADR 0075), in the survey's Vendors & redirects tab: for the whole survey
 * (all respondents, including the open link) or for one vendor on it. Saved choices are kept and win over
 * the vendor company and organization defaults. They apply only once the survey is published, to real
 * respondents; test links are never checked.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import { SecurityChecks, resolveLayers, type Effective, type SecurityCatalog, type SecurityLayer } from './SecurityChecks';

interface SurveySecurityData extends SecurityCatalog {
  organization: SecurityLayer;
  layer: SecurityLayer;
  effective: Effective;
  vendors: Array<{
    id: string;
    name: string;
    code: string;
    requireSignedEntry: boolean;
    company: { id: string; name: string; layer: SecurityLayer } | null;
    layer: SecurityLayer;
    effective: Effective;
  }>;
}

export function SurveySecurity({
  surveyId,
  published,
  readOnly: lockedOut = false,
  vendorScope,
}: {
  surveyId: string;
  published: boolean;
  readOnly?: boolean;
  /** Opened from a vendor card's security button (ADR 0086): show that vendor's checks on this survey. */
  vendorScope?: { vendorId: string; at: number } | null;
}) {
  const me = useMe();
  const readOnly = lockedOut || me?.role === 'VIEWER';
  const [data, setData] = useState<SurveySecurityData | null>(null);
  const [scope, setScope] = useState('survey');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<SurveySecurityData>(`/surveys/${surveyId}/security`));
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (vendorScope) setScope(vendorScope.vendorId);
  }, [vendorScope]);

  const vendor = data?.vendors.find((v) => v.id === scope) ?? null;
  const inheritFrom = useMemo(() => {
    if (!data) return undefined;
    if (!vendor) return resolveLayers(data, [['organization', data.organization]]);
    return resolveLayers(data, [
      ['survey', data.layer],
      ['company', vendor.company?.layer],
      ['organization', data.organization],
    ]);
  }, [data, vendor]);

  const overrides = (l: SecurityLayer) => Object.keys(l).length;

  return (
    <section className="panel stack" id="survey-security" data-testid="survey-security" style={{ marginTop: 16 }}>
      <h2 style={{ margin: 0 }}>
        <ShieldCheck size={18} aria-hidden="true" /> Security checks
        <InfoTip k="section.securityChecks" />
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        {published ? 'Checked for every new real respondent.' : 'These apply once the survey is published.'} Test links and previews are
        never checked. Defaults are in <Link href="/settings/security">Settings › Security checks</Link>; a vendor company&apos;s own
        choices are on the <Link href="/companies">Companies</Link> page.
      </p>
      <ErrorNote error={error} />
      {data ? (
        <>
          <label className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="small">Settings for</span>
            <select
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                void load();
              }}
              onFocus={() => void load()}
              data-testid="security-scope"
            >
              <option value="survey">Whole survey (all respondents){overrides(data.layer) ? ` · ${overrides(data.layer)} set` : ''}</option>
              {data.vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  Vendor: {v.name} ({v.code}){overrides(v.layer) ? ` · ${overrides(v.layer)} set` : ''}
                </option>
              ))}
            </select>
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            {vendor
              ? `Only for ${vendor.name} on this survey. Inherit follows this survey, then ${vendor.company ? `the company ${vendor.company.name}` : 'the vendor company'}, then the organization defaults.`
              : 'For every respondent of this survey. A vendor can still have its own choice; Inherit follows the vendor company and the organization defaults.'}
          </p>
          {vendor?.requireSignedEntry ? (
            <p className="small" style={{ margin: 0 }}>
              This vendor already requires signed links in its settings, so URL protection is always on for it.
            </p>
          ) : null}
          <SecurityChecks
            key={scope}
            catalog={data}
            layer={vendor ? vendor.layer : data.layer}
            inheritFrom={inheritFrom}
            mode="override"
            readOnly={readOnly}
            testId={vendor ? 'vendor-security-checks' : 'survey-security-checks'}
            onSave={async (layer) =>
              setData(
                await api<SurveySecurityData>(vendor ? `/vendors/${vendor.id}/security` : `/surveys/${surveyId}/security`, {
                  method: 'PUT',
                  body: layer,
                }),
              )
            }
          />
        </>
      ) : null}
    </section>
  );
}
