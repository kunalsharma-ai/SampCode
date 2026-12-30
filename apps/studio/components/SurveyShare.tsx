'use client';
/**
 * The survey's permanent links and who they let in (2026-12 revamp).
 *
 * Every survey has one public URL (`/s/<survey id>`), optionally a custom one (`/s/<ending>`), and a
 * permanent test link. They come from the server, never from this browser, and they do not change when
 * the survey is saved, edited, republished, paused or reopened.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Code2, Copy, Download, ExternalLink, FlaskConical, Link2, Lock, Mail, QrCode, Share2 } from 'lucide-react';
import { api } from '@/lib/api';
import { CopyField, ErrorNote, copyText } from '@/components/Shell';

export interface SurveyLinkInfo {
  surveyId: string;
  published: boolean;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  archived: boolean;
  publicUrl: string;
  customUrl: string | null;
  /** The survey link ending with the custom end variable (`…?pid=`); null when none is set. Older servers leave it out. */
  idUrl?: string | null;
  testUrl: string;
  slug: string | null;
  embedHtml: string;
  access: {
    open: boolean;
    hasPassword: boolean;
    startsAt: string | null;
    endsAt: string | null;
    responseLimit: number | null;
    onePerDevice: boolean;
    completeRedirectUrl: string | null;
    /** Custom end variable of the survey link (`pid`). Older servers leave it out. */
    endParam?: string | null;
  };
  live: Array<{
    vendorId: string;
    vendor: string;
    code: string;
    integration: string;
    /** Respondent id variable the links end with (uid, pid…). Older servers leave it out. */
    idParam?: string;
    /** The panel's placeholder after the respondent id variable, or null. Older servers leave it out. */
    idMacro?: string | null;
    /** Active / Hold / Closed (ADR 0067). Older servers leave it out (= Active). */
    status?: 'ACTIVE' | 'HOLD' | 'CLOSED';
    template: string;
    /** Live link plus the test key, before the respondent id. Older servers leave it out. */
    testTemplate?: string;
  }>;
  /** Multi-country survey (ADR 0061): the link mode and each country's links. Older servers leave it out. */
  countries?: {
    linkMode: 'COMMON' | 'PER_COUNTRY';
    list: Array<{ code: string; name: string; publicUrl: string; testUrl: string; live: SurveyLinkInfo['live'] }>;
  };
}

/**
 * One vendor's live link and test link, one under the other (Kunal, 2026-12-11). Both have the same
 * address; the test link only adds `&test=<key>` before the respondent id, which is always last.
 */
export function VendorLinkPair({ link }: { link: SurveyLinkInfo['live'][number] }) {
  const idParam = link.idParam ?? 'uid';
  return (
    <div className="stack sc-vendor-links" style={{ gap: 4 }} data-testid="live-link">
      <span className="small">
        <strong>{link.vendor}</strong> <span className="mono muted">vid={link.code}</span>{' '}
        <span className="muted">
          · respondent id last:{' '}
          <span className="mono">
            {idParam}={link.idMacro ?? ''}
          </span>
        </span>
        {link.status === 'HOLD' || link.status === 'CLOSED' ? (
          <>
            {' '}
            <span className={`badge ${link.status === 'HOLD' ? 'warn' : 'bad'}`} data-testid="vendor-link-status">
              {link.status === 'HOLD' ? 'On hold: new respondents turned away' : 'Closed: new respondents turned away'}
            </span>
          </>
        ) : null}
      </span>
      <span className="muted small">Live link (give it to the vendor)</span>
      <CopyField label={`Live link for ${link.vendor}`} value={link.template} />
      {link.testTemplate ? (
        <div className="stack" style={{ gap: 2 }} data-testid="vendor-test-link">
          <span className="muted small">
            Test link (same link with <span className="mono">&amp;test=…</span>: flagged as test, kept out of quotas, never redirects)
          </span>
          <CopyField label={`Test link for ${link.vendor}`} value={link.testTemplate} />
        </div>
      ) : null}
    </div>
  );
}

