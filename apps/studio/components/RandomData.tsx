'use client';
/**
 * RDG (random data generator): downloads random test data made by running random respondents
 * through the survey's own logic (skips, terminations, quotas, validation, calculated variables).
 * The file has the same columns as the data export, so the team can check the logic in Excel.
 * Nothing is stored: no responses are created and quotas are not touched.
 */
import { useEffect, useId, useState } from 'react';
import { Dices } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { ErrorNote } from './Shell';
import { InfoTip } from './neon/InfoTip';

interface Summary {
  respondents: number;
  rows: number;
  seed: string;
  outcomes: Record<string, number>;
}

const OUTCOME_LABEL: Record<string, string> = {
  complete: 'completes',
  terminate: 'terminated',
  quality_fail: 'quality fails',
  quota_full: 'over quota',
  stuck: 'stuck (could not answer a page)',
  error: 'errors',
};

export function RandomDataButton({
  surveyId,
  hasLive,
  unsaved,
  onSave,
}: {
  surveyId: string;
  hasLive: boolean;
  /** The draft has edits not saved yet: RDG uses the saved draft, so it saves first. */
  unsaved: boolean;
  onSave: () => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Random data generator: download test data that follows the survey logic">
        <Dices size={15} aria-hidden="true" /> RDG
      </button>
      {open ? (
        <RandomDataDialog surveyId={surveyId} hasLive={hasLive} unsaved={unsaved} onSave={onSave} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

function RandomDataDialog({
  surveyId,
  hasLive,
  unsaved,
  onSave,
  onClose,
}: {
  surveyId: string;
  hasLive: boolean;
  unsaved: boolean;
  onSave: () => Promise<unknown>;
  onClose: () => void;
}) {
  const titleId = useId();
  const [respondents, setRespondents] = useState(100);
  const [target, setTarget] = useState<'draft' | 'live'>('draft');
  const [format, setFormat] = useState<'xlsx' | 'csv' | 'sav'>('xlsx');
  const [completesOnly, setCompletesOnly] = useState(false);
  const [seed, setSeed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [summary, setSummary] = useState<Summary | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    setSummary(null);
    try {
      if (target === 'draft' && unsaved) await onSave();
      const res = await fetch(`/api/surveys/${surveyId}/qa/rdg`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'x-zapx-csrf': '1' },
        body: JSON.stringify({ respondents, target, format, completesOnly, ...(seed.trim() ? { seed: seed.trim() } : {}) }),
      });
      if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `random-data.${format}`;
      const header = res.headers.get('X-Rdg-Summary');
      if (header) setSummary(JSON.parse(header) as Summary);
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal panel stack" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="rdg-dialog">
        <h2 id={titleId}>
          <Dices size={18} aria-hidden="true" /> RDG: random data
          <InfoTip k="section.rdg" />
        </h2>
        <p className="muted small">
          Random respondents go through the survey&apos;s real logic (skips, terminations, quotas, validation and calculated variables). You
          get a file with the same columns as the data export to check the logic. Nothing is saved and quotas are not touched.
        </p>
        <div className="row">
          <label className="field">
            Respondents
            <input
              type="number"
              min={1}
              max={5000}
              value={respondents}
              onChange={(e) => setRespondents(Math.max(1, Math.min(5000, Math.round(Number(e.target.value) || 1))))}
              style={{ width: 110 }}
            />
          </label>
          <label className="field">
            Version
            <select aria-label="Version to use" value={target} onChange={(e) => setTarget(e.target.value as 'draft' | 'live')}>
              <option value="draft">Current draft</option>
              {hasLive ? <option value="live">Live (published) version</option> : null}
            </select>
          </label>
          <label className="field">
            File
            <select aria-label="File type" value={format} onChange={(e) => setFormat(e.target.value as 'xlsx' | 'csv' | 'sav')}>
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="csv">CSV</option>
              <option value="sav">SPSS (.sav)</option>
            </select>
          </label>
          <label className="field">
            Seed (optional)
            <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={64} placeholder="random" style={{ width: 120 }} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={completesOnly} onChange={(e) => setCompletesOnly(e.target.checked)} />
          Only completes (leave out terminated and over-quota respondents)
        </label>
        <ErrorNote error={error} />
        {summary ? (
          <p role="status" className="ok-text" data-testid="rdg-summary">
            Downloaded {summary.rows.toLocaleString()} rows from {summary.respondents.toLocaleString()} random respondents:{' '}
            {Object.entries(summary.outcomes)
              .filter(([, n]) => n > 0)
              .map(([k, n]) => `${n} ${OUTCOME_LABEL[k] ?? k}`)
              .join(', ')}
            . Seed {summary.seed} gives the same data again.
          </p>
        ) : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>
            Close
          </button>
          <button type="button" className="primary" onClick={() => void generate()} disabled={busy}>
            {busy ? 'Generating…' : 'Generate and download'}
          </button>
        </div>
      </div>
    </div>
  );
}
