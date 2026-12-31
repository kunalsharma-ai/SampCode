'use client';
/**
 * Support Assistance > Raise a ticket (ADR 0079): subject, full details, attachments, email, phone and
 * priority. The ticket is saved in SampCode and emailed to support@sampledge.com; a pop-up then says the team
 * will connect within 24 to 48 hours. If the mail server is not set up, the ticket is still saved and the
 * form says so before and after sending.
 */
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Paperclip, Ticket, X } from 'lucide-react';
import { ApiError, api, upload } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';

export type Priority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export const PRIORITY_LABEL: Record<Priority, string> = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' };
const PRIORITY_HINT: Record<Priority, string> = {
  LOW: 'A question or a small inconvenience.',
  MEDIUM: 'Something does not work, but there is a way around it.',
  HIGH: 'Important work is blocked, for example a survey cannot launch.',
  URGENT: 'Live fieldwork is down or respondents are affected right now.',
};

export interface TicketView {
  id: string;
  number: string;
  subject: string;
  details: string;
  email: string;
  phone: string | null;
  priority: Priority;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
  attachments: Array<{ id: string; name: string; contentType: string; size: number }>;
  emailState: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
  emailError: string | null;
  /** The last email to the member from support@sampledge.com (ADR 0087), null before any. */
  memberEmail: {
    kind: 'RECEIVED' | 'STATUS';
    state: 'SENT' | 'FAILED' | 'NOT_CONFIGURED';
    error: string | null;
    sentAt: string | null;
  } | null;
  createdAt: string;
  message?: string;
}

// The same limits as the API (apps/api/src/support/support-files.ts).
const MAX_FILES = 5;
const MAX_FILE_MB = 5;
const MAX_TOTAL_MB = 15;
const ACCEPT = '.png,.jpg,.jpeg,.gif,.webp,.pdf,.docx,.xlsx,.pptx,.txt,.csv,.log';
const EXT = /\.(png|jpe?g|gif|webp|pdf|docx|xlsx|pptx|txt|csv|log)$/i;

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

interface EmailStatus {
  ready: boolean;
  to: string;
  /** The support mailbox is set up: the member's emails come from support@sampledge.com itself. */
  mailbox?: boolean;
  message: string | null;
}

