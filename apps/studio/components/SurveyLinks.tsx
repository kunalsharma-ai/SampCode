'use client';
/**
 * A survey's links on the project page: its permanent public link, its permanent test link and each
 * vendor's live link. All come from the server, so they are the same in every browser and never change
 * when the survey is saved or published again (2026-12 revamp; the old per-browser test link is gone).
 */
import Link from 'next/link';
import { CopyField, ErrorNote } from '@/components/Shell';
import { linkState, useSurveyLinks } from '@/components/SurveyShare';

export function SurveyLinks({ surveyId, projectId }: { surveyId: string; projectId: string; canEdit?: boolean }) {
  const { links, error } = useSurveyLinks(surveyId);
  if (error && !links) return <ErrorNote error={error} />;
  if (!links) return <p className="muted small">Loading links…</p>;
  const st = linkState(links);
  return (
    <div className="stack survey-links" data-testid="survey-links">
      <p className={`sc-state sc-state-${st.tone} small`} style={{ margin: 0 }}>
        {st.text}
      </p>
      <div className="stack" style={{ gap: 4 }}>
        <strong className="small">Survey link</strong>
        <CopyField label="Survey link" value={links.customUrl ?? links.publicUrl} />
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <span className="row" style={{ gap: 8 }}>
          <strong className="small">Test link</strong>
          <span className="muted small">for trying the survey: flagged as test, never redirects</span>
        </span>
        <CopyField label="Test link" value={links.testUrl} />
        <a href={links.testUrl} target="_blank" rel="noreferrer" className="small" data-testid="open-test-link">
          Open test link
        </a>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <span className="row" style={{ gap: 8 }}>
          <strong className="small">Live link</strong>
          <span className="muted small">give it to the sample vendor: they add the respondent id at the end, after uid=</span>
        </span>
        {links.live.length ? (
          links.live.map((l) => (
            <div key={l.vendorId} className="stack" style={{ gap: 2 }} data-testid="live-link">
              <span className="small">
                {l.vendor} <span className="mono muted">vid={l.code}</span>
              </span>
              <CopyField label={`Live link for ${l.vendor}`} value={l.template} />
            </div>
          ))
        ) : (
          <p className="muted small">
            No sample vendor yet. <Link href={`/projects/${projectId}`}>Add a vendor on the project page</Link> to get the live link.
          </p>
        )}
      </div>
      <p className="small" style={{ margin: 0 }}>
        <Link href={`/surveys/${surveyId}?tab=share`}>QR code, embed code, password and schedule…</Link>
      </p>
    </div>
  );
}
