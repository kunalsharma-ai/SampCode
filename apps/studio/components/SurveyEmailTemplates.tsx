'use client';
/**
 * Settings > Email > Survey emails (ADR 0104): one template per panel brand and email kind (invitation,
 * reminders, completion, reward, cancelled, new date, closed, custom). Plain text with {{variables}}; the
 * preview is the real email HTML from the shared safe renderer, at desktop or phone width.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Monitor, RotateCcw, Send, Smartphone } from 'lucide-react';
import {
  PANEL_BRANDS,
  SURVEY_EMAIL_BRANDS,
  SURVEY_EMAIL_KINDS,
  SURVEY_EMAIL_KIND_INFO,
  SURVEY_EMAIL_VARIABLES,
  renderSurveyEmail,
  sampleSurveyEmailValues,
  surveyEmailBrand,
  surveyEmailProblems,
  surveyEmailTemplate,
  type PanelId,
  type SurveyEmailBrand,
  type SurveyEmailKind,
  type SurveyEmailSet,
  type SurveyEmailTemplate,
} from '@zapx/survey-schema';
import { api } from '@/lib/api';

interface Loaded {
  saved: SurveyEmailSet;
  own: { name: string; supportEmail: string | null };
  assetBase: string;
}

const BRAND_NAME: Record<SurveyEmailBrand, string> = {
  t2o: PANEL_BRANDS.t2o.name,
  mfr: PANEL_BRANDS.mfr.name,
  mho: PANEL_BRANDS.mho.name,
  none: 'No panel (your organization)',
};

export function SurveyEmailTemplates() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brand, setBrand] = useState<SurveyEmailBrand>('t2o');
  const [audience, setAudience] = useState<string>('');
  const [kind, setKind] = useState<SurveyEmailKind>('invitation');
  const [draft, setDraft] = useState<SurveyEmailTemplate | null>(null);
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [testTo, setTestTo] = useState('');
  const body = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    api<Loaded>('/survey-emails')
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, []);

  const saved = data ? surveyEmailTemplate(data.saved, brand, kind) : null;
  const custom = !!data?.saved[brand]?.[kind];
  // A new brand or email opens its template; saving (which changes data) keeps the editor and its note.
  const latest = useRef(data);
  latest.current = data;
  const loaded = !!data;
  useEffect(() => {
    if (latest.current) setDraft(surveyEmailTemplate(latest.current.saved, brand, kind));
    setNote(null);
  }, [loaded, brand, kind]);
  useEffect(() => setAudience(brand === 'none' ? '' : PANEL_BRANDS[brand as PanelId].audiences[0]!.id), [brand]);

  const info = useMemo(
    () =>
      data
        ? surveyEmailBrand(brand, audience || undefined, data.assetBase, { name: data.own.name, supportEmail: data.own.supportEmail })
        : null,
    [data, brand, audience],
  );
  const problems = draft ? surveyEmailProblems(draft, kind) : [];
  const rendered = useMemo(
    () =>
      draft && info
        ? renderSurveyEmail(draft, kind, info, sampleSurveyEmailValues(info), {
            link: `${data!.assetBase}/s/sample?uid=preview`,
            unsubscribeUrl: `${data!.assetBase}/api/public/unsubscribe/preview`,
          })
        : null,
    [draft, info, kind, data],
  );
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  const set = (patch: Partial<SurveyEmailTemplate>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const insert = (key: string) => {
    const el = body.current;
    const token = `{{${key}}}`;
    if (!el || !draft) return;
    const start = el.selectionStart ?? draft.body.length;
    const end = el.selectionEnd ?? start;
    set({ body: draft.body.slice(0, start) + token + draft.body.slice(end) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await api<{ saved: SurveyEmailSet }>(`/survey-emails/${brand}/${kind}`, { method: 'PUT', body: { template: draft } });
      setData((d) => (d ? { ...d, saved: r.saved } : d));
      setNote({ ok: true, text: 'Template saved.' });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    setBusy(true);
    try {
      const r = await api<{ saved: SurveyEmailSet }>(`/survey-emails/${brand}/${kind}`, { method: 'DELETE' });
      setData((d) => (d ? { ...d, saved: r.saved } : d));
      setNote({ ok: true, text: 'Back to the built-in template.' });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; message: string }>('/survey-emails/test', {
        method: 'POST',
        body: { brand, kind, audience: audience || undefined, template: draft, ...(testTo.trim() ? { to: testTo.trim() } : {}) },
      });
      setNote({ ok: r.ok, text: r.message });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p className="error">{error}</p>;
  if (!data || !draft || !rendered) return <p className="muted">Loading survey emails…</p>;

  return (
    <div className="sc-mail stack" data-testid="survey-emails">
      <div className="sc-mail-brands" role="tablist" aria-label="Panel brand">
        {SURVEY_EMAIL_BRANDS.map((b) => (
          <button
            key={b}
            type="button"
            role="tab"
            aria-selected={brand === b}
            className={`sc-mail-brand${brand === b ? ' is-on' : ''}`}
            onClick={() => setBrand(b)}
            data-brand={b}
          >
            {b === 'none' ? null : <img src={`${data.assetBase}${PANEL_BRANDS[b as PanelId].logo}`} alt="" height={22} />}
            <span>{BRAND_NAME[b]}</span>
          </button>
        ))}
      </div>
      <div className="sc-mail-grid">
        <nav className="sc-mail-kinds" aria-label="Email">
          {SURVEY_EMAIL_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`sc-mail-kind${kind === k ? ' is-on' : ''}`}
              aria-current={kind === k ? 'true' : undefined}
              onClick={() => setKind(k)}
              data-kind={k}
            >
              <strong>{SURVEY_EMAIL_KIND_INFO[k].name}</strong>
              <span className="muted small">{data.saved[brand]?.[k] ? 'Edited' : 'Built-in'}</span>
            </button>
          ))}
        </nav>
        <div className="sc-mail-edit stack">
          <p className="muted small" style={{ margin: 0 }}>
            {SURVEY_EMAIL_KIND_INFO[kind].when}
          </p>
          <label className="field">
            Subject
            <input
              value={draft.subject}
              maxLength={200}
              onChange={(e) => set({ subject: e.target.value })}
              data-testid="survey-email-subject"
            />
          </label>
          <label className="field">
            Preview text <span className="muted small">(shown after the subject in the inbox)</span>
            <input value={draft.preheader} maxLength={200} onChange={(e) => set({ preheader: e.target.value })} />
          </label>
          <label className="field">
            Heading
            <input
              value={draft.heading}
              maxLength={200}
              onChange={(e) => set({ heading: e.target.value })}
              data-testid="survey-email-heading"
            />
          </label>
          <label className="field">
            Message <span className="muted small">(plain text; a blank line starts a new paragraph)</span>
            <textarea
              ref={body}
              rows={10}
              value={draft.body}
              maxLength={4000}
              onChange={(e) => set({ body: e.target.value })}
              data-testid="survey-email-body"
            />
          </label>
          <div className="sc-mail-vars" aria-label="Insert a variable">
            {SURVEY_EMAIL_VARIABLES.map((v) => (
              <button
                key={v.key}
                type="button"
                className="sc-chip"
                onClick={() => insert(v.key)}
                title={v.optional ? 'Optional: a paragraph without a value is left out' : 'Always filled in'}
              >
                {`{{${v.key}}}`}
              </button>
            ))}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            A paragraph that uses minutes, reward, closing date or new date is left out when the survey or wave has no value for it, so
            nobody sees an empty gap. First name falls back to a friendly greeting.
          </p>
          <label className="field" style={{ maxWidth: 320 }}>
            Button text {SURVEY_EMAIL_KIND_INFO[kind].link ? '' : <span className="muted small">(this email has no survey link)</span>}
            <input
              value={draft.button}
              maxLength={60}
              onChange={(e) => set({ button: e.target.value })}
              disabled={!SURVEY_EMAIL_KIND_INFO[kind].link}
            />
          </label>
          {problems.length ? (
            <ul className="sc-mail-problems" data-testid="survey-email-problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : null}
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button
              className="primary"
              disabled={busy || !dirty || problems.length > 0}
              onClick={() => void save()}
              data-testid="survey-email-save"
            >
              Save template
            </button>
            <button disabled={busy || !custom} onClick={() => void reset()} data-testid="survey-email-reset">
              <RotateCcw size={14} aria-hidden="true" /> Use built-in template
            </button>
            <input
              className="sc-mail-to"
              type="email"
              placeholder="Send test to (default: you)"
              aria-label="Send the test email to"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
            />
            <button disabled={busy || problems.length > 0} onClick={() => void test()} data-testid="survey-email-test">
              <Send size={14} aria-hidden="true" /> Send test
            </button>
          </div>
          {note ? (
            <p className={note.ok ? 'sc-note-ok' : 'error'} role="status" data-testid="survey-email-note">
              {note.text}
            </p>
          ) : null}
        </div>
        <div className="sc-mail-preview">
          <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            {brand !== 'none' ? (
              <label className="field sc-mail-aud">
                Colours for
                <select value={audience} onChange={(e) => setAudience(e.target.value)} data-testid="survey-email-audience">
                  {PANEL_BRANDS[brand as PanelId].audiences.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span />
            )}
            <div className="sc-seg" role="group" aria-label="Preview size">
              <button
                type="button"
                aria-pressed={device === 'desktop'}
                onClick={() => setDevice('desktop')}
                data-testid="survey-email-desktop"
              >
                <Monitor size={14} aria-hidden="true" /> Desktop
              </button>
              <button type="button" aria-pressed={device === 'phone'} onClick={() => setDevice('phone')} data-testid="survey-email-phone">
                <Smartphone size={14} aria-hidden="true" /> Phone
              </button>
            </div>
          </div>
          <div className="sc-mail-inbox">
            <strong>{rendered.subject}</strong>
            <span className="muted small">{rendered.preheader}</span>
          </div>
          <iframe
            title="Email preview"
            className={`sc-mail-frame sc-mail-${device}`}
            sandbox=""
            srcDoc={rendered.html}
            data-testid="survey-email-preview"
          />
        </div>
      </div>
    </div>
  );
}
