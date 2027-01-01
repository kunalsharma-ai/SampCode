'use client';
/**
 * Vendor cards of a survey's Vendors & redirects tab (Kunal, 2026-12-31, ADR 0086). One card per vendor:
 * a row of icon buttons on top (move up/down, edit the offer, link settings, security checks, copy and open
 * the vendor's survey link, a pop-up with its live and test links per market, the vendor's own report, hold/resume, close, delete) and, below, the vendor's live
 * status against what it was offered per country (CPI, LOI, IR, completes).
 *
 * The offer (target group, LOI, IR, CPI, completes per survey country, contact person, notes) is asked when
 * the vendor is added (OfferForm) and edited from the card.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Ban,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Pause,
  Pencil,
  Play,
  Settings2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { offerTarget, vendorOfferGaps, type VendorOfferRow } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { ErrorNote, copyText } from '@/components/Shell';
import { VENDOR_STATUS, type Vendor, type VendorStatus } from '@/components/VendorEditor';
import type { SurveyLinkInfo } from '@/components/SurveyShare';
import { VendorLinksDialog, type VendorMarketLink } from '@/components/VendorLinksDialog';

export type OfferVendor = Vendor & { offers?: VendorOfferRow[]; contactPerson?: string | null; offerNotes?: string | null };

export interface OfferCountry {
  code: string;
  name: string;
  target: number | null;
}

interface CountryStat {
  country: string;
  offer: VendorOfferRow | null;
  /** The CPI the cost uses while the country has no line in the offer. */
  fallbackCpi?: number | null;
  /** Completes wanted in the country (Countries table). */
  target?: number | null;
  starts: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  qualityFail: number;
  inProgress: number;
  incidence: number | null;
  progress: number | null;
}

export interface VendorStat {
  vendorId: string;
  starts: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  qualityFail: number;
  inProgress: number;
  target: number | null;
  progress: number | null;
  incidence: number | null;
  conversion: number | null;
  medianLoiMinutes: number | null;
  cost: number;
  cpi: number | null;
  unpricedCompletes: number;
  countries: CountryStat[];
}

/** Live status of every vendor of the survey, refreshed every 60 seconds like the Fieldwork strip. */
export function useVendorStats(surveyId: string) {
  const [stats, setStats] = useState<VendorStat[] | null>(null);
  const reload = useCallback(async () => {
    try {
      setStats((await api<{ vendors: VendorStat[] }>(`/surveys/${surveyId}/vendor-stats`)).vendors);
    } catch {
      setStats((s) => s ?? []);
    }
  }, [surveyId]);
  useEffect(() => {
    void reload();
    // Not while the browser tab is hidden (2026-12-31 performance work).
    const t = setInterval(() => document.visibilityState !== 'hidden' && void reload(), 60_000);
    return () => clearInterval(t);
  }, [reload]);
  return { stats, reload };
}

/** 🇩🇪 from DE (regional indicator letters); nothing for '' (all countries). */
export function flagOf(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const fmtMoney = (n: number | null | undefined) => (n == null ? '—' : n.toFixed(2));
const fmtPct = (n: number | null | undefined) => (n == null ? '—' : `${n}%`);
const fmtLoi = (n: number | null | undefined) => (n == null ? '—' : n < 1 ? 'under 1 min' : `${n} min`);

// ---- Offer form (asked when a vendor is added, edited from the card) -------------------------------

interface OfferDraftRow {
  country: string;
  language: string;
  targetGroup: string;
  loi: string;
  ir: string;
  cpi: string;
  completes: string;
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));
function toRow(d: OfferDraftRow): VendorOfferRow {
  return {
    country: d.country,
    language: d.language.trim() || null,
    targetGroup: d.targetGroup.trim() || null,
    loi: num(d.loi) === null ? null : Math.round(num(d.loi)!),
    ir: num(d.ir),
    cpi: num(d.cpi),
    completes: num(d.completes) === null ? null : Math.round(num(d.completes)!),
  };
}
const s = (v: number | string | null | undefined) => (v == null ? '' : String(v));

