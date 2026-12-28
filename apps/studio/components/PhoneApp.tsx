'use client';
/**
 * The phone app (ADR 0059), studio side:
 * - PhoneAppCard: the survey's call recording option and the "Phone" button (published panel and
 *   Share & manage). The button opens Fieldwork > Calls with the add-to-phone-app pop-up.
 * - AddToPhoneAppDialog: the confirmation pop-up that adds a published survey to the phone app.
 * - PhoneAppSurveys: Fieldwork > Calls list of phone-app surveys with status, calls and recordings.
 * - LaunchModeDialog: Kunal 2026-12-26: every survey is launched either online or by phone, chosen at its first publish.
 * - phoneSurveyHref: where the phone button goes once a survey is a phone survey (its row in Fieldwork > Calls).
 * Interviewers of a phone survey are picked with PhoneInterviewers on each of these (Kunal 2026-12-26).
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Globe, Mic, Phone, Smartphone } from 'lucide-react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import { PhoneInterviewers } from '@/components/PhoneInterviewers';
import { LaunchCountry, saveLaunchCountry, useLaunchCountryNeeded, type LaunchCountryValue } from '@/components/LaunchCountry';

export const DEFAULT_RECORDING_NOTICE = 'This call is recorded for quality and training purposes.';

export interface PhoneState {
  surveyId: string;
  name: string;
  status: string;
  published: boolean;
  inPhoneApp: boolean;
  addedAt: string | null;
  recordCalls: boolean;
  recordCallsSaved: boolean;
  recordingNotice: string | null;
  dialerAvailable: boolean;
}

/** Fieldwork > Calls, opened on this survey's calls. */
export const phoneSurveyHref = (surveyId: string) => `/calls?survey=${encodeURIComponent(surveyId)}`;

const STATUS_LABEL: Record<string, string> = { DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'Hold', CLOSED: 'Closed' };
export const surveyStatusLabel = (s: string) => STATUS_LABEL[s] ?? s.toLowerCase();

/** Call recording option + the Phone button. */
export function PhoneAppCard({ surveyId, readOnly, compact }: { surveyId: string; readOnly?: boolean; compact?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<PhoneState | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await api<PhoneState>(`/surveys/${surveyId}/phone`);
      setState(s);
      setNotice(s.recordingNotice ?? '');
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const s = await api<PhoneState>(`/surveys/${surveyId}/phone`, { method: 'PUT', body });
      setState(s);
      // Only a saved notice replaces the box; switching recording must not wipe what is being typed.
      if ('recordingNotice' in body) setNotice(s.recordingNotice ?? '');
    } catch (e) {
      setError(e);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!state) return error ? <ErrorNote error={error} /> : null;
  return (
    <section className={`panel stack sc-phone-card${compact ? ' sc-phone-compact' : ''}`} data-testid="phone-app-card">
      <h3 style={{ margin: 0 }}>
        <Smartphone size={16} aria-hidden="true" /> Phone interviews
        <InfoTip k="section.phoneApp" />
      </h3>
      <label className="check">
        <input
          type="checkbox"
          checked={state.recordCallsSaved}
          disabled={readOnly || busy || (!state.dialerAvailable && !state.recordCallsSaved)}
          onChange={(e) => {
            const recordCalls = e.target.checked;
            // Shown at once; the saved state replaces it (or the error puts it back).
            setState({ ...state, recordCallsSaved: recordCalls });
            void save({ recordCalls });
          }}
          data-testid="record-calls"
        />
        <Mic size={14} aria-hidden="true" /> Record phone calls
      </label>
      {!state.dialerAvailable ? (
        <p className="small warn-text" style={{ margin: 0 }} data-testid="record-needs-dialer">
          Call recording needs the SampCode dialer: an administrator turns on Twilio in Settings &gt; Integrations. Android does not let
          apps record ordinary phone calls, so the dialer records both sides and keeps the recording with the response.
        </p>
      ) : state.recordCallsSaved ? (
        <>
          <label className="field">
            Recording notice (read to the respondent before they are connected)
            <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
              <input
                value={notice}
                maxLength={300}
                style={{ flex: 1, minWidth: 0 }}
                placeholder={DEFAULT_RECORDING_NOTICE}
                disabled={readOnly}
                onChange={(e) => setNotice(e.target.value)}
              />
              {notice !== (state.recordingNotice ?? '') ? (
                <button type="button" disabled={busy} onClick={() => void save({ recordingNotice: notice.trim() || null })}>
                  Save notice
                </button>
              ) : null}
            </span>
          </label>
          <p className="small muted" style={{ margin: 0 }}>
            Calls ring the interviewer&apos;s phone first, then the respondent, whose number stays hidden. Each recording is kept with its
            response.
          </p>
        </>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          Calls are not recorded. Interviewers dial the number themselves.
        </p>
      )}
      {state.inPhoneApp ? <PhoneInterviewers mode="live" surveyId={surveyId} readOnly={readOnly} /> : null}
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={!state.published}
          onClick={() => router.push(state.inPhoneApp ? phoneSurveyHref(surveyId) : `/calls?add=${encodeURIComponent(surveyId)}`)}
          data-testid="phone-button"
        >
          <Phone size={15} aria-hidden="true" /> Phone
        </button>
        <span className="small muted">
          {!state.published
            ? 'Publish the survey first, then add it to the phone app.'
            : state.inPhoneApp
              ? 'In the phone app. Open Fieldwork calls to see its calls and recordings.'
              : 'Add this survey to the phone app in Fieldwork calls.'}
        </span>
      </div>
      <ErrorNote error={error} />
    </section>
  );
}

