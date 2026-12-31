'use client';
/**
 * Security checks at survey entry (ADR 0075). One list, used at every level:
 *  - Settings > Security checks: the organization's defaults (On / Off).
 *  - Companies: a vendor company, for that vendor on every survey (Inherit / On / Off).
 *  - A survey's own Security checks tab: the whole survey, and overrides per vendor on it (Inherit / On / Off).
 * The most specific saved choice wins: vendor on this survey > survey > vendor company > organization.
 * The checks run only for real respondents of a published survey, never for test links or previews.
 * A check whose setup is missing (IPinfo for TOR detection and Geolocation) is greyed out and cannot be
 * turned on until the setup is done; one saved On before the setup was removed shows as inactive.
 */
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  ClipboardCheck,
  Clock,
  Cookie,
  Copy,
  Eye,
  Fingerprint,
  Globe,
  LocateFixed,
  Lock,
  ScanFace,
  Server,
  ShieldCheck,
  UserSearch,
  type LucideIcon,
} from 'lucide-react';
import { ErrorNote } from './Shell';

export type SecurityKey =
  | 'gate'
  | 'prescreening'
  | 'urlProtection'
  | 'geolocation'
  | 'fingerprinting'
  | 'captcha'
  | 'duplicates'
  | 'browserLanguage'
  | 'timezone'
  | 'tor'
  | 'cookies'
  | 'eyeTracking'
  | 'faceCoding';
export type SecurityLayer = Partial<Record<SecurityKey, boolean>>;
export type SecurityLevel = 'vendor' | 'survey' | 'company' | 'organization' | 'default';
export type Effective = Record<SecurityKey, { on: boolean; from: SecurityLevel; wanted?: boolean; unavailable?: string }>;

export interface SecurityCatalog {
  checks: Array<{ key: SecurityKey; label: string; summary: string }>;
  levels: Record<SecurityLevel, string>;
  /** IPinfo is set up in Settings > Integrations (TOR detection and location lookups need it). */
  ipinfo: boolean;
  /** Checks that cannot be used yet because their setup is missing, with the reason. */
  unavailable?: Partial<Record<SecurityKey, string>>;
  /** Where that setup is done. */
  setupLink?: { href: string; label: string };
  /** Where each check's setup is done, when it differs (camera checks: the plan). */
  setupLinks?: Partial<Record<SecurityKey, { href: string; label: string }>>;
}

const ICONS: Record<SecurityKey, LucideIcon> = {
  gate: ClipboardCheck,
  prescreening: UserSearch,
  urlProtection: Lock,
  geolocation: LocateFixed,
  fingerprinting: Fingerprint,
  captcha: Ban,
  duplicates: Copy,
  browserLanguage: Globe,
  timezone: Clock,
  tor: Server,
  cookies: Cookie,
  eyeTracking: Eye,
  faceCoding: ScanFace,
};

/** The checks that use the respondent's webcam (consent first, ADR 0086). */
const CAMERA_CHECKS: SecurityKey[] = ['eyeTracking', 'faceCoding'];

type Choice = 'inherit' | 'on' | 'off';
const choiceOf = (layer: SecurityLayer, k: SecurityKey): Choice => (layer[k] === undefined ? 'inherit' : layer[k] ? 'on' : 'off');

