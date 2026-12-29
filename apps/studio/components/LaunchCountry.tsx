'use client';
/**
 * Every survey is launched in at least one market (Kunal, 2026-12-28, ADR 0064). When a survey that was
 * never launched has no countries yet, the launch dialog asks for the first one here: the country, its
 * completes target, the vendors that send respondents there and whether each country gets its own link.
 * More countries are added later in Vendors & redirects › Countries.
 */
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Flag } from 'lucide-react';
import { countryOptions } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import type { CountryLinkMode } from '@/components/SurveyCountries';

export interface LaunchCountryValue {
  code: string;
  target: number | null;
  vendorIds: string[];
  linkMode: CountryLinkMode;
}

/** Whether the launch needs a country first: a survey that was never published and has no countries. */
export function useLaunchCountryNeeded(surveyId: string, published: boolean) {
  const [needed, setNeeded] = useState<boolean | null>(published ? false : null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    if (published) return;
    let gone = false;
    api<{ list: unknown[] }>(`/surveys/${surveyId}/countries`)
      .then((c) => !gone && setNeeded(c.list.length === 0))
      .catch((e) => {
        if (gone) return;
        setError(e);
        setNeeded(false); // The API still refuses the launch; its message shows then.
      });
    return () => {
      gone = true;
    };
  }, [surveyId, published]);
  return { needed, error };
}

/** Saves the first country of the survey. */
export async function saveLaunchCountry(surveyId: string, v: LaunchCountryValue) {
  await api(`/surveys/${surveyId}/countries`, {
    method: 'PUT',
    body: { linkMode: v.linkMode, list: [{ code: v.code, target: v.target, vendorIds: v.vendorIds }] },
  });
}

export function LaunchCountry({
  surveyId,
  projectId,
  value,
  onChange,
}: {
  surveyId: string;
  projectId?: string;
  value: LaunchCountryValue;
  onChange: Dispatch<SetStateAction<LaunchCountryValue>>;
}) {
  const countries = useMemo(() => countryOptions(), []);
  const [vendors, setVendors] = useState<Array<{ id: string; name: string; code: string }> | null>(null);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        const pid = projectId ?? (await api<{ projectId: string }>(`/surveys/${surveyId}`)).projectId;
        const list = await api<Array<{ id: string; name: string; code: string }>>(`/projects/${pid}/vendors`);
        if (gone) return;
        setVendors(list);
        // Every vendor of the survey sends to the first country unless unticked.
        onChange((cur) => ({ ...cur, vendorIds: list.map((v) => v.id) }));
      } catch (e) {
        if (!gone) setError(e);
      }
    })();
    return () => {
      gone = true;
    };
  }, [surveyId, projectId, onChange]);

  const toggle = (id: string) =>
    onChange((cur) => ({ ...cur, vendorIds: cur.vendorIds.includes(id) ? cur.vendorIds.filter((v) => v !== id) : [...cur.vendorIds, id] }));

  return (
    <fieldset className="panel stack sc-launch-country" data-testid="launch-country">
      <legend className="sc-launch-country-title">
        <Flag size={16} aria-hidden="true" /> Market <span className="small muted">(required to launch)</span>
      </legend>
      <p className="small muted" style={{ margin: 0 }}>
        Choose the country this survey runs in. Respondents from other countries are screened out. You can add more countries later in
        Vendors &amp; redirects › Countries.
      </p>
      <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label className="field">
          Country
          <select
            aria-label="Launch country"
            required
            value={value.code}
            onChange={(e) => onChange({ ...value, code: e.target.value })}
            data-testid="launch-country-select"
          >
            <option value="">Choose a country…</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Completes wanted (optional)
          <input
            type="number"
            min={1}
            step={1}
            style={{ width: 140 }}
            value={value.target ?? ''}
            onChange={(e) => {
              const n = Math.floor(Number(e.target.value));
              onChange({ ...value, target: e.target.value && n > 0 ? n : null });
            }}
            aria-label="Completes wanted in this country"
          />
        </label>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <span className="small" style={{ fontWeight: 600 }}>
          Vendors sending respondents to this country
        </span>
        {vendors === null ? (
          error ? null : (
            <span className="small muted">Loading vendors…</span>
          )
        ) : vendors.length === 0 ? (
          <span className="small muted" data-testid="launch-country-no-vendors">
            No vendors yet: the survey link works on its own. Vendors you add later join this country automatically.
          </span>
        ) : (
          <div className="row" style={{ flexWrap: 'wrap', gap: '4px 16px' }}>
            {vendors.map((v) => (
              <label key={v.id} className="check small">
                <input type="checkbox" checked={value.vendorIds.includes(v.id)} onChange={() => toggle(v.id)} />
                {v.name} <span className="muted mono">{v.code}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <div className="row small" style={{ flexWrap: 'wrap', gap: 16 }} role="radiogroup" aria-label="Survey links">
        <label className="check">
          <input
            type="radio"
            name={`launch-link-mode-${surveyId}`}
            checked={value.linkMode === 'COMMON'}
            onChange={() => onChange({ ...value, linkMode: 'COMMON' })}
          />
          One common link for all countries
        </label>
        <label className="check">
          <input
            type="radio"
            name={`launch-link-mode-${surveyId}`}
            checked={value.linkMode === 'PER_COUNTRY'}
            onChange={() => onChange({ ...value, linkMode: 'PER_COUNTRY' })}
          />
          A different link for each country
        </label>
      </div>
      <ErrorNote error={error} />
    </fieldset>
  );
}