/** Load the survey's links; `reload` after a change. */
export function useSurveyLinks(surveyId: string) {
  const [links, setLinks] = useState<SurveyLinkInfo | null>(null);
  const [error, setError] = useState<unknown>(null);
  const reload = useCallback(async () => {
    try {
      setLinks(await api<SurveyLinkInfo>(`/surveys/${surveyId}/links`));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [surveyId]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { links, setLinks, error, reload };
}

/** Why the public link does or does not let respondents in right now, in one line. */
export function linkState(l: SurveyLinkInfo): { tone: 'ok' | 'warn' | 'off'; text: string } {
  if (l.archived) return { tone: 'off', text: 'Archived: the link turns everyone away until you restore the survey.' };
  if (!l.published) return { tone: 'warn', text: 'Draft: the link is ready to share and starts accepting responses once you publish.' };
  if (!l.access.open) return { tone: 'off', text: 'The open link is off: only vendor links and test links work.' };
  if (l.status === 'PAUSED') return { tone: 'warn', text: 'Paused: the link turns new respondents away until you resume.' };
  if (l.status === 'CLOSED') return { tone: 'off', text: 'Closed: the link turns new respondents away until you reopen.' };
  if (l.status === 'INVOICING') return { tone: 'off', text: 'Invoicing: fieldwork is over and the link turns new respondents away.' };
  const now = Date.now();
  if (l.access.startsAt && Date.parse(l.access.startsAt) > now)
    return { tone: 'warn', text: `Scheduled: opens ${new Date(l.access.startsAt).toLocaleString()}.` };
  if (l.access.endsAt && Date.parse(l.access.endsAt) <= now) return { tone: 'off', text: 'The end date has passed: the link is closed.' };
  return { tone: 'ok', text: 'Live: anyone with the link can answer.' };
}

/** Compact bar with the survey's permanent link, shown at the top of the survey workspace. */
export function SurveyLinkBar({ links, onShare }: { links: SurveyLinkInfo; onShare: () => void }) {
  // With a custom end variable the link ends with it (…?pid=), ready for the respondent's id.
  const url = links.idUrl ?? links.customUrl ?? links.publicUrl;
  const [copied, setCopied] = useState<string | null>(null);
  const st = linkState(links);
  const copy = async (what: string, v: string) => {
    if (await copyText(v)) {
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    }
  };
  return (
    <div className={`sc-linkbar sc-linkbar-${st.tone}`} data-testid="survey-link-bar">
      <span className="sc-linkbar-icon" aria-hidden="true">
        <Link2 size={16} />
      </span>
      <div className="sc-linkbar-main">
        <span className="sc-linkbar-label">Survey link</span>
        <a className="sc-linkbar-url mono" href={url} target="_blank" rel="noreferrer" data-testid="survey-public-url" title={st.text}>
          {url}
        </a>
        <span className="sc-linkbar-state small">{st.text}</span>
      </div>
      <div className="sc-linkbar-actions">
        <button type="button" onClick={() => void copy('link', url)} data-testid="copy-survey-link">
          <Copy size={14} aria-hidden="true" /> {copied === 'link' ? 'Copied' : 'Copy'}
        </button>
        <a className="btn" href={url} target="_blank" rel="noreferrer">
          <ExternalLink size={14} aria-hidden="true" /> Open
        </a>
        <a
          className="btn"
          href={links.testUrl}
          target="_blank"
          rel="noreferrer"
          data-testid="open-test-link"
          title="Try the survey: test answers are flagged and kept out of reports"
        >
          <FlaskConical size={14} aria-hidden="true" /> Test
        </a>
        <button type="button" className="primary" onClick={onShare}>
          <Share2 size={14} aria-hidden="true" /> Share
        </button>
      </div>
    </div>
  );
}

/** Text the share buttons send. */
function shareTargets(url: string, title: string) {
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return [
    { key: 'email', label: 'Email', href: `mailto:?subject=${t}&body=${encodeURIComponent(`${title}\n\n${url}`)}` },
    { key: 'whatsapp', label: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
    { key: 'linkedin', label: 'LinkedIn', href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { key: 'x', label: 'X', href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { key: 'facebook', label: 'Facebook', href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { key: 'telegram', label: 'Telegram', href: `https://t.me/share/url?url=${u}&text=${t}` },
  ];
}

function QrPanel({ url, name }: { url: string; name: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [png, setPng] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then((s) => !cancelled && setSvg(s));
    void QRCode.toDataURL(url, { margin: 2, width: 720, errorCorrectionLevel: 'M' }).then((p) => !cancelled && setPng(p));
    return () => {
      cancelled = true;
    };
  }, [url]);
  const file = name.replace(/[^A-Za-z0-9-_]+/g, '-').slice(0, 60) || 'survey';
  return (
    <div className="sc-qr">
      {/* The SVG comes from the QR library, made from our own URL: no user HTML. */}
      {svg ? <div className="sc-qr-img" role="img" aria-label={`QR code for ${url}`} dangerouslySetInnerHTML={{ __html: svg }} /> : null}
      <div className="row" style={{ gap: 8 }}>
        {png ? (
          <a className="btn" href={png} download={`${file}-qr.png`}>
            <Download size={14} aria-hidden="true" /> PNG
          </a>
        ) : null}
        {svg ? (
          <a className="btn" href={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} download={`${file}-qr.svg`}>
            <Download size={14} aria-hidden="true" /> SVG
          </a>
        ) : null}
      </div>
    </div>
  );
}

const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

/** Who the open link lets in: on/off, password, dates, limit, one per device, redirect, custom ending. */
function AccessSettings({ links, readOnly, onSaved }: { links: SurveyLinkInfo; readOnly: boolean; onSaved: (l: SurveyLinkInfo) => void }) {
  const a = links.access;
  const [open, setOpen] = useState(a.open);
  const [slug, setSlug] = useState(links.slug ?? '');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const [startsAt, setStartsAt] = useState(toLocalInput(a.startsAt));
  const [endsAt, setEndsAt] = useState(toLocalInput(a.endsAt));
  const [limit, setLimit] = useState(a.responseLimit ? String(a.responseLimit) : '');
  const [onePerDevice, setOnePerDevice] = useState(a.onePerDevice);
  const [redirect, setRedirect] = useState(a.completeRedirectUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const out = await api<SurveyLinkInfo>(`/surveys/${links.surveyId}/access`, {
        method: 'PUT',
        body: {
          open,
          slug: slug.trim() || null,
          ...(removePassword ? { password: null } : password ? { password } : {}),
          startsAt: fromLocalInput(startsAt),
          endsAt: fromLocalInput(endsAt),
          responseLimit: limit ? Number(limit) : null,
          onePerDevice,
          completeRedirectUrl: redirect.trim() || null,
        },
      });
      setPassword('');
      setRemovePassword(false);
      setSaved(true);
      onSaved(out);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const base = links.publicUrl.slice(0, links.publicUrl.lastIndexOf('/') + 1);
  return (
    <form
      className="stack sc-access"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={readOnly || busy} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <label className="sc-switch">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} data-testid="open-link-toggle" />
          <span>
            <strong>Open link</strong>
            <span className="muted small"> anyone with the link can answer (each visitor is a new anonymous respondent)</span>
          </span>
        </label>
        <label className="field">
          Custom URL ending (optional)
          <span className="sc-slug">
            <span className="mono muted small">{base}</span>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
              placeholder="customer-feedback-2027"
              maxLength={60}
              data-testid="slug-input"
            />
          </span>
          <span className="muted small">The permanent link with the survey ID keeps working too.</span>
        </label>
        <div className="grid2">
          <label className="field">
            <span>
              <Lock size={13} aria-hidden="true" /> Password {a.hasPassword ? <span className="badge">set</span> : null}
            </span>
            <input
              type="password"
              value={password}
              autoComplete="new-password"
              onChange={(e) => setPassword(e.target.value)}
              placeholder={a.hasPassword ? 'Type a new one to change it' : 'No password'}
            />
            {a.hasPassword ? (
              <label className="small row" style={{ gap: 6 }}>
                <input type="checkbox" checked={removePassword} onChange={(e) => setRemovePassword(e.target.checked)} /> Remove the password
              </label>
            ) : null}
          </label>
          <label className="field">
            Response limit (completes)
            <input type="number" min={1} value={limit} onChange={(e) => setLimit(e.target.value)} placeholder="No limit" />
          </label>
          <label className="field">
            Opens at
            <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </label>
          <label className="field">
            Closes at
            <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </label>
        </div>
        <label className="sc-switch">
          <input type="checkbox" checked={onePerDevice} onChange={(e) => setOnePerDevice(e.target.checked)} />
          <span>
            <strong>One response per device</strong>
            <span className="muted small"> a device that already finished the survey through the open link is turned away</span>
          </span>
        </label>
        <label className="field">
          After completing, send respondents to (optional)
          <input
            type="url"
            value={redirect}
            onChange={(e) => setRedirect(e.target.value)}
            placeholder="https://www.example.com/thank-you"
          />
          <span className="muted small">
            Leave empty to show the survey&apos;s thank-you message. Vendor links use their own redirects.
          </span>
        </label>
        {!readOnly ? (
          <div className="row">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save link settings'}
            </button>
            {saved ? <span className="ok-text small">Saved.</span> : null}
          </div>
        ) : null}
      </fieldset>
      <ErrorNote error={error} />
    </form>
  );
}

/** Link parameters SampCode reads itself (same list as the API): an end variable cannot use them. */
const RESERVED_END_PARAMS = ['vid', 'uid', 'cc', 'sig', 'exp', 'test', 'tsig', 'tk', 'lang', 'rurl'];

/** Why a typed end variable name cannot be used, or null. `taken` are the survey's question and variable names. */
export function endParamProblem(name: string, taken: string[] = []): string | null {
  if (!name) return 'Type a name, for example pid';
  if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(name)) return 'Start with a letter and use only letters, digits or _ (up to 40)';
  if (RESERVED_END_PARAMS.includes(name.toLowerCase())) return `${name} is used by SampCode links; choose another name such as pid`;
  if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) return `${name} is already a question or variable in this survey`;
  return null;
}

/**
 * Custom end variable of the survey link (Kunal, 2026-12-16). Typing `pid` makes the link end with
 * `?pid=`, where the panel or CRM appends the respondent's id, and creates the variable `pid` that holds
 * it in every response (data, exports, piping with {{pid}}, logic).
 */
export function EndVariable({
  links,
  readOnly,
  taken,
  onSaved,
}: {
  links: SurveyLinkInfo;
  readOnly: boolean;
  taken: string[];
  onSaved: (l: SurveyLinkInfo) => void;
}) {
  const current = links.access.endParam ?? null;
  const [name, setName] = useState(current ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const problem = name.trim() && name.trim() !== current ? endParamProblem(name.trim(), taken) : null;
  const put = async (endParam: string | null) => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const out = await api<SurveyLinkInfo>(`/surveys/${links.surveyId}/access`, { method: 'PUT', body: { endParam } });
      onSaved(out);
      setName(endParam ?? '');
      setSaved(
        endParam ? `Variable ${endParam} created: the link now ends with ?${endParam}=` : 'Removed: the link ends with ?uid= again.',
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  const url = links.customUrl ?? links.publicUrl;
  return (
    <div className="stack sc-end-variable" style={{ gap: 6 }} data-testid="end-variable">
      <strong className="small">Respondent ID at the end of the link (optional)</strong>
      <span className="muted small">
        The survey link ends with <span className="mono">?uid=</span> by default. To use another name, give the variable your panel or CRM
        fills in, such as <span className="mono">pid</span> or <span className="mono">user_id</span>. The link then ends with{' '}
        <span className="mono">?{current ?? 'pid'}=</span>, a variable of the same name is created, and each respondent&apos;s ID is saved
        in it during the survey (shown in the data and exports, usable in logic and piping).
      </span>
      {!readOnly ? (
        <form
          className="row"
          style={{ gap: 6, alignItems: 'flex-start' }}
          onSubmit={(e) => {
            e.preventDefault();
            const n = name.trim();
            if (!n || problem) return;
            void put(n);
          }}
        >
          <label className="field" style={{ flex: '1 1 160px', minWidth: 0, margin: 0 }}>
            <span className="sr-only">End variable name</span>
            <input
              className="mono"
              value={name}
              onChange={(e) => setName(e.target.value.replace(/\s+/g, '_'))}
              placeholder="pid"
              maxLength={40}
              aria-label="End variable name"
              aria-invalid={!!problem}
              data-testid="end-variable-input"
            />
          </label>
          <button type="submit" className="primary" disabled={busy || !name.trim() || !!problem || name.trim() === current}>
            {current ? 'Change variable' : 'Add variable'}
          </button>
          {current ? (
            <button type="button" className="link danger" disabled={busy} onClick={() => void put(null)}>
              Remove
            </button>
          ) : null}
        </form>
      ) : null}
      {problem ? <span className="error small">{problem}</span> : null}
      {saved ? (
        <span className="ok-text small" role="status">
          {saved}
        </span>
      ) : null}
      {current && !links.idUrl ? (
        <div className="stack" style={{ gap: 2 }}>
          <span className="muted small">
            Survey link with the respondent ID last: add each person&apos;s ID after <span className="mono">{current}=</span>
          </span>
          <CopyField label="Survey link with respondent ID" value={`${url}?${current}=`} />
        </div>
      ) : null}
      <ErrorNote error={error} />
    </div>
  );
}

/** Full sharing panel: links, QR code, embed code, share buttons, access settings and vendor links. */
export function SurveyShare({
  surveyId,
  name,
  readOnly,
  links: given,
  onChanged,
  takenNames,
}: {
  surveyId: string;
  name: string;
  readOnly: boolean;
  links?: SurveyLinkInfo | null;
  onChanged?: (l: SurveyLinkInfo) => void;
  /** Question and variable names of the survey, which an end variable cannot reuse. */
  takenNames?: string[];
}) {
  const own = useSurveyLinks(surveyId);
  const links = given ?? own.links;
  const [view, setView] = useState<'link' | 'qr' | 'embed' | 'access' | 'vendors'>('link');
  const url = links ? (links.customUrl ?? links.publicUrl) : '';
  const targets = useMemo(() => (url ? shareTargets(url, name) : []), [url, name]);

  if (!links) return own.error ? <ErrorNote error={own.error} /> : <p className="muted small">Loading links…</p>;
  const st = linkState(links);
  return (
    <div className="stack sc-share" data-testid="survey-share">
      <p className={`sc-state sc-state-${st.tone} small`}>{st.text}</p>
      <div className="tabs nx-tabs sc-share-tabs" role="tablist" aria-label="Sharing">
        {(
          [
            ['link', 'Links', Link2],
            ['qr', 'QR code', QrCode],
            ['embed', 'Embed', Code2],
            ['access', 'Access & schedule', Lock],
            ['vendors', 'Vendor links', Share2],
          ] as const
        ).map(([k, label, Icon]) => (
          <button key={k} type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}>
            <Icon size={14} aria-hidden="true" /> {label}
          </button>
        ))}
      </div>

      {view === 'link' ? (
        <div className="stack">
          <div className="stack" style={{ gap: 4 }}>
            <strong className="small">Public link (permanent)</strong>
            <CopyField label="Public survey link" value={links.publicUrl} />
          </div>
          {links.idUrl ? (
            <div className="stack" style={{ gap: 4 }} data-testid="survey-id-link">
              <strong className="small">Survey link with respondent ID</strong>
              <span className="muted small">
                Add each panellist&apos;s ID after <span className="mono">{links.access.endParam ?? 'uid'}=</span> (for example{' '}
                <span className="mono">{links.access.endParam ?? 'uid'}=SAMP328745327465</span>). It is saved as the respondent ID (the uid
                column of the data export), so you can match the data to the panel&apos;s IDs. For a sample vendor, give the vendor&apos;s
                own link under <strong>Vendor links</strong>: it also carries <span className="mono">vid=</span>.
              </span>
              <CopyField label="Survey link with respondent ID" value={links.idUrl} />
            </div>
          ) : null}
          {links.customUrl ? (
            <div className="stack" style={{ gap: 4 }}>
              <strong className="small">Custom link</strong>
              <CopyField label="Custom survey link" value={links.customUrl} />
            </div>
          ) : null}
          <div className="stack" style={{ gap: 4 }}>
            <strong className="small">Test link</strong>
            <span className="muted small">
              For you and your testers: answers are flagged as tests, kept out of reports and quotas, and it works while paused.
            </span>
            <CopyField label="Test link" value={links.testUrl} />
          </div>
          <EndVariable
            links={links}
            readOnly={readOnly}
            taken={takenNames ?? []}
            onSaved={(l) => {
              own.setLinks(l);
              onChanged?.(l);
            }}
          />
          <div className="stack" style={{ gap: 6 }}>
            <strong className="small">Share</strong>
            <div className="sc-share-buttons">
              {targets.map((t) => (
                <a key={t.key} className="btn" href={t.href} target="_blank" rel="noreferrer">
                  {t.key === 'email' ? <Mail size={14} aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />} {t.label}
                </a>
              ))}
              {typeof navigator !== 'undefined' && 'share' in navigator ? (
                <button type="button" onClick={() => void navigator.share({ title: name, url }).catch(() => undefined)}>
                  <Share2 size={14} aria-hidden="true" /> More…
                </button>
              ) : null}
            </div>
            <span className="muted small">
              To send personal email invitations with reminders, use the <strong>Distribution</strong> tab.
            </span>
          </div>
        </div>
      ) : null}

      {view === 'qr' ? <QrPanel url={url} name={name} /> : null}

      {view === 'embed' ? (
        <div className="stack">
          <span className="muted small">Paste this into your website to show the survey inside the page.</span>
          <textarea
            className="mono"
            readOnly
            rows={4}
            value={links.embedHtml}
            aria-label="Embed code"
            onFocus={(e) => e.currentTarget.select()}
          />
          <div>
            <button type="button" onClick={() => void copyText(links.embedHtml)}>
              <Copy size={14} aria-hidden="true" /> Copy embed code
            </button>
          </div>
        </div>
      ) : null}

      {view === 'access' ? (
        <AccessSettings
          key={JSON.stringify(links.access) + (links.slug ?? '')}
          links={links}
          readOnly={readOnly}
          onSaved={(l) => {
            own.setLinks(l);
            onChanged?.(l);
          }}
        />
      ) : null}

      {view === 'vendors' ? (
        <div className="stack">
          <span className="muted small">
            Give each sample vendor its live link. It names the vendor (<span className="mono">vid=</span>) and ends with the respondent id
            parameter (<span className="mono">uid=</span> unless the vendor uses another name): the vendor adds each panellist&apos;s ID at
            the end, for example <span className="mono">&amp;uid=SAMP328745327465</span>. The data export shows it in the{' '}
            <span className="mono">uid</span> column, with the vendor in the <span className="mono">vendor</span> column. Use the test link
            to try the same path yourself.
          </span>
          {links.countries?.list.length && links.countries.linkMode === 'PER_COUNTRY' ? (
            <CountryLinks countries={links.countries.list} openLink={links.access.open} />
          ) : links.live.length ? (
            <>
              {links.countries?.list.length ? (
                <span className="small" data-testid="common-country-links">
                  One common link for all countries ({links.countries.list.map((c) => c.name).join(', ')}). Vendors may add{' '}
                  <span className="mono">&amp;cc=&lt;country&gt;</span>; otherwise the country comes from where the respondent is.
                </span>
              ) : null}
              {links.live.map((l) => (
                <VendorLinkPair key={l.vendorId} link={l} />
              ))}
            </>
          ) : (
            <p className="muted small">
              No sample vendor yet. <a href={`/surveys/${surveyId}?tab=vendors`}>Add a vendor in the Vendors &amp; redirects tab</a> to get
              vendor links.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** A different link for each country (ADR 0061): the country's survey link and its vendors' links. */
function CountryLinks({ countries, openLink }: { countries: NonNullable<SurveyLinkInfo['countries']>['list']; openLink: boolean }) {
  return (
    <div className="stack" data-testid="country-links">
      {countries.map((c) => (
        <section
          key={c.code}
          className="panel stack"
          style={{ gap: 8 }}
          data-testid={`country-links-${c.code}`}
          aria-label={`Links for ${c.name}`}
        >
          <strong>
            {c.name} <span className="mono muted">cc={c.code}</span>
          </strong>
          {openLink ? (
            <>
              <span className="muted small">Survey link for {c.name} (open link)</span>
              <CopyField label={`Survey link for ${c.name}`} value={c.publicUrl} />
            </>
          ) : null}
          <span className="muted small">Test link for {c.name}</span>
          <CopyField label={`Test link for ${c.name}`} value={c.testUrl} />
          {c.live.length ? (
            c.live.map((l) => <VendorLinkPair key={l.vendorId} link={{ ...l, vendor: `${l.vendor} · ${c.name}` }} />)
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              No vendor sends to {c.name} yet. Add one under Countries in the Vendors &amp; redirects tab.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