export function TicketForm({
  defaultEmail,
  defaultSubject,
  onRaised,
}: {
  defaultEmail: string;
  defaultSubject?: string;
  onRaised: () => void;
}) {
  const [subject, setSubject] = useState(defaultSubject ?? '');
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState('');
  const [priority, setPriority] = useState<Priority>('MEDIUM');
  const [files, setFiles] = useState<File[]>([]);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState<TicketView | null>(null);
  const [mail, setMail] = useState<EmailStatus | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<EmailStatus>('/support/email-status')
      .then(setMail)
      .catch(() => undefined);
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const next = [...files];
    const bad: string[] = [];
    for (const f of Array.from(list)) {
      if (!EXT.test(f.name)) bad.push(`"${f.name}" is not an accepted type.`);
      else if (f.size > MAX_FILE_MB * 1024 * 1024) bad.push(`"${f.name}" is larger than ${MAX_FILE_MB} MB.`);
      else if (next.length >= MAX_FILES) bad.push(`At most ${MAX_FILES} files.`);
      else if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    if (next.reduce((n, f) => n + f.size, 0) > MAX_TOTAL_MB * 1024 * 1024) bad.push(`All files together can be up to ${MAX_TOTAL_MB} MB.`);
    else setFiles(next);
    setProblems((p) => ({ ...p, attachments: [...new Set(bad)].join(' ') }));
    if (fileInput.current) fileInput.current.value = '';
  };

  const check = () => {
    const p: Record<string, string> = {};
    if (subject.trim().length < 5) p.subject = 'Write a subject of at least 5 characters.';
    if (details.trim().length < 20)
      p.details = 'Describe the problem in at least 20 characters: what you did, what you expected and what happened.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) p.email = 'Enter a valid email address.';
    if (phone.trim() && !/^\+?[0-9][0-9 ()-]{5,22}$/.test(phone.trim())) p.phone = 'Enter a valid phone number, such as +91 98765 43210.';
    setProblems(p);
    return !Object.keys(p).length;
  };

  const submit = async () => {
    if (!check()) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set('subject', subject);
      form.set('details', details);
      form.set('email', email);
      form.set('phone', phone);
      form.set('priority', priority);
      for (const f of files) form.append('attachments', f, f.name);
      const t = await upload<TicketView>('/support/tickets', form);
      setDone(t);
      setSubject('');
      setDetails('');
      setPhone('');
      setPriority('MEDIUM');
      setFiles([]);
    } catch (e) {
      if (e instanceof ApiError && e.body.issues?.length) {
        setProblems(Object.fromEntries(e.body.issues.map((i) => [i.path, i.message])));
      } else setError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Typing in a field clears its old error note. */
  const clear = (k: string) => problems[k] && setProblems(({ [k]: _gone, ...rest }) => rest);

  const fieldNote = (k: string) =>
    problems[k] ? (
      <span className="error-text small" role="alert" data-testid={`ticket-error-${k}`}>
        {problems[k]}
      </span>
    ) : null;

  return (
    <div className="panel stack" style={{ gap: 14 }} data-testid="ticket-form">
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <span className="support-agent-icon" aria-hidden="true">
          <Ticket size={18} />
        </span>
        <div>
          <h2 style={{ margin: 0 }}>Raise a support ticket</h2>
          <p className="muted small" style={{ margin: 0 }}>
            The ticket is emailed to {mail?.to ?? 'support@sampledge.com'} with your details and files, and you get a confirmation email
            with your ticket number. Our team will connect with you within 24 to 48 hours with a resolution.
          </p>
        </div>
      </div>

      {mail && !mail.ready ? (
        <div className="support-warn small" role="status" data-testid="ticket-mail-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>
            The mail server is not set up yet, so the email to {mail.to} cannot be sent right now ({mail.message?.replace(/\.$/, '')}). Your
            ticket is still saved and the support team sees it in SampCode. An administrator can set up email in Settings &gt; Email (SMTP)
            or Settings &gt; Integrations.
          </span>
        </div>
      ) : null}

      <label className="field" htmlFor="ticket-subject">
        Subject
        <input
          id="ticket-subject"
          value={subject}
          maxLength={150}
          placeholder="For example: Vendor link shows survey not available"
          onChange={(e) => {
            setSubject(e.target.value);
            clear('subject');
          }}
          aria-invalid={!!problems.subject}
        />
        {fieldNote('subject')}
      </label>

      <label className="field" htmlFor="ticket-details">
        Full details
        <textarea
          id="ticket-details"
          rows={7}
          value={details}
          maxLength={5000}
          placeholder={'What were you doing? Which survey (name or ID)? What did you expect, and what happened instead? Any error message?'}
          onChange={(e) => {
            setDetails(e.target.value);
            clear('details');
          }}
          aria-invalid={!!problems.details}
        />
        <span className="muted small">{details.length}/5000. Never include passwords or API keys.</span>
        {fieldNote('details')}
      </label>

      <div className="field">
        <span>Attachments (optional)</span>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" onClick={() => fileInput.current?.click()} disabled={files.length >= MAX_FILES}>
            <Paperclip size={15} aria-hidden="true" /> Add files
          </button>
          <span className="muted small">
            Screenshots (PNG, JPEG, GIF, WebP), PDF, Word, Excel, PowerPoint, TXT, CSV or LOG. Up to {MAX_FILES} files, {MAX_FILE_MB} MB
            each, {MAX_TOTAL_MB} MB in all.
          </span>
        </div>
        <input
          ref={fileInput}
          type="file"
          multiple
          accept={ACCEPT}
          className="sr-only"
          aria-label="Attachments"
          data-testid="ticket-files"
          onChange={(e) => addFiles(e.target.files)}
        />
        {files.length ? (
          <ul className="support-files" data-testid="ticket-file-list">
            {files.map((f) => (
              <li key={`${f.name}-${f.size}`}>
                <Paperclip size={13} aria-hidden="true" /> {f.name} <span className="muted small">({size(f.size)})</span>
                <button
                  type="button"
                  className="nx-icon-btn"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => setFiles(files.filter((x) => x !== f))}
                >
                  <X size={14} />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {fieldNote('attachments')}
      </div>

      <div className="grid2">
        <label className="field" htmlFor="ticket-email">
          Email
          <input
            id="ticket-email"
            type="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              clear('email');
            }}
            aria-invalid={!!problems.email}
          />
          <span className="muted small">The support team replies to this address.</span>
          {fieldNote('email')}
        </label>
        <label className="field" htmlFor="ticket-phone">
          Phone (optional)
          <input
            id="ticket-phone"
            type="tel"
            value={phone}
            placeholder="+91 98765 43210"
            onChange={(e) => {
              setPhone(e.target.value);
              clear('phone');
            }}
            aria-invalid={!!problems.phone}
          />
          {fieldNote('phone')}
        </label>
      </div>

      <fieldset className="support-priority">
        <legend>Priority</legend>
        <div className="support-priority-options" role="radiogroup" aria-label="Priority">
          {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
            <label key={p} className={`support-priority-opt p-${p.toLowerCase()}${priority === p ? ' is-active' : ''}`}>
              <input type="radio" name="ticket-priority" value={p} checked={priority === p} onChange={() => setPriority(p)} />
              <strong>{PRIORITY_LABEL[p]}</strong>
              <span className="muted small">{PRIORITY_HINT[p]}</span>
            </label>
          ))}
        </div>
        {fieldNote('priority')}
      </fieldset>

      <ErrorNote error={error} />
      <div className="row" style={{ gap: 10 }}>
        <button type="button" className="primary" disabled={busy} onClick={() => void submit()}>
          <Ticket size={15} aria-hidden="true" /> {busy ? 'Sending…' : 'Submit ticket'}
        </button>
      </div>

      {done ? (
        <TicketRaised
          ticket={done}
          onClose={() => {
            setDone(null);
            onRaised();
          }}
        />
      ) : null}
    </div>
  );
}

/** The pop-up after a ticket is raised. */
function TicketRaised({ ticket, onClose }: { ticket: TicketView; onClose: () => void }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="nx-modal-backdrop nx-confirm-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="nx-modal nx-confirm panel stack support-raised"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-raised-title"
        data-testid="ticket-raised"
      >
        <div className="nx-confirm-head">
          <span className="nx-confirm-icon support-raised-icon" aria-hidden="true">
            <CheckCircle2 size={20} />
          </span>
          <h2 id="ticket-raised-title">Ticket {ticket.number} raised</h2>
        </div>
        <div className="nx-confirm-body stack" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}>
            <strong>Thank you. Our support team will connect with you within 24 to 48 hours with a resolution.</strong>
          </p>
          <p className="muted small" style={{ margin: 0 }}>
            Priority {PRIORITY_LABEL[ticket.priority]}. We will reply to {ticket.email}
            {ticket.phone ? ` or call ${ticket.phone}` : ''}. Keep the ticket number {ticket.number} for reference; you can follow it under
            My tickets.
          </p>
          {ticket.memberEmail?.state === 'SENT' ? (
            <p className="small" style={{ margin: 0 }} data-testid="ticket-raised-confirmation">
              A confirmation with ticket number {ticket.number} was emailed to {ticket.email} from support@sampledge.com.
            </p>
          ) : null}
          {ticket.emailState !== 'SENT' ? (
            <div className="support-warn small" data-testid="ticket-raised-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>
                Your ticket is saved, but the email to support@sampledge.com was not sent
                {ticket.emailError ? ` (${ticket.emailError.replace(/\.$/, '')})` : ''}. The support team still sees it in SampCode and can
                send it again.
              </span>
            </div>
          ) : null}
        </div>
        <div className="nx-confirm-actions">
          <button ref={ok} type="button" className="primary" onClick={onClose}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
