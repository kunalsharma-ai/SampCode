'use client';
/**
 * Security checks of one survey (ADR 0075), in the survey's own Security checks tab (after Analysis, Kunal
 * 2026-12-31). The checks are set once for the whole survey and apply to every respondent (open link and every
 * vendor). A vendor on the survey can override single checks, for example turn one off for just that vendor.
 * Precedence is unchanged: vendor on this survey > survey > vendor company > organization defaults.
 * Saved choices are kept. They apply only once the survey is published, to real respondents; test links are
 * never checked.
 */
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Building2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from './Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import {
  SecurityChecks,
  resolveLayers,
  type Effective,
  type SecurityCatalog,
  type SecurityKey,
  type SecurityLayer,
} from './SecurityChecks';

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
  /** The vendor whose override is open below the list, or null. */
  const [editing, setEditing] = useState<string | null>(null);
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

  // ADR 0086: a vendor card's shield opens this tab with that vendor's override open.
  useEffect(() => {
    if (!vendorScope) return;
    setEditing(vendorScope.vendorId);
    const t = setTimeout(() => document.querySelector('[data-testid="vendor-security-editor"]')?.scrollIntoView({ block: 'center' }), 400);
    return () => clearTimeout(t);
  }, [vendorScope]);

  const vendor = data?.vendors.find((v) => v.id === editing) ?? null;
  const surveyInherit = useMemo(() => (data ? resolveLayers(data, [['organization', data.organization]]) : undefined), [data]);
  const vendorInherit = useMemo(
    () =>
      data && vendor
        ? resolveLayers(data, [
            ['survey', data.layer],
            ['company', vendor.company?.layer],
            ['organization', data.organization],
          ])
        : undefined,
    [data, vendor],
  );

  const label = (k: SecurityKey) => data?.checks.find((c) => c.key === k)?.label ?? k;
  /** The checks where a vendor's respondents get something other than the whole survey. */
  const differences = (v: SurveySecurityData['vendors'][number]) =>
    data ? data.checks.filter((c) => v.effective[c.key]?.on !== data.effective[c.key]?.on).map((c) => c.key) : [];
  const onCount = data ? data.checks.filter((c) => data.effective[c.key]?.on).length : 0;

  return (
    <div className="stack" id="survey-security" data-testid="survey-security">
      <section className="panel stack">
        <h2 style={{ margin: 0 }}>
          <ShieldCheck size={18} aria-hidden="true" /> Whole survey
          <InfoTip k="section.securityChecks" />
        </h2>
        <p className="muted small" style={{ margin: 0 }}>
          {published ? 'Checked for every new real respondent of this survey' : 'These apply once the survey is published'}, from the open
          link and from every vendor. A vendor can override single checks below. Test links and previews are never checked. Defaults are in{' '}
          <Link href="/settings/security">Settings › Security checks</Link>; a vendor company&apos;s own choices are on the{' '}
          <Link href="/companies">Companies</Link> page.
        </p>
        <ErrorNote error={error} />
        {data ? (
          <>
            <p className="small" style={{ margin: 0 }} data-testid="survey-security-summary">
              {onCount} of {data.checks.length} checks on for all respondents.
            </p>
            <SecurityChecks
              catalog={data}
              layer={data.layer}
              inheritFrom={surveyInherit}
              mode="override"
              readOnly={readOnly}
              testId="survey-security-checks"
              onSave={async (layer) =>
                setData(await api<SurveySecurityData>(`/surveys/${surveyId}/security`, { method: 'PUT', body: layer }))
              }
            />
          </>
        ) : null}
      </section>

      {data ? (
        <section className="panel stack" data-testid="vendor-security">
          <h2 style={{ margin: 0 }}>
            <Building2 size={18} aria-hidden="true" /> Vendor overrides
            <InfoTip k="section.vendorSecurity" />
          </h2>
          <p className="muted small" style={{ margin: 0 }}>
            Each vendor follows the whole survey unless you override a check for it here. Its company&apos;s choices on the Companies page
            come next, then the organization defaults.
          </p>
          {data.vendors.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }} data-testid="vendor-security-empty">
              No vendors on this survey yet. Add them in Vendors &amp; redirects; until then the whole survey settings apply to everyone.
            </p>
          ) : (
            <table className="table sec-vendor-list" data-testid="vendor-security-list">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Overrides</th>
                  <th>Different from whole survey</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.vendors.map((v) => {
                  const set = Object.keys(v.layer) as SecurityKey[];
                  const diff = differences(v);
                  return (
                    <tr key={v.id} data-testid={`vendor-security-${v.code}`} aria-selected={editing === v.id}>
                      <td>
                        <strong>{v.name}</strong> <span className="muted small">({v.code})</span>
                        {v.company ? <div className="muted small">{v.company.name}</div> : null}
                      </td>
                      <td className="small" data-testid={`vendor-security-${v.code}-set`}>
                        {set.length ? (
                          set.map((k) => `${label(k)} ${v.layer[k] ? 'On' : 'Off'}`).join(' · ')
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                      <td className="small" data-testid={`vendor-security-${v.code}-diff`}>
                        {diff.length ? (
                          diff.map((k) => `${label(k)} ${v.effective[k]?.on ? 'On' : 'Off'}`).join(' · ')
                        ) : (
                          <span className="muted">Same as whole survey</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(editing === v.id ? null : v.id);
                            void load();
                          }}
                          data-testid={`vendor-security-${v.code}-edit`}
                        >
                          {editing === v.id ? 'Close' : readOnly ? 'View' : set.length ? 'Edit override' : 'Override'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {vendor ? (
            <div className="stack sec-vendor-editor" data-testid="vendor-security-editor">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0 }}>
                  {vendor.name} ({vendor.code}) on this survey
                </h3>
                <button type="button" className="sec-close" aria-label="Close vendor override" onClick={() => setEditing(null)}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
              <p className="muted small" style={{ margin: 0 }}>
                Only for {vendor.name}. Inherit follows the whole survey, then{' '}
                {vendor.company ? `the company ${vendor.company.name}` : 'the vendor company'}, then the organization defaults.
              </p>
              {vendor.requireSignedEntry ? (
                <p className="small" style={{ margin: 0 }}>
                  This vendor already requires signed links in its settings, so URL protection is always on for it.
                </p>
              ) : null}
              <SecurityChecks
                key={vendor.id}
                catalog={data}
                layer={vendor.layer}
                inheritFrom={vendorInherit}
                mode="override"
                readOnly={readOnly}
                testId="vendor-security-checks"
                onSave={async (layer) =>
                  setData(await api<SurveySecurityData>(`/vendors/${vendor.id}/security`, { method: 'PUT', body: layer }))
                }
              />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
