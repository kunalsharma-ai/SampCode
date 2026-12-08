'use client';
/**
 * Studio feedback V2: a published survey's test link and live links, kept in view (on the project
 * page under the project status, and right after publishing) instead of disappearing.
 *
 * - Test link: try the survey; responses are flagged as tests and never redirect. It is kept in this
 *   browser so the same link shows each time; "New test link" starts a fresh test respondent.
 * - Live link: one per sample vendor, ending with `uid=` so the vendor appends the respondent id.
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { CopyField, ErrorNote } from '@/components/Shell';

interface LinkTemplates {
  published: boolean;
  status: string;
  live: Array<{ vendorId: string; vendor: string; code: string; integration: string; template: string }>;
}

const testKey = (surveyId: string) => `sampcode-test-link:${surveyId}`;

export function SurveyLinks({ surveyId, projectId, canEdit }: { surveyId: string; projectId: string; canEdit: boolean }) {
  const [links, setLinks] = useState<LinkTemplates | null>(null);
  const [test, setTest] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const newTest = useCallback(async () => {
    try {
      const r = await api<{ url: string }>(`/surveys/${surveyId}/links`, { body: { test: true } });
      setTest(r.url);
      try {
        localStorage.setItem(testKey(surveyId), r.url);
      } catch {
        // Not kept; a new one is made next time.
      }
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);

  useEffect(() => {
    let cancelled = false;
    api<LinkTemplates>(`/surveys/${surveyId}/links`)
      .then((l) => {
        if (cancelled) return;
        setLinks(l);
        if (!l.published) return;
        let kept: string | null = null;
        try {
          kept = localStorage.getItem(testKey(surveyId));
        } catch {
          kept = null;
        }
        if (kept) setTest(kept);
        else if (canEdit) void newTest();
      })
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, [surveyId, canEdit, newTest]);

  if (error && !links) return <ErrorNote error={error} />;
  if (!links) return <p className="muted small">Loading links…</p>;
  if (!links.published) return <p className="muted small">Publish the survey to get its test and live links.</p>;

  return (
    <div className="stack survey-links" data-testid="survey-links">
      <div className="stack" style={{ gap: 4 }}>
        <span className="row" style={{ gap: 8 }}>
          <strong className="small">Test link</strong>
          <span className="muted small">for trying the survey: flagged as test, never redirects</span>
        </span>
        {test ? (
          <>
            <CopyField label="Test link" value={test} />
            <span className="row small" style={{ gap: 12 }}>
              <a href={test} target="_blank" rel="noreferrer" data-testid="open-test-link">
                Open test link
              </a>
              {canEdit ? (
                <button type="button" className="link small" onClick={() => void newTest()}>
                  New test link
                </button>
              ) : null}
            </span>
          </>
        ) : canEdit ? (
          <div>
            <button type="button" className="small" onClick={() => void newTest()}>
              Create test link
            </button>
          </div>
        ) : (
          <p className="muted small">An editor can create the test link.</p>
        )}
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
        {links.status !== 'LIVE' ? (
          <p className="small warn-text" style={{ margin: 0 }}>
            The survey is {links.status.toLowerCase()}: live links send respondents to the quota-full exit until it is live again.
          </p>
        ) : null}
      </div>
      <ErrorNote error={error} />
    </div>
  );
}
