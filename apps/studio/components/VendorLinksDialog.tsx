'use client';
/**
 * Pop-up with one vendor's survey links for every market (Kunal, 2026-12-31). Opened from the link icon on
 * the vendor card instead of opening the test link in a new tab. Each country the vendor sends to gets its
 * live link (to give to the vendor) and its test link, each with a one-click Copy button; "Copy all" puts
 * every link on the clipboard as plain text, one market after the other.
 */
import { useEffect, useId, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { CopyField, copyText } from '@/components/Shell';
import type { SurveyLinkInfo } from '@/components/SurveyShare';
import { flagOf } from '@/components/VendorCards';

type VendorLink = SurveyLinkInfo['live'][number];

export interface VendorMarketLink {
  code: string;
  name: string;
  /** This vendor's links for the country; undefined when the vendor does not send to it. */
  link: VendorLink | undefined;
}

export function VendorLinksDialog({
  vendorName,
  vendorCode,
  link,
  markets,
  linkMode,
  onClose,
}: {
  vendorName: string;
  vendorCode: string;
  /** The vendor's common link (no country). */
  link: VendorLink | undefined;
  /** The survey's countries with this vendor's links for each. Empty when the survey has no countries. */
  markets: VendorMarketLink[];
  linkMode: 'COMMON' | 'PER_COUNTRY' | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const [copiedAll, setCopiedAll] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    if (copiedAll === 'idle') return;
    const t = setTimeout(() => setCopiedAll('idle'), 1800);
    return () => clearTimeout(t);
  }, [copiedAll]);

  const served = markets.filter((m) => m.link);
  const notServed = markets.filter((m) => !m.link);
  // Rows shown: one per market the vendor sends to; with no countries (or none for this vendor) the common link.
  const rows: Array<{ key: string; title: string; flag: string; link: VendorLink }> = served.length
    ? served.map((m) => ({ key: m.code, title: `${m.name} (${m.code})`, flag: flagOf(m.code), link: m.link! }))
    : link
      ? [{ key: 'ALL', title: 'All markets', flag: '', link }]
      : [];
  const showCommon = linkMode === 'COMMON' && served.length > 0 && !!link;
  const status = (link ?? served[0]?.link)?.status;

  const allText = [
    ...(showCommon
      ? [`All markets (common link)`, `Live: ${link!.template}`, ...(link!.testTemplate ? [`Test: ${link!.testTemplate}`] : []), '']
      : []),
    ...rows.flatMap((r) => [r.title, `Live: ${r.link.template}`, ...(r.link.testTemplate ? [`Test: ${r.link.testTemplate}`] : []), '']),
  ]
    .join('\n')
    .trim();

  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="nx-modal panel stack sc-vlinks"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-testid={`vendor-links-dialog-${vendorCode}`}
      >
        <div className="row sc-vlinks-head">
          <h2 id={titleId} style={{ margin: 0 }}>
            <Link2 size={18} aria-hidden="true" /> Survey links for {vendorName} <span className="mono muted small">vid={vendorCode}</span>
          </h2>
          <button type="button" className="icon" aria-label="Close" data-tip="Close (Esc)" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Give the vendor the <strong>live link</strong> for each market; the vendor adds each panellist&apos;s ID at the end. Use the{' '}
          <strong>test link</strong> to try the same path yourself: test answers are flagged, kept out of quotas and never redirect.
        </p>
        {status === 'HOLD' || status === 'CLOSED' ? (
          <span className={`badge ${status === 'HOLD' ? 'warn' : 'bad'}`} data-testid="vendor-links-status">
            {status === 'HOLD' ? 'On hold: new respondents are turned away' : 'Closed: new respondents are turned away'}
          </span>
        ) : null}

        {rows.length === 0 ? (
          <p className="muted small">Loading the links…</p>
        ) : (
          <div className="stack sc-vlinks-list" style={{ gap: 10 }}>
            {showCommon ? (
              <section className="sc-vlinks-market" data-testid="vendor-links-market-COMMON" aria-label="All markets (common link)">
                <strong>All markets (common link)</strong>
                <span className="muted small">
                  One link for every country: the country comes from <span className="mono">cc=</span> or from where the respondent is.
                </span>
                <LinkPair vendorName={vendorName} market="all markets" link={link!} />
              </section>
            ) : null}
            {rows.map((r) => (
              <section
                key={r.key}
                className="sc-vlinks-market"
                data-testid={`vendor-links-market-${r.key}`}
                aria-label={`Links for ${r.title}`}
              >
                <strong>
                  {r.flag ? <span aria-hidden="true">{r.flag} </span> : null}
                  {r.title}
                </strong>
                <LinkPair vendorName={vendorName} market={r.key === 'ALL' ? 'all markets' : r.title} link={r.link} />
              </section>
            ))}
          </div>
        )}
        {notServed.length ? (
          <p className="muted small" style={{ margin: 0 }} data-testid="vendor-links-not-served">
            {vendorName} does not send to {notServed.map((m) => m.name).join(', ')}. Add it under Countries in this tab to get links there.
          </p>
        ) : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            disabled={!allText}
            aria-live="polite"
            onClick={async () => setCopiedAll((await copyText(allText)) ? 'copied' : 'failed')}
          >
            {copiedAll === 'copied' ? 'Copied all links' : copiedAll === 'failed' ? 'Could not copy' : 'Copy all links'}
          </button>
          <button type="button" className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function LinkPair({ vendorName, market, link }: { vendorName: string; market: string; link: VendorLink }) {
  return (
    <div className="sc-vlinks-pair">
      <span className="small sc-vlinks-label">Live</span>
      <CopyField label={`Live link for ${vendorName} · ${market}`} value={link.template} />
      {link.testTemplate ? (
        <>
          <span className="small sc-vlinks-label">Test</span>
          <CopyField label={`Test link for ${vendorName} · ${market}`} value={link.testTemplate} />
        </>
      ) : null}
    </div>
  );
}
