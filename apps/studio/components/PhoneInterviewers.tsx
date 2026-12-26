'use client';
/**
 * Interviewers of a phone survey (Kunal 2026-12-26). Phone surveys only: the team's interviewers are
 * listed with a tick box each, and an administrator can add a new interviewer (a sign-in for the
 * SampCode Android app) right here. Shown on the launch pop-up when "Phone survey" is chosen, on the
 * phone card of the published panel and Share & manage, and in Fieldwork > Calls.
 *
 * - mode "live": each tick is saved at once (the survey is already a phone survey).
 * - mode "pick": the ticks are only collected (`selected` / `onChange`); the launch pop-up assigns
 *   them once the survey is published and in the phone app.
 */
import { useCallback, useEffect, useState } from 'react';
import { UserPlus, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';

export interface PhoneInterviewer {
  id: string;
  name: string;
  email: string;
  assigned: boolean;
}
interface Listing {
  interviewers: PhoneInterviewer[];
  canAddInterviewers: boolean;
}

type Props = { surveyId: string; readOnly?: boolean } & (
  { mode: 'live'; onChanged?: (names: string[]) => void } | { mode: 'pick'; selected: string[]; onChange: (ids: string[]) => void }
);

export function PhoneInterviewers(props: Props) {
  const { surveyId, readOnly } = props;
  const [data, setData] = useState<Listing | null>(null);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Listing>(`/surveys/${surveyId}/phone/interviewers`));
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);
  useEffect(() => {
    void load();
  }, [load]);
  // Pick mode starts from the interviewers already assigned (a survey taken out of the phone app keeps them).
  const pick = props.mode === 'pick' ? props : null;
  useEffect(() => {
    if (!pick || !data || pick.selected.length) return;
    const already = data.interviewers.filter((i) => i.assigned).map((i) => i.id);
    if (already.length) pick.onChange(already);
    // Only once the list has loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const isOn = (i: PhoneInterviewer) => (pick ? pick.selected.includes(i.id) : i.assigned);

  const toggle = async (i: PhoneInterviewer, on: boolean) => {
    setNote(null);
    setError(null);
    if (pick) return pick.onChange(on ? [...pick.selected, i.id] : pick.selected.filter((x) => x !== i.id));
    if (!data) return;
    const ids = data.interviewers.filter((x) => (x.id === i.id ? on : x.assigned)).map((x) => x.id);
    setData({ ...data, interviewers: data.interviewers.map((x) => (x.id === i.id ? { ...x, assigned: on } : x)) });
    setBusy(true);
    try {
      const next = await api<Listing>(`/surveys/${surveyId}/phone/interviewers`, { method: 'PUT', body: { interviewerIds: ids } });
      setData(next);
      if (props.mode === 'live') props.onChanged?.(next.interviewers.filter((x) => x.assigned).map((x) => x.name));
    } catch (e) {
      setError(e);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const r = await api<Listing & { interviewer: PhoneInterviewer }>(`/surveys/${surveyId}/phone/interviewers`, {
        body: { ...form, assign: !pick },
      });
      setData(r);
      if (pick) pick.onChange([...pick.selected, r.interviewer.id]);
      else if (props.mode === 'live') props.onChanged?.(r.interviewers.filter((x) => x.assigned).map((x) => x.name));
      setNote(`${r.interviewer.name} was added as an interviewer. They sign in to the SampCode Android app with ${r.interviewer.email}.`);
      setForm({ name: '', email: '', password: '' });
      setAdding(false);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const count = data ? data.interviewers.filter(isOn).length : 0;
  return (
    <div className="stack sc-phone-interviewers" data-testid="phone-interviewers">
      <div className="row" style={{ gap: 8 }}>
        <strong>
          <Users size={15} aria-hidden="true" /> Interviewers
        </strong>
        <InfoTip k="section.phoneInterviewers" />
        <span className="muted small" data-testid="phone-interviewers-count">
          {count === 1 ? '1 assigned' : `${count} assigned`}
        </span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Only the interviewers ticked here see this survey in the SampCode Android app and can call respondents for it. Each interview is
        saved with the interviewer&apos;s name.
      </p>
      {data === null ? (
        error ? null : (
          <p className="muted small">Loading interviewers…</p>
        )
      ) : data.interviewers.length === 0 ? (
        <p className="small warn-text" style={{ margin: 0 }}>
          No interviewers yet.{' '}
          {data.canAddInterviewers ? 'Add one below.' : 'Ask an administrator to add team members with the interviewer role.'}
        </p>
      ) : (
        <ul className="sc-interviewer-list" aria-label="Interviewers">
          {data.interviewers.map((i) => (
            <li key={i.id}>
              <label className="check">
                <input
                  type="checkbox"
                  checked={isOn(i)}
                  disabled={readOnly || (busy && !pick)}
                  onChange={(e) => void toggle(i, e.target.checked)}
                  aria-label={`Assign ${i.name}`}
                />
                <span className="sc-iv-name">{i.name}</span> <span className="muted small mono sc-iv-email">{i.email}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {note ? (
        <p role="status" className="ok-text small" style={{ margin: 0 }}>
          {note}
        </p>
      ) : null}
      {readOnly || !data?.canAddInterviewers ? null : adding ? (
        <div className="stack sc-interviewer-form" data-testid="phone-interviewer-form">
          <div className="row" style={{ gap: 8 }}>
            <input
              aria-label="Interviewer name"
              placeholder="Full name"
              value={form.name}
              maxLength={120}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              aria-label="Interviewer email"
              type="email"
              placeholder="Email (their sign-in)"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <input
              aria-label="Interviewer password"
              type="password"
              autoComplete="new-password"
              placeholder="Password (10+ characters)"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className="primary"
              disabled={busy || !form.name.trim() || !form.email.trim() || form.password.length < 10}
              onClick={() => void add()}
              data-testid="phone-interviewer-save"
            >
              Add interviewer
            </button>
            <button type="button" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <span className="muted small">Added to your team with the interviewer role{pick ? '' : ' and assigned to this survey'}.</span>
          </div>
        </div>
      ) : (
        <div>
          <button type="button" onClick={() => setAdding(true)} data-testid="phone-interviewer-add">
            <UserPlus size={14} aria-hidden="true" /> Add interviewer
          </button>
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