export function SecurityChecks({
  catalog,
  layer,
  inheritFrom,
  mode,
  readOnly,
  onSave,
  testId = 'security-checks',
}: {
  catalog: SecurityCatalog;
  layer: SecurityLayer;
  /** What "Inherit" falls back to, per check: the levels below this one (shown next to Inherit). */
  inheritFrom?: Effective;
  /** defaults: the organization (On / Off); override: every other level (Inherit / On / Off). */
  mode: 'defaults' | 'override';
  readOnly?: boolean;
  onSave: (layer: SecurityLayer) => Promise<void>;
  testId?: string;
}) {
  const [draft, setDraft] = useState<SecurityLayer>(layer);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setDraft(layer);
  }, [layer]);
  const dirty = useMemo(() => catalog.checks.some((c) => draft[c.key] !== layer[c.key]), [catalog, draft, layer]);

  const set = (k: SecurityKey, c: Choice) => {
    setSaved(false);
    setDraft((d) => {
      const next = { ...d };
      if (c === 'inherit') delete next[k];
      else next[k] = c === 'on';
      return next;
    });
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(draft);
      setSaved(true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  /** What "Inherit" gives for a check: the levels below this one. */
  const inherited = (k: SecurityKey) => (mode === 'defaults' ? null : (inheritFrom?.[k] ?? null));
  const choices: Choice[] = mode === 'defaults' ? ['on', 'off'] : ['inherit', 'on', 'off'];
  const label: Record<Choice, string> = { inherit: 'Inherit', on: 'On', off: 'Off' };

  return (
    <div className="stack sec-checks" data-testid={testId}>
      <ul className="sec-grid" role="list">
        {catalog.checks.map((c) => {
          const Icon = ICONS[c.key] ?? ShieldCheck;
          const value = mode === 'defaults' ? (draft[c.key] ? 'on' : 'off') : choiceOf(draft, c.key);
          const applied = inherited(c.key);
          const why = catalog.unavailable?.[c.key];
          const link = catalog.setupLinks?.[c.key] ??
            catalog.setupLink ?? { href: '/settings/integrations', label: 'Settings > Integrations' };
          const camera = CAMERA_CHECKS.includes(c.key);
          const plan = link.href === '/settings/plan';
          // Saved On (here, or below when this level inherits) while the setup is missing: kept, but not run.
          const inactive = !!why && (value === 'on' || (value === 'inherit' && !!applied?.wanted));
          return (
            <li
              key={c.key}
              className={`sec-row${why ? ' sec-unavailable' : ''}`}
              data-testid={`security-${c.key}`}
              data-unavailable={why ? 'true' : undefined}
            >
              <div className="sec-label">
                <Icon size={18} aria-hidden="true" className={`sec-icon sec-icon-${c.key}`} />
                <div>
                  <strong>
                    {c.label}
                    {camera ? (
                      <span className="sec-badge sec-badge-camera" data-testid={`security-${c.key}-camera`}>
                        Camera · experimental
                      </span>
                    ) : null}
                    {why ? (
                      <span className="sec-badge" data-testid={`security-${c.key}-setup-needed`}>
                        {inactive ? 'Inactive' : plan ? 'Not in plan' : 'Setup needed'}
                      </span>
                    ) : null}
                  </strong>
                  <p className="muted small" style={{ margin: 0 }}>
                    {c.summary}
                  </p>
                  {camera ? (
                    <p className="muted small" style={{ margin: 0 }} data-testid={`security-${c.key}-consent-note`}>
                      Respondents are asked first. Anyone who says no, or whose camera cannot be used, leaves the survey politely as a
                      security reject. Nothing is kept for them.
                    </p>
                  ) : null}
                  {why ? (
                    <p className="warn-text small" style={{ margin: 0 }} data-testid={`security-${c.key}-why`}>
                      {inactive ? 'Saved as On, but it does not run until the setup is done. ' : 'Turned off until the setup is done. '}
                      {why}{' '}
                      <Link href={link.href}>
                        {plan ? 'See' : 'Set it up in'} {link.label}
                      </Link>
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="sec-control">
                <div className="segmented" role="radiogroup" aria-label={c.label}>
                  {choices.map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      role="radio"
                      aria-checked={value === ch}
                      disabled={readOnly || busy || (!!why && ch === 'on')}
                      title={why && ch === 'on' ? why : undefined}
                      onClick={() => (mode === 'defaults' ? set(c.key, ch === 'on' ? 'on' : 'off') : set(c.key, ch))}
                    >
                      {label[ch]}
                    </button>
                  ))}
                </div>
                {applied && value === 'inherit' ? (
                  <span className={`small ${applied.on ? 'ok-text' : 'muted'}`} data-testid={`security-${c.key}-now`}>
                    {applied.on ? 'On' : applied.wanted && why ? 'On (inactive)' : 'Off'} · from{' '}
                    {catalog.levels[applied.from] ?? applied.from}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <ErrorNote error={error} />
      {readOnly ? null : (
        <div className="row" style={{ gap: 10, alignItems: 'center' }}>
          <button type="button" className="primary" disabled={busy || !dirty} onClick={() => void save()} data-testid={`${testId}-save`}>
            {busy ? 'Saving…' : 'Save security checks'}
          </button>
          {mode === 'override' ? (
            <button
              type="button"
              disabled={busy || !Object.keys(draft).length}
              onClick={() => {
                setSaved(false);
                setDraft({});
              }}
            >
              Inherit all
            </button>
          ) : null}
          {saved && !dirty ? (
            <span className="ok-text small" role="status">
              Saved
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** The effective checks from some levels, most specific first (same rule as the server). */
export function resolveLayers(catalog: SecurityCatalog, levels: Array<[SecurityLevel, SecurityLayer | undefined | null]>): Effective {
  const out = {} as Effective;
  for (const { key } of catalog.checks) {
    const hit = levels.find(([, l]) => l?.[key] !== undefined);
    const [from, wanted] = hit ? [hit[0], !!hit[1]![key]] : (['default', false] as const);
    const unavailable = catalog.unavailable?.[key];
    out[key] = { on: wanted && !unavailable, from, wanted, ...(unavailable ? { unavailable } : {}) };
  }
  return out;
}