/** The confirmation pop-up: add a published survey to the phone app (choose the survey when none is given). */
export function AddToPhoneAppDialog({ surveyId, onClose, onAdded }: { surveyId: string | null; onClose: () => void; onAdded: () => void }) {
  const titleId = useId();
  const [choices, setChoices] = useState<Array<{ id: string; name: string; status: string }> | null>(null);
  const [picked, setPicked] = useState(surveyId ?? '');
  const [state, setState] = useState<PhoneState | null>(null);
  const [record, setRecord] = useState(false);
  const [interviewerIds, setInterviewerIds] = useState<string[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (surveyId) return;
    void api<{ items: Array<{ id: string; name: string; status: string; published: boolean }> }>('/surveys?pageSize=100').then(
      (r) => setChoices(r.items.filter((s) => s.published)),
      setError,
    );
  }, [surveyId]);
  useEffect(() => {
    setInterviewerIds([]);
    if (!picked) return setState(null);
    void api<PhoneState>(`/surveys/${picked}/phone`).then((s) => {
      setState(s);
      setRecord(s.recordCallsSaved && s.dialerAvailable);
    }, setError);
  }, [picked]);

  const confirm = async () => {
    if (!state) return;
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { enabled: true };
      if (state.dialerAvailable && record !== state.recordCallsSaved) body.recordCalls = record;
      await api(`/surveys/${state.surveyId}/phone`, { method: 'PUT', body });
      await api(`/surveys/${state.surveyId}/phone/interviewers`, { method: 'PUT', body: { interviewerIds } });
      onAdded();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal panel stack" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="phone-add-dialog">
        <h2 id={titleId} style={{ margin: 0 }}>
          <Smartphone size={18} aria-hidden="true" /> Add survey to the phone app?
        </h2>
        {!surveyId ? (
          <label className="field">
            Survey
            <select value={picked} onChange={(e) => setPicked(e.target.value)} data-testid="phone-add-survey">
              <option value="">Choose a published survey…</option>
              {(choices ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({surveyStatusLabel(s.status)})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {state ? (
          state.inPhoneApp ? (
            <p role="status" className="ok-text" style={{ margin: 0 }}>
              <strong>{state.name}</strong> is already in the phone app.
            </p>
          ) : !state.published ? (
            <p className="warn-text" style={{ margin: 0 }}>
              <strong>{state.name}</strong> is not published yet. Publish it first.
            </p>
          ) : (
            <>
              <p style={{ margin: 0 }}>
                <strong>{state.name}</strong> ({surveyStatusLabel(state.status)}) will appear in the SampCode Android app for interviewers
                assigned to it. They type in the respondent&apos;s name and number, call, run the survey and save the outcome.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={record}
                  disabled={!state.dialerAvailable}
                  onChange={(e) => setRecord(e.target.checked)}
                  data-testid="phone-add-record"
                />
                Record calls (through the SampCode dialer)
              </label>
              {!state.dialerAvailable ? (
                <p className="small warn-text" style={{ margin: 0 }}>
                  Recording is off: turn on Twilio in Settings &gt; Integrations to record calls.
                </p>
              ) : null}
              <PhoneInterviewers
                key={state.surveyId}
                mode="pick"
                surveyId={state.surveyId}
                selected={interviewerIds}
                onChange={setInterviewerIds}
              />
            </>
          )
        ) : null}
        <ErrorNote error={error} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>
            {state?.inPhoneApp ? 'Close' : 'Cancel'}
          </button>
          {state && !state.inPhoneApp && state.published ? (
            <button type="button" className="primary" disabled={busy} onClick={() => void confirm()} data-testid="phone-add-confirm">
              Yes, add to phone app
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface OverviewRow {
  id: string;
  name: string;
  status: string;
  addedAt: string;
  calls: number;
  interviewed: number;
  callbacks: number;
  recordings: number;
  interviewers: string[];
  lastCallAt: string | null;
  recordCalls: boolean;
}
interface PhoneCallRow {
  id: string;
  code: string;
  name: string | null;
  phoneHint: string;
  note: string | null;
  interviewer: string | null;
  state: 'in_call' | 'interviewed' | 'callback' | 'retry' | 'closed';
  lastDisposition: string | null;
  attempts: number;
  nextCallAt: string | null;
  startedAt: string;
  updatedAt: string;
  response: { id: string; uid: string; status: string } | null;
  talkSeconds: number | null;
  recording: { status: string; url: string | null; talkSeconds: number | null } | null;
}
const CALL_STATE: Record<PhoneCallRow['state'], string> = {
  in_call: 'On a call',
  interviewed: 'Interviewed',
  callback: 'Call back',
  retry: 'Try again',
  closed: 'Closed',
};
const RECORDING: Record<string, string> = {
  none: 'Not recorded',
  pending: 'Saving…',
  discarded: 'Not kept (no interview)',
  failed: 'Could not be saved',
};
const words = (s: string) => s.replace(/_/g, ' ');

/** Fieldwork > Calls: every phone-app survey with status, calls and recordings; add more with confirmation. */
export function PhoneAppSurveys({
  addSurveyId,
  focusSurveyId = null,
  canEdit,
}: {
  addSurveyId: string | null;
  /** Open this survey's calls and scroll to it (the survey top bar's phone button). */
  focusSurveyId?: string | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<OverviewRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(focusSurveyId);
  const focused = useRef(false);
  const [calls, setCalls] = useState<PhoneCallRow[] | null>(null);
  const [adding, setAdding] = useState<{ surveyId: string | null } | null>(addSurveyId && canEdit ? { surveyId: addSurveyId } : null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<OverviewRow[]>('/phone/overview'));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (!focusSurveyId || focused.current || !rows?.some((r) => r.id === focusSurveyId)) return;
    focused.current = true;
    document.querySelector(`[data-testid="phone-survey-${CSS.escape(focusSurveyId)}"]`)?.scrollIntoView({ block: 'center' });
  }, [rows, focusSurveyId]);
  useEffect(() => {
    if (!open) return setCalls(null);
    setCalls(null);
    void api<PhoneCallRow[]>(`/surveys/${open}/phone/calls`).then(setCalls, setError);
  }, [open]);

  const closeDialog = () => {
    setAdding(null);
    if (addSurveyId) router.replace('/calls');
  };
  const remove = async (row: OverviewRow) => {
    setError(null);
    try {
      await api(`/surveys/${row.id}/phone`, { method: 'PUT', body: { enabled: false } });
      setNote(`${row.name} was taken out of the phone app.`);
      if (open === row.id) setOpen(null);
      await load();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <section className="panel stack" data-testid="phone-app-surveys">
      <div className="row">
        <h2 style={{ margin: 0 }}>
          <Smartphone size={18} aria-hidden="true" /> Phone app surveys
          <InfoTip k="section.phoneAppSurveys" />
        </h2>
        <div style={{ flex: 1 }} />
        {canEdit ? (
          <button type="button" className="primary" onClick={() => setAdding({ surveyId: null })} data-testid="phone-add-open">
            + Add survey to phone app
          </button>
        ) : null}
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Surveys interviewers run from the SampCode Android app. Each call shows its outcome, the interview and, when calls are recorded, the
        recording.
      </p>
      {note ? (
        <p role="status" className="ok-text small" style={{ margin: 0 }}>
          {note}
        </p>
      ) : null}
      <ErrorNote error={error} />
      {rows === null ? null : rows.length === 0 ? (
        <p className="muted">
          No survey is in the phone app yet. Publish a survey, then use its Phone button or “Add survey to phone app”.
        </p>
      ) : (
        <table className="data">
          <thead>
            <tr>
              <th>Survey</th>
              <th>Status</th>
              <th>Recording</th>
              <th>Interviewers</th>
              <th>Calls</th>
              <th>Interviewed</th>
              <th>Call backs</th>
              <th>Recordings</th>
              <th>Last call</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr data-testid={`phone-survey-${r.id}`} className={r.id === focusSurveyId ? 'sc-phone-focus' : undefined}>
                  <td>
                    <Link href={`/surveys/${r.id}`}>{r.name}</Link>
                  </td>
                  <td>
                    <span className={`badge ${r.status.toLowerCase()}`}>{surveyStatusLabel(r.status)}</span>
                  </td>
                  <td>{r.recordCalls ? 'On' : 'Off'}</td>
                  <td className="small" data-testid="phone-survey-interviewers">
                    {r.interviewers.length ? r.interviewers.join(', ') : <span className="warn-text">None assigned</span>}
                  </td>
                  <td>{r.calls}</td>
                  <td>{r.interviewed}</td>
                  <td>{r.callbacks}</td>
                  <td>{r.recordings}</td>
                  <td className="small">{r.lastCallAt ? new Date(r.lastCallAt).toLocaleString() : '—'}</td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
                      {open === r.id ? 'Hide calls' : 'View calls'}
                    </button>
                    {canEdit ? (
                      <button
                        type="button"
                        className="link"
                        onClick={() => void remove(r)}
                        aria-label={`Take ${r.name} out of the phone app`}
                      >
                        Remove
                      </button>
                    ) : null}
                  </td>
                </tr>
                {open === r.id ? (
                  <tr>
                    <td colSpan={10}>
                      <PhoneInterviewers
                        mode="live"
                        surveyId={r.id}
                        readOnly={!canEdit}
                        onChanged={(names) => setRows((all) => all?.map((x) => (x.id === r.id ? { ...x, interviewers: names } : x)) ?? all)}
                      />
                      <PhoneCalls calls={calls} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {adding ? (
        <AddToPhoneAppDialog
          surveyId={adding.surveyId}
          onClose={closeDialog}
          onAdded={() => {
            closeDialog();
            setNote('The survey is in the phone app. Assigned interviewers see it in the Android app.');
            void load();
          }}
        />
      ) : null}
    </section>
  );
}

function PhoneCalls({ calls }: { calls: PhoneCallRow[] | null }) {
  if (calls === null) return <p className="muted small">Loading calls…</p>;
  if (calls.length === 0) return <p className="muted small">No calls yet.</p>;
  return (
    <table className="data" data-testid="phone-calls">
      <thead>
        <tr>
          <th>Started</th>
          <th>Respondent</th>
          <th>Interviewer</th>
          <th>Status</th>
          <th>Interview</th>
          <th>Recording</th>
        </tr>
      </thead>
      <tbody>
        {calls.map((c) => (
          <tr key={c.id}>
            <td className="small">{new Date(c.startedAt).toLocaleString()}</td>
            <td>
              {c.name ?? c.code} <span className="muted small">{c.phoneHint}</span>
              {c.note ? <div className="muted small">{c.note}</div> : null}
            </td>
            <td>{c.interviewer ?? '—'}</td>
            <td>
              {CALL_STATE[c.state]}
              {c.lastDisposition && c.state !== 'interviewed' ? <span className="muted small"> · {words(c.lastDisposition)}</span> : null}
              {c.nextCallAt ? <div className="muted small">at {new Date(c.nextCallAt).toLocaleString()}</div> : null}
            </td>
            <td className="small">
              {c.response ? (
                <>
                  <span className="mono">{c.response.uid}</span>{' '}
                  <span className={`badge ${c.response.status.toLowerCase()}`}>{words(c.response.status.toLowerCase())}</span>
                </>
              ) : (
                '—'
              )}
            </td>
            <td>
              {c.recording?.url ? (
                <audio controls preload="none" src={c.recording.url} aria-label={`Recording of the call with ${c.name ?? c.code}`} />
              ) : (
                <span className="muted small">{c.recording ? (RECORDING[c.recording.status] ?? c.recording.status) : 'Not recorded'}</span>
              )}
              {c.talkSeconds ? <div className="muted small">{c.talkSeconds} s talk time</div> : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type LaunchMode = 'online' | 'phone';

/**
 * Kunal 2026-12-26: a survey is launched either online or as a phone survey. Asked at the first
 * publish; a phone launch also adds the survey to the phone app and opens its calls. Choosing
 * "Phone survey" lists the interviewers to assign (and lets an administrator add one); the survey
 * top bar's phone icon opens it with `phoneOnly`.
 */
export function LaunchModeDialog({
  surveyId,
  projectId,
  name,
  published = false,
  phoneOnly = false,
  onChoose,
  onClose,
}: {
  surveyId: string;
  projectId?: string;
  name: string;
  /** Already published (the phone icon on a live survey): the button only launches by phone. */
  published?: boolean;
  phoneOnly?: boolean;
  onChoose: (m: LaunchMode, interviewerIds: string[]) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [mode, setMode] = useState<LaunchMode>(phoneOnly ? 'phone' : 'online');
  const [interviewerIds, setInterviewerIds] = useState<string[]>([]);
  // The first launch needs a country (Kunal, 2026-12-28, ADR 0064).
  const { needed: countryNeeded } = useLaunchCountryNeeded(surveyId, published);
  const [country, setCountry] = useState<LaunchCountryValue>({ code: '', target: null, vendorIds: [], linkMode: 'COMMON' });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const confirmLaunch = async () => {
    if (countryNeeded) {
      setSaving(true);
      setSaveError(null);
      try {
        await saveLaunchCountry(surveyId, country);
      } catch (e) {
        setSaveError(e);
        return;
      } finally {
        setSaving(false);
      }
    }
    onChoose(mode, mode === 'phone' ? interviewerIds : []);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const option = (m: LaunchMode, Icon: typeof Globe, title: string, text: string) => (
    <label className={`sc-launch-option${mode === m ? ' is-on' : ''}`}>
      <input type="radio" name="launch-mode" value={m} checked={mode === m} onChange={() => setMode(m)} data-testid={`launch-${m}`} />
      <Icon size={20} aria-hidden="true" />
      <span>
        <strong>{title}</strong>
        <span className="small muted">{text}</span>
      </span>
    </label>
  );
  return (
    <div className="nx-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="nx-modal panel stack" role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="launch-mode-dialog">
        <h2 id={titleId} style={{ margin: 0 }}>
          {phoneOnly ? `Launch “${name}” as a phone survey?` : `How will you launch “${name}”?`}
        </h2>
        <p className="muted" style={{ margin: 0 }}>
          {phoneOnly
            ? `${published ? 'It is' : 'The survey is published now and'} added to the phone app: the interviewers you tick below call respondents and run it from the SampCode Android app. Fieldwork calls opens next.`
            : 'Every survey is launched either online or by phone.'}
        </p>
        {phoneOnly ? null : (
          <div className="stack" role="radiogroup" aria-labelledby={titleId}>
            {option('online', Globe, 'Online', 'Respondents fill it in themselves through its survey and vendor links.')}
            {option(
              'phone',
              Phone,
              'Phone survey',
              'Interviewers call respondents and run it from the SampCode Android app. Opens Fieldwork calls after publishing.',
            )}
          </div>
        )}
        {countryNeeded ? <LaunchCountry surveyId={surveyId} projectId={projectId} value={country} onChange={setCountry} /> : null}
        {mode === 'phone' ? (
          <div className="panel sc-launch-interviewers">
            <PhoneInterviewers mode="pick" surveyId={surveyId} selected={interviewerIds} onChange={setInterviewerIds} />
          </div>
        ) : null}
        <ErrorNote error={saveError} />
        {countryNeeded && !country.code ? (
          <p className="small warn-text" role="status" style={{ margin: 0 }} data-testid="launch-country-hint">
            Choose a country to launch this survey.
          </p>
        ) : null}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void confirmLaunch()}
            disabled={countryNeeded === null || saving || (countryNeeded && !country.code)}
            data-testid="launch-confirm"
          >
            {mode === 'online'
              ? 'Publish online'
              : published
                ? 'Yes, launch by phone'
                : phoneOnly
                  ? 'Publish and launch by phone'
                  : 'Publish as phone survey'}
          </button>
        </div>
      </div>
    </div>
  );
}
