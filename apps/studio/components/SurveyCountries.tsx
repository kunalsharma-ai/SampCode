'use client';
/**
 * Multi-country surveys (Kunal, 2026-12-26, ADR 0061), in the survey's "Vendors & redirects" tab.
 *
 * Add the countries the survey runs in and choose one survey link for all countries or a separate link
 * for each. Adding a country needs no redirect links of its own: each vendor's end links work in every
 * country. Per country, vendors are added from the survey's vendors or the company list, edited, given
 * their own end links for that country if needed, or removed from that country.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { countryOptions, vendorCompanyGaps } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { StatusTable, cleanMap, type Rules } from '@/components/RedirectRules';
import type { Vendor } from '@/components/VendorEditor';
import type { Company } from '@/lib/companies';

export type CountryLinkMode = 'COMMON' | 'PER_COUNTRY';
export interface SurveyCountry {
  code: string;
  name: string;
  target: number | null;
  vendorIds: string[];
  completes: number;
}
interface CountriesInfo {
  linkMode: CountryLinkMode;
  list: SurveyCountry[];
}

/** The vendor as PUT /api/vendors/:id takes it (unknown fields are ignored by the API). */
function vendorBody(v: Vendor, countryRedirects: Record<string, Rules>) {
  const { id: _id, secret: _secret, partnerSecretSet: _set, companyId: _company, ...rest } = v;
  return { ...rest, uidParam: v.uidParam || 'uid', countryRedirects };
}

