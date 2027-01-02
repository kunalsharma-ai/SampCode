'use client';
/**
 * Full-page preview in its own tab (client feedback 2026-11): one question (?q=Q3) or the whole
 * survey, with the editor's unsaved changes. It follows the editor live while both tabs are open.
 */
import { use, useEffect, useMemo, useState } from 'react';
import { defaultPresentation, parsePresentation, type Presentation } from '@zapx/survey-schema';
import { api } from '@/lib/api';
import { Preview } from '@/components/Preview';
import { previewKey, previewable, readPreviewDraft } from '@/components/PreviewTab';
import { ErrorNote } from '@/components/Shell';

export default function PreviewTabPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  /** The question the tab was opened from (for "This question only"). */
  const [fromQ, setFromQ] = useState<string | null>(null);
  /** Showing only that question; otherwise the whole survey runs from the start. */
  const [only, setOnly] = useState(false);
  const qid = only ? fromQ : null;
  const [raw, setRaw] = useState<unknown>(null);
  const [pres, setPres] = useState<Presentation>(defaultPresentation());
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    setFromQ(qs.get('q'));
    setOnly(!!qs.get('q') && qs.get('mode') !== 'survey');
    const local = readPreviewDraft(id);
    api<{ version: { definition: unknown; presentation: unknown } }>(`/surveys/${id}/draft`)
      .then((d) => {
        const p = parsePresentation(d.version.presentation);
        if (p.ok) setPres(p.presentation);
        setRaw(local ?? d.version.definition);
      })
      .catch((e) => {
        // Signed out or offline: the editor's copy in this browser still previews.
        if (local) setRaw(local);
        else setError(e);
      });
    const onStorage = (e: StorageEvent) => {
      if (e.key !== previewKey(id)) return;
      const next = readPreviewDraft(id);
      if (next) setRaw(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [id]);

  const { def: shown, problem } = useMemo(() => (raw ? previewable(raw, qid) : { def: null, problem: null }), [raw, qid]);
  const def = raw as { title?: string } | null;

  return (
    <main className="preview-tab">
      <header className="row preview-tab-bar">
        <strong>{qid ? `Question ${qid}` : 'Survey preview'}</strong>
        <span className="muted small">{def?.title}</span>
        <div style={{ flex: 1 }} />
        {fromQ ? (
          <div className="row preview-mode" role="group" aria-label="What to preview">
            <button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>
              Whole survey
            </button>
            <button type="button" aria-pressed={only} onClick={() => setOnly(true)}>
              This question only ({fromQ})
            </button>
          </div>
        ) : null}
        <span className="muted small">Follows your unsaved edits. Test run only: nothing is recorded.</span>
      </header>
      <ErrorNote error={error} />
      {problem ? (
        <p className="error-text" role="alert">
          {problem}
        </p>
      ) : null}
      {shown ? <Preview key={`${qid}-${JSON.stringify(shown).length}`} def={shown} presentation={pres} fullPage endButton={!qid} /> : null}
    </main>
  );
}
