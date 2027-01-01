'use client';
/**
 * Multi-country surveys (Kunal, 2026-12-26, ADR 0061), in the survey's "Vendors & redirects" tab.
 *
 * One short line per country (ADR 0097): completes wanted, done, and the vendors that send there. A country is
 * added by typing its name; it starts with every vendor of the survey and needs no redirect links of its own.
 * A line unfolds to tick vendors on or off and, if needed, give one its own end links in that country. Whether
 * the survey has one link or a link per country is folded below the list.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { countryOptions, vendorCompanyGaps } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { StatusTable, cleanMap, type Rules } from '@/components/RedirectRules';
import type { Vendor } from '@/components/VendorEditor';
import { flagOf } from '@/components/VendorCards';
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
  onCountriesChanged,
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
  /** The countries were saved: the vendor cards show them too. */
  onCountriesChanged: () => void;
}) {
  const confirm = useConfirm();
  const [info, setInfo] = useState<CountriesInfo | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** What the person sees, for saves that follow each other quickly. */
  const latest = useRef<CountriesInfo | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: CountriesInfo) => {
    latest.current = next;
    setInfo(next);
  }, []);
  const load = useCallback(async () => {
    try {
      show(await api<CountriesInfo>(`/surveys/${surveyId}/countries`));
    } catch (e) {
      setError(e);
    }
  }, [surveyId, show]);
  // Loads on open, and again when the survey's vendors change (a deleted vendor drops out of the lists).
  const vendorKey = vendors.map((v) => v.id).join(',');
  useEffect(() => {
    void load();
  }, [vendorKey, load]);

  /** Shows the change at once and saves it after the saves before it; a failed save brings the saved list back. */
  const save = (change: (now: CountriesInfo) => CountriesInfo): Promise<boolean> => {
    if (!latest.current) return Promise.resolve(false);
    setError(null);
    const next = change(latest.current);
    show(next);
    const run = queue.current.then(async () => {
      try {
        const saved = await api<CountriesInfo>(`/surveys/${surveyId}/countries`, {
          method: 'PUT',
          body: { linkMode: next.linkMode, list: next.list.map(({ code, target, vendorIds }) => ({ code, target, vendorIds })) },
        });
        if (latest.current === next) show(saved);
        onCountriesChanged();
        return true;
      } catch (e) {
        await load();
        setError(e);
        return false;
      }
    });
    queue.current = run;
    return run;
  };
  const updateCountry = (code: string, change: Partial<SurveyCountry>) =>
    save((now) => ({ ...now, list: now.list.map((c) => (c.code === code ? { ...c, ...change } : c)) }));

  if (!info) return <ErrorNote error={error} />;
  const done = info.list.reduce((t, c) => t + c.completes, 0);
  const wanted = info.list.reduce((t, c) => t + (c.target ?? 0), 0);

  // A new country starts with every vendor of the survey; remove the ones that do not send there.
  const addCountry = (c: { code: string; name: string }) =>
    save((now) =>
      now.list.some((x) => x.code === c.code)
        ? now
        : { ...now, list: [...now.list, { code: c.code, name: c.name, target: null, vendorIds: vendors.map((v) => v.id), completes: 0 }] },
    );

  return (
    <section className="panel stack" data-testid="survey-countries" aria-label="Countries">
      <div className="sc-cc-top">
        <h2 style={{ margin: 0 }}>
          Countries
          <InfoTip k="section.countries" />
        </h2>
        <span className="muted small" data-testid="countries-summary">
          {info.list.length
            ? `${info.list.length} ${info.list.length === 1 ? 'country' : 'countries'} · ${done}${wanted ? ` of ${wanted}` : ''} completes`
            : 'Add at least one country before launching the survey.'}
        </span>
        {!readOnly ? <AddCountry used={info.list.map((c) => c.code)} onAdd={(c) => void addCountry(c)} /> : null}
      </div>

      {info.list.length ? (
        <div className="sc-cc-list">
          <div className="sc-cc-row sc-cc-labels" aria-hidden="true">
            <span>Country</span>
            <span>Completes wanted</span>
            <span>Done</span>
            <span>Vendors</span>
            <span />
          </div>
          {info.list.map((c) => (
            <CountryRow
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
                await save((now) => ({ ...now, list: now.list.filter((x) => x.code !== c.code) }));
              }}
            />
          ))}
        </div>
      ) : null}

      {info.list.length ? (
        <details className="sc-cc-links">
          <summary>
            Survey links: <strong>{info.linkMode === 'COMMON' ? 'one link for all countries' : 'a link for each country'}</strong>
          </summary>
          <fieldset className="row" style={{ gap: 16, flexWrap: 'wrap', border: 0, padding: 0, margin: '8px 0 4px' }} disabled={readOnly}>
            <legend className="sr-only">Survey links</legend>
            {(
              [
                ['COMMON', 'One common link for all countries'],
                ['PER_COUNTRY', 'A different link for each country'],
              ] as const
            ).map(([mode, label]) => (
              <label key={mode} className="row" style={{ gap: 6 }}>
                <input
                  type="radio"
                  name={`country-link-mode-${surveyId}`}
                  checked={info.linkMode === mode}
                  onChange={() => void save((now) => ({ ...now, linkMode: mode }))}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <span className="muted small" data-testid="country-link-mode-hint">
            {info.linkMode === 'COMMON'
              ? 'Every vendor keeps one link. The country comes from cc= on the link when the vendor adds it, or from where the respondent is.'
              : 'Each country gets its own survey link and vendor links with cc=<country>. Find them in the Share & manage tab, under Vendor links.'}
          </span>
        </details>
      ) : null}
      <ErrorNote error={error} />
    </section>
  );
}

/** Type a name or code and press Enter or click: the country is added at once, and typing goes on with the next. */
function AddCountry({ used, onAdd }: { used: string[]; onAdd: (c: { code: string; name: string }) => void }) {
  const all = useMemo(() => countryOptions(), []);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const listId = useId();
  const q = text.trim().toLowerCase();
  const matches = useMemo(() => {
    const free = all.filter((c) => !used.includes(c.code));
    if (!q) return free;
    const rank = (c: { code: string; name: string }) => {
      const name = c.name.toLowerCase();
      if (c.code.toLowerCase() === q) return 0;
      return name.startsWith(q) ? 1 : name.includes(q) ? 2 : 3;
    };
    return free
      .map((c) => [rank(c), c] as const)
      .filter(([r]) => r < 3)
      .sort((a, b) => a[0] - b[0])
      .map(([, c]) => c);
  }, [all, used, q]);
  const active = Math.min(at, matches.length - 1);
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const add = (c: { code: string; name: string } | undefined) => {
    if (!c) return;
    onAdd(c);
    setText('');
    setAt(0);
    // Out of the way, so the new line is seen; typing opens it again for the next country.
    setOpen(false);
  };
  return (
    <div className="sc-cc-add" data-testid="add-country">
      <Plus size={16} aria-hidden="true" />
      <input
        role="combobox"
        aria-label="Country to add"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches.length ? `${listId}-${active}` : undefined}
        placeholder="Add a country: type its name"
        autoComplete="off"
        value={text}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setAt(Math.max(0, Math.min(matches.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
          } else if (e.key === 'Enter' && open) {
            e.preventDefault();
            add(matches[active]);
          } else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {open ? (
        <ul id={listId} role="listbox" aria-label="Countries to add" className="sc-cc-options" onMouseDown={(e) => e.preventDefault()}>
          {matches.map((c, i) => (
            <li key={c.code} id={`${listId}-${i}`} role="option" aria-selected={i === active} onClick={() => add(c)}>
              <span aria-hidden="true">{flagOf(c.code)}</span> {c.name} <span className="mono muted small">{c.code}</span>
            </li>
          ))}
          {matches.length ? null : <li className="muted">No country found</li>}
        </ul>
      ) : null}
    </div>
  );
}

function CountryRow({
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
  onChange: (change: Partial<SurveyCountry>) => Promise<boolean>;
  onVendorsChanged: () => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const [target, setTarget] = useState(c.target ? String(c.target) : '');
  const [open, setOpen] = useState(false);
  const inCountry = vendors.filter((v) => c.vendorIds.includes(v.id));
  const pct = c.target ? Math.min(100, Math.round((c.completes / c.target) * 100)) : null;

  const saveTarget = () => {
    const n = target.trim() ? Math.floor(Number(target)) : null;
    if (n !== null && (!Number.isFinite(n) || n < 1)) return setTarget(c.target ? String(c.target) : '');
    if (n !== c.target) void onChange({ target: n });
  };
  const vendorText = !inCountry.length
    ? 'No vendor yet'
    : inCountry.length <= 2
      ? inCountry.map((v) => v.name).join(', ')
      : inCountry.length === vendors.length
        ? `All ${vendors.length} vendors`
        : `${inCountry.length} of ${vendors.length} vendors`;

  return (
    <div className="sc-cc-item" role="group" data-testid={`country-${c.code}`} aria-label={`Country ${c.name}`}>
      <div className="sc-cc-row">
        <span className="sc-cc-name">
          <span aria-hidden="true">{flagOf(c.code)}</span>
          <strong>{c.name}</strong>
          <span className="mono muted small">{c.code}</span>
        </span>
        <input
          className="sc-cc-target"
          aria-label={`Target completes for ${c.name}`}
          inputMode="numeric"
          placeholder="No target"
          value={target}
          disabled={readOnly}
          onChange={(e) => setTarget(e.target.value.replace(/[^0-9]/g, '').slice(0, 7))}
          onBlur={saveTarget}
          onKeyDown={(e) => e.key === 'Enter' && saveTarget()}
        />
        <span className="sc-cc-done small">
          <span data-testid={`country-completes-${c.code}`}>
            {c.completes}
            {c.target ? ` / ${c.target}` : ''} {c.completes === 1 && !c.target ? 'complete' : 'completes'}
          </span>
          {pct != null ? (
            <span className="sc-vcard-bar sc-vcard-bar-sm" aria-hidden="true">
              <span style={{ width: `${pct}%` }} />
            </span>
          ) : null}
        </span>
        <button
          className={`sc-cc-vendors${inCountry.length ? '' : ' sc-cc-none'}`}
          aria-expanded={open}
          aria-label={`Vendors in ${c.name}: ${vendorText}`}
          onClick={() => setOpen(!open)}
        >
          <span>{vendorText}</span>
          {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        {readOnly ? (
          <span />
        ) : (
          <button className="icon sc-cc-remove" aria-label={`Remove ${c.name}`} title={`Remove ${c.name}`} onClick={() => void onRemove()}>
            <Trash2 size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      {open ? (
        <CountryVendors
          country={c}
          vendors={vendors}
          inCountry={inCountry}
          vendorCompanies={vendorCompanies}
          projectId={projectId}
          readOnly={readOnly}
          onEditVendor={onEditVendor}
          onError={onError}
          onChange={onChange}
          onVendorsChanged={onVendorsChanged}
        />
      ) : null}
    </div>
  );
}

/** The vendors that send to one country: a tick per vendor of the survey, and its end links there. */
function CountryVendors({
  country: c,
  vendors,
  inCountry,
  vendorCompanies,
  projectId,
  readOnly,
  onEditVendor,
  onError,
  onChange,
  onVendorsChanged,
}: {
  country: SurveyCountry;
  vendors: Vendor[];
  inCountry: Vendor[];
  vendorCompanies: Company[];
  projectId: string;
  readOnly: boolean;
  onEditVendor: (v: Vendor) => void;
  onError: (e: unknown) => void;
  onChange: (change: Partial<SurveyCountry>) => Promise<boolean>;
  onVendorsChanged: () => Promise<void>;
}) {
  const [endLinksFor, setEndLinksFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Vendors of the company list that this survey does not have yet: adding one adds it to the survey too.
  const onSurvey = new Set(vendors.map((v) => v.companyId).filter(Boolean));
  // Only vendors whose Companies-page details are complete can be added (Kunal, 2026-12-30).
  const fromList = vendorCompanies.filter(
    (co) => !onSurvey.has(co.id) && !vendors.some((v) => v.code === co.code) && vendorCompanyGaps(co).length === 0,
  );

  const addCompany = async (companyId: string) => {
    const co = vendorCompanies.find((x) => x.id === companyId);
    if (!co) return;
    setAdding(true);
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
      await onChange({ vendorIds: [...c.vendorIds, created.id] });
      await onVendorsChanged();
    } catch (e) {
      onError(e);
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="sc-cc-panel" data-testid={`country-vendors-${c.code}`}>
      {inCountry.length ? null : (
        <p className="muted small" style={{ margin: 0 }}>
          No vendor sends to {c.name} yet: only the open survey link and test links work here.
        </p>
      )}
      {vendors.map((v) => {
        const on = c.vendorIds.includes(v.id);
        const own = !!Object.keys(v.countryRedirects?.[c.code]?.urls ?? {}).length;
        return (
          <div key={v.id} className="sc-cc-vendor" data-testid={`country-vendor-${c.code}-${v.code}`}>
            <label>
              <input
                type="checkbox"
                aria-label={`${v.name} sends to ${c.name}`}
                checked={on}
                disabled={readOnly}
                onChange={() => void onChange({ vendorIds: on ? c.vendorIds.filter((x) => x !== v.id) : [...c.vendorIds, v.id] })}
              />
              <strong>{v.name}</strong> <span className="mono muted small">vid={v.code}</span>
              {v.status === 'HOLD' || v.status === 'CLOSED' ? (
                <span className={`badge ${v.status === 'HOLD' ? 'warn' : 'bad'}`}>{v.status === 'HOLD' ? 'Hold' : 'Closed'}</span>
              ) : null}
            </label>
            {on ? (
              <span className="sc-cc-vendor-tools small">
                <span className="muted" data-testid={`end-links-${c.code}-${v.code}`}>
                  {own ? `Own end links for ${c.name}` : 'Same end links as all countries'}
                </span>
                <button
                  className="link"
                  onClick={() => setEndLinksFor(endLinksFor === v.id ? null : v.id)}
                  aria-expanded={endLinksFor === v.id}
                >
                  End links
                </button>
                <button className="link" onClick={() => onEditVendor(v)}>
                  Edit vendor
                </button>
              </span>
            ) : null}
            {on && endLinksFor === v.id ? (
              <div className="sc-cc-ends">
                <CountryEndLinks
                  vendor={v}
                  country={c}
                  readOnly={readOnly}
                  onSaved={async () => {
                    setEndLinksFor(null);
                    await onVendorsChanged();
                  }}
                  onError={onError}
                />
              </div>
            ) : null}
          </div>
        );
      })}
      {!readOnly && fromList.length ? (
        <select
          className="sc-cc-more"
          aria-label={`Another vendor for ${c.name}`}
          value=""
          disabled={adding}
          onChange={(e) => void addCompany(e.target.value)}
        >
          <option value="">{adding ? 'Adding…' : '+ Another vendor from your list…'}</option>
          {fromList.map((co) => (
            <option key={co.id} value={co.id}>
              {co.name} (vid={co.code})
            </option>
          ))}
        </select>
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