export function SurveyCountries({
  surveyId,
  projectId,
  vendors,
  vendorCompanies,
  readOnly,
  onEditVendor,
  onVendorsChanged,
}: {
  surveyId: string;
  projectId: string;
  vendors: Vendor[];
  /** Vendor companies of the organization's list (Companies page). */
  vendorCompanies: Company[];
  readOnly: boolean;
  onEditVendor: (v: Vendor) => void;
  /** A vendor was added to the survey or changed here: reload the survey's vendors. */
  onVendorsChanged: () => Promise<void>;
}) {
  const confirm = useConfirm();
  const [info, setInfo] = useState<CountriesInfo | null>(null);
  const [pick, setPick] = useState('');
  const [error, setError] = useState<unknown>(null);
  const allCountries = useMemo(() => countryOptions(), []);

  const load = useCallback(async () => {
    try {
      setInfo(await api<CountriesInfo>(`/surveys/${surveyId}/countries`));
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);
  // Loads on open, and again when the survey's vendors change (a deleted vendor drops out of the lists).
  const vendorKey = vendors.map((v) => v.id).join(',');
  useEffect(() => {
    void load();
  }, [vendorKey, load]);

  const save = async (next: CountriesInfo) => {
    setError(null);
    try {
      setInfo(
        await api<CountriesInfo>(`/surveys/${surveyId}/countries`, {
          method: 'PUT',
          body: { linkMode: next.linkMode, list: next.list.map(({ code, target, vendorIds }) => ({ code, target, vendorIds })) },
        }),
      );
      return true;
    } catch (e) {
      setError(e);
      return false;
    }
  };
  /** The choice shows at once; it is put back if the save fails. */
  const setMode = async (linkMode: CountryLinkMode) => {
    if (!info) return;
    setInfo({ ...info, linkMode });
    if (!(await save({ ...info, linkMode }))) setInfo(info);
  };
  const updateCountry = (code: string, change: Partial<SurveyCountry>) =>
    info && save({ ...info, list: info.list.map((c) => (c.code === code ? { ...c, ...change } : c)) });

  if (!info) return <ErrorNote error={error} />;
  const used = new Set(info.list.map((c) => c.code));

  const addCountry = async () => {
    const c = allCountries.find((x) => x.code === pick);
    if (!c) return;
    // A new country starts with every vendor of the survey; remove the ones that do not send there.
    const country: SurveyCountry = { code: c.code, name: c.name, target: null, vendorIds: vendors.map((v) => v.id), completes: 0 };
    if (await save({ ...info, list: [...info.list, country] })) setPick('');
  };

  return (
    <section className="panel stack" data-testid="survey-countries" aria-label="Countries">
      <div className="row">
        <h2 style={{ margin: 0 }}>
          Countries
          <InfoTip k="section.countries" />
        </h2>
        <span className="muted small">
          {info.list.length
            ? `${info.list.length} ${info.list.length === 1 ? 'country' : 'countries'}`
            : 'No countries yet: add at least one before launching the survey.'}
        </span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Adding a country needs no special redirect links: each vendor&apos;s end links work in every country. Give a vendor different end
        links for one country only when that country needs them.
      </p>

      <fieldset className="row" style={{ gap: 16, flexWrap: 'wrap', border: 0, padding: 0, margin: 0 }} disabled={readOnly}>
        <legend className="small" style={{ fontWeight: 600, marginBottom: 4 }}>
          Survey links
        </legend>
        <label className="row" style={{ gap: 6 }}>
          <input
            type="radio"
            name={`country-link-mode-${surveyId}`}
            checked={info.linkMode === 'COMMON'}
            onChange={() => void setMode('COMMON')}
          />
          One common link for all countries
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input
            type="radio"
            name={`country-link-mode-${surveyId}`}
            checked={info.linkMode === 'PER_COUNTRY'}
            onChange={() => void setMode('PER_COUNTRY')}
          />
          A different link for each country
        </label>
      </fieldset>
      <span className="muted small" data-testid="country-link-mode-hint">
        {info.linkMode === 'COMMON'
          ? 'Every vendor keeps one link. The country comes from cc= on the link when the vendor adds it, or from where the respondent is.'
          : 'Each country gets its own survey link and vendor links with cc=<country>. Find them in the Share & manage tab, under Vendor links.'}
      </span>

      {!readOnly ? (
        <div className="row" style={{ gap: 6 }} data-testid="add-country">
          <select aria-label="Country to add" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a country…</option>
            {allCountries
              .filter((c) => !used.has(c.code))
              .map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code})
                </option>
              ))}
          </select>
          <button onClick={() => void addCountry()} disabled={!pick}>
            + Add country
          </button>
        </div>
      ) : null}

      {info.list.map((c) => (
        <CountryCard
          key={c.code}
          country={c}
          vendors={vendors}
          vendorCompanies={vendorCompanies}
          projectId={projectId}
          readOnly={readOnly}
          onEditVendor={onEditVendor}
          onError={setError}
          onChange={(change) => updateCountry(c.code, change)}
          onVendorsChanged={onVendorsChanged}
          onRemove={async () => {
            if (
              !(await confirm({
                title: `Remove ${c.name} from this survey?`,
                message: 'Respondents from this country are screened out from now on. Answers already collected are kept.',
                confirmLabel: 'Remove country',
                tone: 'danger',
              }))
            )
              return;
            await save({ ...info, list: info.list.filter((x) => x.code !== c.code) });
          }}
        />
      ))}
      <ErrorNote error={error} />
    </section>
  );
}

