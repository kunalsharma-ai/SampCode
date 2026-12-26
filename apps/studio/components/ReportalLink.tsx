'use client';
/**
 * Issue #145: the survey's reportal link, a live status report (title, status, completes against the target,
 * outcomes, daily progress, vendors) for anyone with the link or only for signed-in members who can see the survey.
 */
import { useEffect, useState } from 'react';
import { ExternalLink, FileChartColumn } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { can } from '@/lib/permissions';
import { CopyField, ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';

type Mode = 'PUBLIC' | 'MEMBERS';
interface Settings {
  enabled: boolean;
  mode: Mode;
  url: string | null;
}

export function ReportalLink({ surveyId }: { surveyId: string }) {
  const me = useMe();
  const canManage = can(me, 'reportal.manage');
  const [s, setS] = useState<Settings | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void api<Settings>(`/surveys/${surveyId}/reportal`).then(setS, setError);
  }, [surveyId]);
  const save = async (body: { enabled: boolean; mode?: Mode; newLink?: boolean }) => {
    const before = s;
    if (s) setS({ ...s, enabled: body.enabled, mode: body.mode ?? s.mode });
    setBusy(true);
    setError(null);
    try {
      setS(await api<Settings>(`/surveys/${surveyId}/reportal`, { method: 'PUT', body }));
    } catch (e) {
      setS(before);
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel stack" data-testid="reportal-link">
      <h2 style={{ margin: 0 }}>
        <FileChartColumn size={18} aria-hidden="true" /> Reportal link
        <InfoTip k="section.reportal" />
      </h2>
      <p className="muted small" style={{ margin: 0 }}>
        A live status report of this survey: title, status, completes against the target, outcomes, interview length, daily progress and
        vendors. Test responses are left out.
      </p>
      {!s ? null : (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={s.enabled}
              disabled={!canManage || busy}
              onChange={(e) => void save({ enabled: e.target.checked, mode: s.mode })}
            />
            Reportal link on
          </label>
          <fieldset className="row" style={{ gap: 12, border: 0, padding: 0 }} disabled={!canManage || busy}>
            <legend className="muted small">Who can open it</legend>
            <label className="check">
              <input
                type="radio"
                name="reportal-mode"
                checked={s.mode === 'PUBLIC'}
                onChange={() => void save({ enabled: s.enabled, mode: 'PUBLIC' })}
              />
              Anyone with the link
            </label>
            <label className="check">
              <input
                type="radio"
                name="reportal-mode"
                checked={s.mode === 'MEMBERS'}
                onChange={() => void save({ enabled: s.enabled, mode: 'MEMBERS' })}
              />
              Signed-in members who can see this survey
            </label>
          </fieldset>
          {s.enabled && s.url ? (
            <div className="stack" style={{ gap: 6 }}>
              <CopyField value={s.url} label="Reportal link" />
              <div className="row" style={{ gap: 8 }}>
                <a className="btn" href={s.url} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} aria-hidden="true" /> Open report
                </a>
                {canManage ? (
                  <button disabled={busy} onClick={() => void save({ enabled: true, mode: s.mode, newLink: true })}>
                    New link (the old one stops working)
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          {!canManage ? (
            <p className="muted small">Ask an administrator for the &quot;Share reportal links&quot; permission to change this.</p>
          ) : null}
        </>
      )}
      <ErrorNote error={error} />
    </section>
  );
}
