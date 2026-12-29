'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';

/**
 * The survey's name and description, edited where its questions are written (Kunal, 2026-12-28).
 * Both are asked in Create a survey; this card sits at the top of Build (and above the locked
 * question list of a live survey) so they can be changed later. Renaming never changes the survey's links,
 * and it is not part of a version, so a live survey is renamed without unlocking its questions.
 */
export function SurveyDetails({
  surveyId,
  name: savedName,
  description: savedDescription,
  readOnly,
  onSaved,
}: {
  surveyId: string;
  name: string;
  description: string | null | undefined;
  readOnly: boolean;
  onSaved: () => Promise<void> | void;
}) {
  const [name, setName] = useState(savedName);
  const [description, setDescription] = useState(savedDescription ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const changed = name !== savedName || description !== (savedDescription ?? '');

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/surveys/${surveyId}`, { method: 'PATCH', body: { name: name.trim(), description } });
      setSaved(true);
      await onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel stack sc-survey-details" data-testid="survey-details" aria-labelledby="survey-details-title">
      <h2 id="survey-details-title" style={{ margin: 0 }}>
        Survey details
      </h2>
      <div className="sc-survey-details-grid">
        <label className="field">
          Survey title
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSaved(false);
            }}
            disabled={readOnly}
            maxLength={200}
            data-testid="survey-name"
          />
        </label>
        <label className="field">
          Description
          <textarea
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setSaved(false);
            }}
            disabled={readOnly}
            rows={2}
            maxLength={1000}
            placeholder="Optional, e.g. what the study is for. Only your team sees it."
            data-testid="survey-description"
          />
        </label>
      </div>
      {!readOnly ? (
        <div className="row">
          <button disabled={busy || !name.trim() || !changed} onClick={() => void save()} data-testid="save-survey-details">
            Save details
          </button>
          {saved && !changed ? <span className="ok-text small">Saved.</span> : null}
        </div>
      ) : null}
      <ErrorNote error={error} />
    </section>
  );
}