function CountryCard({
  country: c,
  vendors,
  vendorCompanies,
  projectId,
  readOnly,
  onEditVendor,
  onError,
  onChange,
  onVendorsChanged,
  onRemove,
}: {
  country: SurveyCountry;
  vendors: Vendor[];
  vendorCompanies: Company[];
  projectId: string;
  readOnly: boolean;
  onEditVendor: (v: Vendor) => void;
  onError: (e: unknown) => void;
  onChange: (change: Partial<SurveyCountry>) => Promise<boolean> | null;
  onVendorsChanged: () => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [target, setTarget] = useState(c.target ? String(c.target) : '');
  const [pick, setPick] = useState('');
  const [endLinksFor, setEndLinksFor] = useState<string | null>(null);
  const inCountry = vendors.filter((v) => c.vendorIds.includes(v.id));
  const others = vendors.filter((v) => !c.vendorIds.includes(v.id));
  // Vendors of the company list that this survey does not have yet: adding one adds it to the survey too.
  const onSurvey = new Set(vendors.map((v) => v.companyId).filter(Boolean));
  // Only vendors whose Companies-page details are complete can be added (Kunal, 2026-12-30).
  const fromList = vendorCompanies.filter(
    (co) => !onSurvey.has(co.id) && !vendors.some((v) => v.code === co.code) && vendorCompanyGaps(co).length === 0,
  );

  const saveTarget = () => {
    const n = target.trim() ? Math.floor(Number(target)) : null;
    if (n !== null && (!Number.isFinite(n) || n < 1)) return setTarget(c.target ? String(c.target) : '');
    if (n !== c.target) void onChange({ target: n });
  };

  const addVendor = async () => {
    if (!pick) return;
    let id = pick;
    if (pick.startsWith('company:')) {
      const co = vendorCompanies.find((x) => `company:${x.id}` === pick);
      if (!co) return;
      try {
        const created = await api<Vendor>(`/projects/${projectId}/vendors`, {
          body: {
            name: co.name,
            code: co.code ?? '',
            staticUrls: cleanMap(co.staticUrls ?? {}),
            statusWords: cleanMap(co.statusWords ?? {}),
            uidParam: co.uidParam || 'uid',
            companyId: co.id,
          },
        });
        id = created.id;
        await onVendorsChanged();
      } catch (e) {
        onError(e);
        return;
      }
    }
    if (await onChange({ vendorIds: [...c.vendorIds, id] })) setPick('');
  };

  return (
    <div className="panel stack" style={{ gap: 8 }} data-testid={`country-${c.code}`} aria-label={`Country ${c.name}`}>
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <strong>{c.name}</strong>
        <span className="mono muted">{c.code}</span>
        <label className="row small" style={{ gap: 6 }}>
          Target completes
          <input
            aria-label={`Target completes for ${c.name}`}
            inputMode="numeric"
            style={{ width: 90 }}
            placeholder="none"
            value={target}
            disabled={readOnly}
            onChange={(e) => setTarget(e.target.value.replace(/[^0-9]/g, ''))}
            onBlur={saveTarget}
            onKeyDown={(e) => e.key === 'Enter' && saveTarget()}
          />
        </label>
        <span className="small" data-testid={`country-completes-${c.code}`}>
          {c.completes}
          {c.target ? ` / ${c.target}` : ''} completes
        </span>
        <div style={{ flex: 1 }} />
        {!readOnly ? (
          <button className="link" onClick={() => void onRemove()}>
            Remove country
          </button>
        ) : null}
      </div>

      {inCountry.length ? (
        <table className="data">
          <tbody>
            {inCountry.map((v) => {
              const own = !!Object.keys(v.countryRedirects?.[c.code]?.urls ?? {}).length;
              return (
                <tr key={v.id}>
                  <td>
                    <strong>{v.name}</strong> <span className="mono muted">vid={v.code}</span>
                    {v.status === 'HOLD' || v.status === 'CLOSED' ? (
                      <span className={`badge ${v.status === 'HOLD' ? 'warn' : 'bad'}`}> {v.status === 'HOLD' ? 'Hold' : 'Closed'}</span>
                    ) : null}
                  </td>
                  <td className="small" data-testid={`end-links-${c.code}-${v.code}`}>
                    {own ? `Own end links for ${c.name}` : 'Same end links as all countries'}
                  </td>
                  <td>
                    <button
                      className="link"
                      onClick={() => setEndLinksFor(endLinksFor === v.id ? null : v.id)}
                      aria-expanded={endLinksFor === v.id}
                    >
                      End links
                    </button>{' '}
                    <button className="link" onClick={() => onEditVendor(v)}>
                      Edit vendor
                    </button>{' '}
                    {!readOnly ? (
                      <button
                        className="link"
                        aria-label={`Remove ${v.name} from ${c.name}`}
                        onClick={() => void onChange({ vendorIds: c.vendorIds.filter((x) => x !== v.id) })}
                      >
                        Remove
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          No vendor sends to {c.name} yet: only the open survey link and test links work here.
        </p>
      )}

      {endLinksFor && inCountry.find((v) => v.id === endLinksFor) ? (
        <CountryEndLinks
          key={endLinksFor}
          vendor={inCountry.find((v) => v.id === endLinksFor)!}
          country={c}
          readOnly={readOnly}
          onSaved={async () => {
            setEndLinksFor(null);
            await onVendorsChanged();
          }}
          onError={onError}
        />
      ) : null}

      {!readOnly ? (
        <div className="row" style={{ gap: 6 }}>
          <select aria-label={`Vendor to add to ${c.name}`} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Add a vendor to {c.name}…</option>
            {others.length ? (
              <optgroup label="Vendors of this survey">
                {others.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} (vid={v.code})
                  </option>
                ))}
              </optgroup>
            ) : null}
            {fromList.length ? (
              <optgroup label="Your vendors (Companies page)">
                {fromList.map((co) => (
                  <option key={co.id} value={`company:${co.id}`}>
                    {co.name} (vid={co.code})
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <button onClick={() => void addVendor()} disabled={!pick}>
            Add to {c.name}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** One vendor's end links in one country: the same as everywhere, or its own for this country. */
function CountryEndLinks({
  vendor,
  country,
  readOnly,
  onSaved,
  onError,
}: {
  vendor: Vendor;
  country: SurveyCountry;
  readOnly: boolean;
  onSaved: () => Promise<void>;
  onError: (e: unknown) => void;
}) {
  const existing = vendor.countryRedirects?.[country.code];
  const [own, setOwn] = useState(!!existing && (!!Object.keys(existing.urls ?? {}).length || !!Object.keys(existing.words ?? {}).length));
  const [rules, setRules] = useState<Rules>({ urls: existing?.urls ?? {}, words: existing?.words ?? {} });

  const save = async () => {
    const next = { ...(vendor.countryRedirects ?? {}) };
    const clean = { urls: cleanMap(rules.urls), words: cleanMap(rules.words) };
    if (own && (Object.keys(clean.urls).length || Object.keys(clean.words).length)) next[country.code] = clean;
    else delete next[country.code];
    try {
      await api(`/vendors/${vendor.id}`, { method: 'PUT', body: vendorBody(vendor, next) });
      await onSaved();
    } catch (e) {
      onError(e);
    }
  };

  const name = `end-links-mode-${vendor.id}-${country.code}`;
  return (
    <div className="stack" style={{ gap: 6 }} data-testid={`country-end-links-${country.code}-${vendor.code}`}>
      <strong className="small">
        {vendor.name}: end links in {country.name}
      </strong>
      <fieldset className="row" style={{ gap: 16, border: 0, padding: 0, margin: 0 }} disabled={readOnly}>
        <label className="row" style={{ gap: 6 }}>
          <input type="radio" name={name} checked={!own} onChange={() => setOwn(false)} />
          Same end links as all countries
        </label>
        <label className="row" style={{ gap: 6 }}>
          <input type="radio" name={name} checked={own} onChange={() => setOwn(true)} />
          Different end links for {country.name}
        </label>
      </fieldset>
      {own ? (
        <>
          <span className="muted small">
            Fill in only what differs in {country.name}; empty rows use the vendor&apos;s common end links.
          </span>
          <StatusTable label={country.code} rules={rules} onChange={setRules} urlPlaceholder="same as all countries" />
        </>
      ) : null}
      {!readOnly ? (
        <div className="row">
          <button onClick={() => void save()}>Save end links</button>
        </div>
      ) : null}
    </div>
  );
}