/**
 * One row per survey country: the saved offer row, else defaults (the survey's main language, LOI, IR and
 * target group another vendor of the survey was offered for that country, the country's target completes
 * when no other vendor covers it yet). A country added after the offer starts from the vendor's own first
 * line when no other vendor was offered it. CPI is never copied: it is the vendor's own price.
 */
export function offerDraft(
  countries: OfferCountry[],
  saved: VendorOfferRow[],
  others: OfferVendor[],
  languages: string[],
): OfferDraftRow[] {
  const codes = countries.length ? countries.map((c) => c.code) : [''];
  for (const r of saved) if (!codes.includes(r.country)) codes.push(r.country);
  return codes.map((code) => {
    const mine = saved.find((r) => r.country === code);
    if (mine)
      return {
        country: code,
        language: s(mine.language),
        targetGroup: s(mine.targetGroup),
        loi: s(mine.loi),
        ir: s(mine.ir),
        cpi: s(mine.cpi),
        completes: s(mine.completes),
      };
    const other = others.flatMap((o) => o.offers ?? []).filter((r) => r.country === code);
    const last = other[other.length - 1] ?? saved[0];
    const target = countries.find((c) => c.code === code)?.target ?? null;
    return {
      country: code,
      language: s(last?.language ?? languages[0] ?? ''),
      targetGroup: s(last?.targetGroup),
      loi: s(last?.loi),
      ir: s(last?.ir),
      cpi: '',
      completes: other.length ? '' : s(target),
    };
  });
}

/**
 * The offer table of the second screenshot: Country | Language | Target group | LOI | IR | CPI | Completes,
 * then Notes. With `requireAll` (adding a vendor) the vendor's contact person and every row's CPI and
 * completes are required.
 */
export function OfferForm({
  vendorName,
  countries,
  saved,
  others,
  languages,
  contactDefault,
  notesDefault,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
}: {
  vendorName: string;
  countries: OfferCountry[];
  saved: VendorOfferRow[];
  others: OfferVendor[];
  languages: string[];
  contactDefault: string;
  notesDefault: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (offer: { contactPerson: string; offers: VendorOfferRow[]; offerNotes: string }) => void;
  onCancel: () => void;
}) {
  const [rows, setRows] = useState<OfferDraftRow[]>(() => offerDraft(countries, saved, others, languages));
  const [contact, setContact] = useState(contactDefault);
  const [notes, setNotes] = useState(notesDefault);
  const offers = rows.map(toRow);
  const bad = rows.some(
    (r) =>
      [r.loi, r.ir, r.cpi, r.completes].some((x) => x.trim() !== '' && !Number.isFinite(Number(x))) ||
      (r.ir.trim() !== '' && (Number(r.ir) <= 0 || Number(r.ir) > 100)),
  );
  const gaps = vendorOfferGaps({ contactPerson: contact, offers });
  const total = offerTarget(offers);
  const set = (i: number, k: keyof OfferDraftRow, v: string) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const nameOf = (code: string) => countries.find((c) => c.code === code)?.name ?? (code || 'All countries');
  const firstCpi = rows.find((r) => r.cpi.trim() !== '')?.cpi;
  const canFillCpi = !!firstCpi && rows.some((r) => r.cpi.trim() === '');
  return (
    <div className="stack sc-offer-form" style={{ gap: 10 }} data-testid="vendor-offer-form" aria-label={`Offer to ${vendorName}`}>
      <label className="stack" style={{ gap: 2, maxWidth: 420 }}>
        <span className="small">
          Vendor&apos;s contact person <span className="sc-required">*</span>
        </span>
        <input
          aria-label={`Contact person at ${vendorName}`}
          value={contact}
          maxLength={120}
          onChange={(e) => setContact(e.target.value)}
        />
      </label>
      <datalist id="offer-languages">
        {languages.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <div className="sc-offer-scroll">
        <table className="data sc-offer-table">
          <thead>
            <tr>
              <th>Country</th>
              <th>Language</th>
              <th>Target group</th>
              <th>LOI (min)</th>
              <th>IR (%)</th>
              <th>
                CPI <span className="sc-required">*</span>
              </th>
              <th>
                Completes <span className="sc-required">*</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const where = nameOf(r.country);
              return (
                <tr key={r.country || 'all'} data-testid={`offer-row-${r.country || 'ALL'}`}>
                  <td className="nowrap">
                    <span aria-hidden="true">{flagOf(r.country)}</span> {r.country || 'All countries'}
                  </td>
                  <td>
                    <input
                      aria-label={`Language for ${where}`}
                      list="offer-languages"
                      value={r.language}
                      maxLength={20}
                      style={{ width: 80 }}
                      onChange={(e) => set(i, 'language', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Target group for ${where}`}
                      value={r.targetGroup}
                      maxLength={200}
                      placeholder="e.g. Gen pop 18-65"
                      onChange={(e) => set(i, 'targetGroup', e.target.value)}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`LOI for ${where}`}
                      inputMode="numeric"
                      value={r.loi}
                      style={{ width: 70 }}
                      onChange={(e) => set(i, 'loi', e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`IR for ${where}`}
                      inputMode="decimal"
                      value={r.ir}
                      style={{ width: 70 }}
                      onChange={(e) => set(i, 'ir', e.target.value.replace(/[^0-9.]/g, ''))}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`CPI for ${where}`}
                      inputMode="decimal"
                      value={r.cpi}
                      placeholder="0.00"
                      style={{ width: 90 }}
                      onChange={(e) => set(i, 'cpi', e.target.value.replace(/[^0-9.]/g, ''))}
                      onBlur={(e) =>
                        e.target.value && Number.isFinite(Number(e.target.value)) && set(i, 'cpi', Number(e.target.value).toFixed(2))
                      }
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Completes for ${where}`}
                      inputMode="numeric"
                      value={r.completes}
                      style={{ width: 90 }}
                      onChange={(e) => set(i, 'completes', e.target.value.replace(/[^0-9]/g, ''))}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canFillCpi ? (
        <div>
          <button onClick={() => setRows((list) => list.map((r) => (r.cpi.trim() === '' ? { ...r, cpi: firstCpi } : r)))}>
            Use CPI {firstCpi} for the other countries too
          </button>
        </div>
      ) : null}
      <label className="stack" style={{ gap: 2 }}>
        <span className="small">Notes</span>
        <textarea
          aria-label={`Notes for ${vendorName}`}
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="muted small" data-testid="offer-summary">
          {total != null ? `${total} completes wanted from ${vendorName}. ` : ''}
          {gaps.length ? `Still needed: ${gaps.join(', ')}.` : bad ? 'Check the numbers (IR between 0 and 100).' : ''}
        </span>
        <div style={{ flex: 1 }} />
        <button onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || bad || gaps.length > 0}
          onClick={() => onSubmit({ contactPerson: contact.trim(), offers, offerNotes: notes.trim() })}
        >
          {busy ? 'Saving…' : submitLabel}
        </button>
      </div>
    </div>
  );
}

// ---- Vendor card ----------------------------------------------------------------------------------

export function VendorCard({
  vendor: v,
  stat,
  link,
  markets = [],
  linkMode = null,
  countries,
  others,
  languages,
  first,
  last,
  readOnly,
  highlight,
  surveyId,
  onMove,
  onStatus,
  onDelete,
  onSettings,
  onSecurity,
  onOfferSaved,
}: {
  vendor: OfferVendor;
  stat: VendorStat | null;
  link: SurveyLinkInfo['live'][number] | undefined;
  /** The survey's countries with this vendor's per-country links (ADR 0061); empty without countries. */
  markets?: VendorMarketLink[];
  linkMode?: 'COMMON' | 'PER_COUNTRY' | null;
  countries: OfferCountry[];
  others: OfferVendor[];
  languages: string[];
  first: boolean;
  last: boolean;
  readOnly: boolean;
  highlight: boolean;
  surveyId: string;
  onMove: (dir: -1 | 1) => void;
  onStatus: (status: VendorStatus) => void;
  onDelete: () => void;
  onSettings: () => void;
  onSecurity?: () => void;
  onOfferSaved: (v: OfferVendor) => void;
}) {
  const [open, setOpen] = useState(true);
  const [editing, setEditing] = useState(false);
  const [report, setReport] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [error, setError] = useState<unknown>(null);
  const status = v.status ?? 'ACTIVE';
  const offers = v.offers ?? [];
  const target = stat?.target ?? offerTarget(offers);
  const completes = stat?.completes ?? 0;
  const progress = target ? Math.min(100, Math.round((completes / target) * 100)) : null;
  useEffect(() => {
    if (copied === 'idle') return;
    const t = setTimeout(() => setCopied('idle'), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const saveOffer = async (offer: { contactPerson: string; offers: VendorOfferRow[]; offerNotes: string }) => {
    setBusy(true);
    try {
      onOfferSaved(await api<OfferVendor>(`/vendors/${v.id}/offer`, { method: 'PUT', body: offer }));
      setEditing(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (code: string) => countries.find((c) => c.code === code)?.name ?? (code || 'All countries');
  const rows: CountryStat[] = stat?.countries.length
    ? stat.countries
    : offers.map((o) => ({
        country: o.country,
        offer: o,
        starts: 0,
        completes: 0,
        terminates: 0,
        quotaFull: 0,
        qualityFail: 0,
        inProgress: 0,
        incidence: null,
        progress: o.completes ? 0 : null,
      }));
  const unpriced = offers.length ? rows.filter((r) => r.country && !r.offer && countries.some((c) => c.code === r.country)) : [];
  const offeredIr = offers.length === 1 ? offers[0]!.ir : null;
  const offeredLoi = offers.length === 1 ? offers[0]!.loi : null;

  return (
    <article
      className={`sc-vcard sc-vcard-${status.toLowerCase()}${highlight ? ' sc-vcard-new' : ''}`}
      data-testid={`vendor-card-${v.code}`}
      aria-label={`Vendor ${v.name}`}
    >
      <header className="sc-vcard-head">
        <div className="sc-vcard-title">
          <strong>{v.name}</strong>
          <span className="mono muted small">vid={v.code}</span>
          <span
            className={`badge ${VENDOR_STATUS[status].tone}`}
            data-testid={`vendor-status-${v.code}`}
            title={VENDOR_STATUS[status].hint}
          >
            {VENDOR_STATUS[status].label}
          </span>
          {v.integration === 'PROJEXA' ? <span className="badge">SampTrek</span> : null}
          {v.integration === 'SAMPLEON' ? <span className="badge">SampAudience</span> : null}
          {v.contactPerson ? <span className="muted small">Contact: {v.contactPerson}</span> : null}
        </div>
        <div className="sc-vcard-tools" role="toolbar" aria-label={`Actions for ${v.name}`}>
          {!readOnly ? (
            <>
              <button className="icon" aria-label={`Move ${v.name} up`} data-tip="Move up" disabled={first} onClick={() => onMove(-1)}>
                <ArrowUp size={16} aria-hidden="true" />
              </button>
              <button className="icon" aria-label={`Move ${v.name} down`} data-tip="Move down" disabled={last} onClick={() => onMove(1)}>
                <ArrowDown size={16} aria-hidden="true" />
              </button>
              <span className="sc-vcard-sep" aria-hidden="true" />
              <button
                className="icon"
                aria-label={`Edit offer for ${v.name}`}
                data-tip="Edit offer: CPI, completes, LOI, IR per country"
                aria-pressed={editing}
                onClick={() => setEditing(!editing)}
              >
                <Pencil size={16} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <button
            className="icon"
            aria-label={`Link settings for ${v.name}`}
            data-tip="Link, redirect and callback settings"
            onClick={onSettings}
          >
            <Settings2 size={16} aria-hidden="true" />
          </button>
          {onSecurity ? (
            <button
              className="icon"
              aria-label={`Security checks for ${v.name}`}
              data-tip="Security checks for this vendor"
              onClick={onSecurity}
            >
              <ShieldCheck size={16} aria-hidden="true" />
            </button>
          ) : null}
          <button
            className="icon"
            aria-label={`Copy survey link for ${v.name}`}
            data-tip={copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Could not copy' : "Copy the vendor's live survey link"}
            disabled={!link}
            onClick={async () => link && setCopied((await copyText(link.template)) ? 'copied' : 'failed')}
          >
            <Copy size={16} aria-hidden="true" />
          </button>
          <button
            className="icon"
            aria-label={`Survey links for ${v.name}`}
            data-tip="Live and test links for each market"
            aria-haspopup="dialog"
            disabled={!link}
            onClick={() => setLinksOpen(true)}
          >
            <ExternalLink size={16} aria-hidden="true" />
          </button>
          <button
            className="icon"
            aria-label={`Report for ${v.name}`}
            data-tip="This vendor's own report"
            aria-pressed={report}
            onClick={() => setReport(!report)}
          >
            <BarChart3 size={16} aria-hidden="true" />
          </button>
          {!readOnly ? (
            <>
              <span className="sc-vcard-sep" aria-hidden="true" />
              {status === 'ACTIVE' ? (
                <button
                  className="icon"
                  aria-label={`Hold ${v.name}`}
                  data-tip="Hold: stop new respondents for now"
                  onClick={() => onStatus('HOLD')}
                >
                  <Pause size={16} aria-hidden="true" />
                </button>
              ) : (
                <button
                  className="icon"
                  aria-label={`Resume ${v.name}`}
                  data-tip="Resume: let new respondents in again"
                  onClick={() => onStatus('ACTIVE')}
                >
                  <Play size={16} aria-hidden="true" />
                </button>
              )}
              <button
                className="icon sc-vcard-danger"
                aria-label={`Close ${v.name}`}
                data-tip="Close: end sampling from this vendor"
                disabled={status === 'CLOSED'}
                onClick={() => onStatus('CLOSED')}
              >
                <Ban size={16} aria-hidden="true" />
              </button>
              <button
                className="icon sc-vcard-danger"
                aria-label={`Delete ${v.name}`}
                data-tip="Remove the vendor from this survey"
                onClick={onDelete}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </>
          ) : null}
          <button
            className="icon"
            aria-label={open ? `Fold ${v.name}` : `Unfold ${v.name}`}
            data-tip={open ? 'Fold' : 'Unfold'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
          </button>
        </div>
      </header>

      <div className="sc-vcard-progress" aria-label={`${v.name} progress`}>
        <div className="sc-vcard-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress ?? 0}>
          <span style={{ width: `${progress ?? 0}%` }} />
        </div>
        <span className="small nowrap" data-testid={`vendor-progress-${v.code}`}>
          <strong>{completes}</strong>
          {target != null ? ` / ${target}` : ''} completes{progress != null ? ` · ${progress}%` : ''}
        </span>
      </div>

      {open ? (
        <>
          <dl className="sc-vcard-stats" data-testid={`vendor-stats-${v.code}`}>
            <Stat label="Starts" value={stat?.starts ?? 0} />
            <Stat label="Completes" value={completes} />
            <Stat label="Terminates" value={stat?.terminates ?? 0} />
            <Stat label="Quota full" value={stat?.quotaFull ?? 0} />
            <Stat label="Quality / security" value={stat?.qualityFail ?? 0} />
            <Stat label="In progress" value={stat?.inProgress ?? 0} />
            <Stat label="IR" value={fmtPct(stat?.incidence)} sub={offeredIr != null ? `offered ${offeredIr}%` : undefined} />
            <Stat
              label="LOI (median)"
              value={fmtLoi(stat?.medianLoiMinutes)}
              sub={offeredLoi != null ? `offered ${offeredLoi} min` : undefined}
            />
            <Stat
              label="Cost at CPI"
              value={fmtMoney(stat?.cost ?? 0)}
              sub={stat?.cpi != null ? `avg CPI ${fmtMoney(stat.cpi)}` : undefined}
            />
          </dl>
          {rows.length ? (
            <div className="sc-offer-scroll">
              <table className="data sc-vcard-table">
                <thead>
                  <tr>
                    <th>Country</th>
                    <th>Language</th>
                    <th>Target group</th>
                    <th>CPI</th>
                    <th>LOI (min)</th>
                    <th>IR offered (actual)</th>
                    <th>Completes</th>
                    <th>Terminates</th>
                    <th>Quota full</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const pctDone = r.offer?.completes ? Math.min(100, Math.round((r.completes / r.offer.completes) * 100)) : null;
                    return (
                      <tr key={r.country || 'all'} data-testid={`vendor-country-${v.code}-${r.country || 'ALL'}`}>
                        <td className="nowrap" title={nameOf(r.country)}>
                          <span aria-hidden="true">{flagOf(r.country)}</span> {r.country || 'All'}
                        </td>
                        <td>{r.offer?.language ?? '—'}</td>
                        <td>{r.offer?.targetGroup ?? '—'}</td>
                        <td className="nowrap">
                          {r.offer || readOnly ? (
                            fmtMoney(r.offer?.cpi ?? r.fallbackCpi)
                          ) : (
                            <button
                              className="link"
                              aria-label={`Set the CPI of ${v.name} for ${nameOf(r.country)}`}
                              title={r.fallbackCpi != null ? `Counted at ${fmtMoney(r.fallbackCpi)} until you set it` : undefined}
                              onClick={() => setEditing(true)}
                            >
                              Set CPI
                            </button>
                          )}
                        </td>
                        <td>{r.offer?.loi ?? '—'}</td>
                        <td>
                          {r.offer?.ir != null ? `${r.offer.ir}%` : '—'} <span className="muted">({fmtPct(r.incidence)})</span>
                        </td>
                        <td className="sc-vcard-cell-progress">
                          <span>
                            {r.completes}
                            {(r.offer ? r.offer.completes : r.target) != null ? ` / ${r.offer ? r.offer.completes : r.target}` : ''}
                          </span>
                          {pctDone != null ? (
                            <span className="sc-vcard-bar sc-vcard-bar-sm" aria-hidden="true">
                              <span style={{ width: `${pctDone}%` }} />
                            </span>
                          ) : null}
                        </td>
                        <td>{r.terminates}</td>
                        <td>{r.quotaFull}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small" style={{ margin: 0 }} data-testid={`vendor-no-offer-${v.code}`}>
              No offer yet.{' '}
              {!readOnly ? (
                <button className="link" onClick={() => setEditing(true)}>
                  Add the CPI and completes per country
                </button>
              ) : null}
            </p>
          )}
          {unpriced.length && !readOnly && !editing ? (
            <p className="muted small" style={{ margin: 0 }} data-testid={`vendor-unpriced-${v.code}`}>
              {unpriced.map((r) => nameOf(r.country)).join(', ')} {unpriced.length === 1 ? 'was' : 'were'} added after this offer and{' '}
              {unpriced.length === 1 ? 'has' : 'have'} no CPI of {unpriced.length === 1 ? 'its' : 'their'} own yet.
            </p>
          ) : null}
          {v.offerNotes ? <p className="small sc-vcard-notes">Notes: {v.offerNotes}</p> : null}
          {stat && stat.unpricedCompletes > 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              {stat.unpricedCompletes} complete(s) came from countries without a CPI in the offer.
            </p>
          ) : null}
        </>
      ) : null}

      {editing && !readOnly ? (
        <OfferForm
          vendorName={v.name}
          countries={countries}
          saved={offers}
          others={others}
          languages={languages}
          contactDefault={v.contactPerson ?? ''}
          notesDefault={v.offerNotes ?? ''}
          submitLabel="Save offer"
          busy={busy}
          onSubmit={(o) => void saveOffer(o)}
          onCancel={() => setEditing(false)}
        />
      ) : null}
      {report ? <VendorReport surveyId={surveyId} vendor={v} countries={countries} onClose={() => setReport(false)} /> : null}
      <ErrorNote error={error} />
      {linksOpen ? (
        <VendorLinksDialog
          vendorName={v.name}
          vendorCode={v.code}
          link={link}
          markets={markets}
          linkMode={linkMode}
          onClose={() => setLinksOpen(false)}
        />
      ) : null}
    </article>
  );
}

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="sc-vcard-stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {sub ? <dd className="muted small sc-vcard-sub">{sub}</dd> : null}
    </div>
  );
}

// ---- The vendor's own report ------------------------------------------------------------------------

interface VendorReportData extends Omit<VendorStat, 'vendorId'> {
  generatedAt: string;
  vendor: { id: string; name: string; code: string; contactPerson: string | null; offerNotes: string | null };
  daily: Array<{ date: string; starts: number; completes: number; terminates: number }>;
  respondents: Array<{
    id: string;
    uid: string;
    country: string | null;
    status: string;
    outcomeReason: string | null;
    startedAt: string;
    completedAt: string | null;
    loiMinutes: number | null;
    reviewState: string;
  }>;
  respondentsShown: number;
  respondentsTotal: number;
}

const STATUS_LABEL: Record<string, string> = {
  IN_PROGRESS: 'In progress',
  COMPLETE: 'Complete',
  TERMINATE: 'Terminate',
  QUOTA_FULL: 'Quota full',
  QUALITY_FAIL: 'Quality fail',
  SECURITY_REJECT: 'Security reject',
  DUPLICATE: 'Duplicate',
  PARTIAL: 'Partial',
  TECHNICAL_ERROR: 'Technical error',
};

/** CSV of the respondents shown, for sending to the vendor (UID, country, status, reason, times, LOI). */
function toCsv(rows: VendorReportData['respondents']): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ['UID', 'Country', 'Status', 'Reason', 'Started (UTC)', 'Finished (UTC)', 'LOI (min)', 'Approval'];
  const lines = rows.map((r) =>
    [
      r.uid,
      r.country ?? '',
      STATUS_LABEL[r.status] ?? r.status,
      r.outcomeReason ?? '',
      r.startedAt,
      r.completedAt ?? '',
      r.loiMinutes == null ? '' : String(r.loiMinutes),
      r.reviewState,
    ]
      .map((x) => esc(String(x)))
      .join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

/** Only this vendor's data: outcomes per country, the last 14 days and its respondents (UID, status, LOI). */
export function VendorReport({
  surveyId,
  vendor,
  countries,
  onClose,
}: {
  surveyId: string;
  vendor: OfferVendor;
  countries: OfferCountry[];
  onClose: () => void;
}) {
  const [data, setData] = useState<VendorReportData | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    api<VendorReportData>(`/surveys/${surveyId}/vendor-stats/${vendor.id}`).then(setData, setError);
  }, [surveyId, vendor.id]);
  const nameOf = (code: string) => countries.find((c) => c.code === code)?.name ?? (code || 'All countries');
  const max = Math.max(1, ...(data?.daily ?? []).map((d) => d.starts));
  const csvHref = data ? `data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(data.respondents))}` : undefined;
  const list = data ? (showAll ? data.respondents : data.respondents.slice(0, 25)) : [];
  return (
    <section className="sc-vreport stack" data-testid={`vendor-report-${vendor.code}`} aria-label={`Report for ${vendor.name}`}>
      <div className="row" style={{ gap: 8 }}>
        <h3 style={{ margin: 0 }}>
          <BarChart3 size={16} aria-hidden="true" /> {vendor.name} report
        </h3>
        <span className="muted small">Only this vendor&apos;s respondents on this survey; test responses left out.</span>
        <div style={{ flex: 1 }} />
        {csvHref ? (
          <a className="btn" href={csvHref} download={`vendor-${vendor.code}-respondents.csv`}>
            <Download size={14} aria-hidden="true" /> CSV
          </a>
        ) : null}
        <Link className="small" href="/reports/vendor">
          All vendors in Reports
        </Link>
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <ErrorNote error={error} />
      {!data ? (
        !error ? (
          <p className="muted small">Loading the report…</p>
        ) : null
      ) : (
        <>
          <dl className="sc-vcard-stats">
            <Stat label="Starts" value={data.starts} />
            <Stat label="Completes" value={`${data.completes}${data.target != null ? ` / ${data.target}` : ''}`} />
            <Stat label="Terminates" value={data.terminates} />
            <Stat label="Quota full" value={data.quotaFull} />
            <Stat label="Quality / security" value={data.qualityFail} />
            <Stat label="Conversion" value={fmtPct(data.conversion)} />
            <Stat label="IR" value={fmtPct(data.incidence)} />
            <Stat label="LOI (median)" value={fmtLoi(data.medianLoiMinutes)} />
            <Stat label="Cost at CPI" value={fmtMoney(data.cost)} />
          </dl>
          <div className="sc-vreport-days" aria-label="Last 14 days">
            {data.daily.map((d) => (
              <div
                key={d.date}
                className="sc-vreport-day"
                title={`${d.date}: ${d.starts} starts, ${d.completes} completes, ${d.terminates} terminates`}
              >
                <span className="sc-vreport-col" style={{ height: `${Math.round((d.starts / max) * 100)}%` }}>
                  <span style={{ height: d.starts ? `${Math.round((Math.min(d.completes, d.starts) / d.starts) * 100)}%` : 0 }} />
                </span>
                <span className="sc-vreport-date">{d.date.slice(8)}</span>
              </div>
            ))}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Last 14 days: bar = starts, filled part = completes.
          </p>
          <div className="sc-offer-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Country</th>
                  <th>Starts</th>
                  <th>Completes</th>
                  <th>Terminates</th>
                  <th>Quota full</th>
                  <th>Quality / security</th>
                  <th>IR</th>
                </tr>
              </thead>
              <tbody>
                {data.countries.map((c) => (
                  <tr key={c.country || 'all'}>
                    <td>
                      <span aria-hidden="true">{flagOf(c.country)}</span> {nameOf(c.country)}
                    </td>
                    <td>{c.starts}</td>
                    <td>
                      {c.completes}
                      {c.offer?.completes != null ? ` / ${c.offer.completes}` : ''}
                    </td>
                    <td>{c.terminates}</td>
                    <td>{c.quotaFull}</td>
                    <td>{c.qualityFail}</td>
                    <td>{fmtPct(c.incidence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4 style={{ margin: '4px 0 0' }}>Respondents</h4>
          {data.respondents.length ? (
            <div className="sc-offer-scroll">
              <table className="data" data-testid={`vendor-report-respondents-${vendor.code}`}>
                <thead>
                  <tr>
                    <th>UID</th>
                    <th>Country</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th>Started</th>
                    <th>LOI (min)</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.uid}</td>
                      <td>{r.country ?? '—'}</td>
                      <td>{STATUS_LABEL[r.status] ?? r.status}</td>
                      <td className="small">{r.outcomeReason ?? ''}</td>
                      <td className="small nowrap">{new Date(r.startedAt).toLocaleString()}</td>
                      <td>{r.loiMinutes ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">No respondents from this vendor yet.</p>
          )}
          {data.respondents.length > 25 ? (
            <button className="link" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show the first 25' : `Show all ${data.respondents.length}`}
            </button>
          ) : null}
          {data.respondentsTotal > data.respondentsShown ? (
            <p className="muted small" style={{ margin: 0 }}>
              Newest {data.respondentsShown} of {data.respondentsTotal} respondents shown; the Reports section has them all.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}
