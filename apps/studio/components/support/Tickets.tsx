'use client';
/**
 * Support tickets as a list: the member's own (My tickets) or every organization's (Support inbox, where the
 * support team changes the status and sends a ticket's email again).
 */
import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, Mail, Paperclip, RotateCcw, Send } from 'lucide-react';
import { PRIORITY_LABEL, type TicketView } from './TicketForm';
import { useInConsole } from '@/lib/console';
import { useTable } from '@/lib/useTable';
import { NoMatchRow, SortTh, TableToolbar } from '@/components/table/TableTools';

export const TICKET_STATUS: Record<TicketView['status'], { label: string; cls: string }> = {
  OPEN: { label: 'Open', cls: 'warn' },
  IN_PROGRESS: { label: 'In progress', cls: 'info' },
  RESOLVED: { label: 'Resolved', cls: 'good' },
  CLOSED: { label: 'Closed', cls: '' },
};

const EMAIL_STATE: Record<TicketView['emailState'], { label: string; cls: string }> = {
  SENT: { label: 'Emailed', cls: 'good' },
  FAILED: { label: 'Email failed', cls: 'bad' },
  NOT_CONFIGURED: { label: 'Email not sent (no mail server)', cls: 'warn' },
};

const MEMBER_EMAIL: Record<NonNullable<TicketView['memberEmail']>['state'], { label: string; cls: string }> = {
  SENT: { label: 'emailed to member', cls: 'good' },
  FAILED: { label: 'email to member failed', cls: 'bad' },
  NOT_CONFIGURED: { label: 'not emailed to member (no mail server)', cls: 'warn' },
};

function MemberEmailBadge({ t }: { t: TicketView }) {
  if (!t.memberEmail) return null;
  const m = MEMBER_EMAIL[t.memberEmail.state];
  const what = t.memberEmail.kind === 'RECEIVED' ? 'Confirmation' : 'Status update';
  return (
    <span className={`badge ${m.cls}`} title={t.memberEmail.error ?? undefined} data-testid="member-email-state">
      <Mail size={12} aria-hidden="true" /> {what} {m.label}
    </span>
  );
}

/** Support inbox: a message to the member, emailed from support@sampledge.com with the status. */
function MessageMember({
  t,
  onStatus,
}: {
  t: InboxTicket;
  onStatus: (t: InboxTicket, s: TicketView['status'], note?: string) => Promise<boolean>;
}) {
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<TicketView['status']>(t.status);
  const [busy, setBusy] = useState(false);
  // Follow the ticket when its status changes elsewhere (row select, another agent, the 15 s refresh).
  useEffect(() => setStatus(t.status), [t.status]);
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="message-member">
      <label className="field small" htmlFor={`note-${t.id}`} style={{ margin: 0 }}>
        Message to the member (emailed to {t.email} from support@sampledge.com)
        <textarea
          id={`note-${t.id}`}
          rows={3}
          maxLength={2000}
          value={note}
          placeholder="For example: we found the cause and fixed the vendor link. Please try again."
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <select aria-label={`New status of ${t.number}`} value={status} onChange={(e) => setStatus(e.target.value as TicketView['status'])}>
          {(Object.keys(TICKET_STATUS) as TicketView['status'][]).map((s) => (
            <option key={s} value={s}>
              {TICKET_STATUS[s].label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="primary"
          disabled={busy || !note.trim()}
          onClick={async () => {
            setBusy(true);
            if (await onStatus(t, status, note.trim())) setNote('');
            setBusy(false);
          }}
        >
          <Send size={14} aria-hidden="true" /> {busy ? 'Sending…' : 'Send to member'}
        </button>
      </div>
    </div>
  );
}

export type InboxTicket = TicketView & { member?: string; organization?: string };

const date = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function TicketList({
  tickets,
  inbox,
  openId,
  onStatus,
  onResend,
}: {
  tickets: InboxTicket[];
  inbox?: boolean;
  openId?: string | null;
  /** Changes the status; the member is emailed from support@sampledge.com (with the message, when given). */
  onStatus?: (t: InboxTicket, status: TicketView['status'], note?: string) => Promise<boolean>;
  onResend?: (t: InboxTicket) => void;
}) {
  const inConsole = useInConsole();
  const [open, setOpen] = useState<string | null>(openId ?? null);
  // Kunal 2027-01-01: sort, search, filter and pick dates on every ticket list (on the page; no server work).
  const table = useTable(tickets, {
    columns: [
      { key: 'number', sort: (t) => t.number },
      { key: 'subject', sort: (t) => t.subject },
      { key: 'from', sort: (t) => t.member ?? null },
      { key: 'priority', sort: (t) => Object.keys(PRIORITY_LABEL).indexOf(t.priority) },
      { key: 'status', sort: (t) => Object.keys(TICKET_STATUS).indexOf(t.status) },
      { key: 'raised', sort: (t) => t.createdAt },
    ],
    search: (t) => [t.number, t.subject, t.member, t.organization, t.email],
    date: (t) => t.createdAt,
    filters: [
      {
        key: 'status',
        label: 'Statuses',
        value: (t) => t.status,
        options: (Object.keys(TICKET_STATUS) as TicketView['status'][]).map((s) => [s, TICKET_STATUS[s].label] as [string, string]),
      },
      {
        key: 'priority',
        label: 'Priorities',
        value: (t) => t.priority,
        options: Object.entries(PRIORITY_LABEL).map(([k, v]) => [k, String(v)] as [string, string]),
      },
    ],
    initialSort: { key: 'raised', dir: 'desc' },
  });
  return (
    <div className="support-table-wrap">
      <TableToolbar t={table} label="tickets" placeholder="Search ticket, subject or person" dateLabel="Raised" />
      <table className="data support-tickets" data-testid={inbox ? 'inbox-tickets' : 'my-tickets'}>
        <thead>
          <tr>
            <SortTh t={table} k="number">
              Ticket
            </SortTh>
            <SortTh t={table} k="subject">
              Subject
            </SortTh>
            {inbox ? (
              <SortTh t={table} k="from">
                From
              </SortTh>
            ) : null}
            <SortTh t={table} k="priority">
              Priority
            </SortTh>
            <SortTh t={table} k="status">
              Status
            </SortTh>
            <SortTh t={table} k="raised">
              Raised
            </SortTh>
            <th aria-label="Details" />
          </tr>
        </thead>
        <tbody>
          <NoMatchRow t={table} colSpan={inbox ? 7 : 6} />
          {table.shown.map((t) => {
            const st = TICKET_STATUS[t.status];
            const isOpen = open === t.id;
            return (
              <Fragment key={t.id}>
                <tr data-testid="ticket-row">
                  <td className="mono">{t.number}</td>
                  <td>{t.subject}</td>
                  {inbox ? (
                    <td>
                      {t.member}
                      <div className="muted small">{t.organization}</div>
                    </td>
                  ) : null}
                  <td>
                    <span className={`support-prio p-${t.priority.toLowerCase()}`}>{PRIORITY_LABEL[t.priority]}</span>
                  </td>
                  <td>
                    {inbox && onStatus ? (
                      <select
                        aria-label={`Status of ${t.number}`}
                        value={t.status}
                        title="Changing the status emails the member"
                        onChange={(e) => void onStatus(t, e.target.value as TicketView['status'])}
                      >
                        {(Object.keys(TICKET_STATUS) as TicketView['status'][]).map((s) => (
                          <option key={s} value={s}>
                            {TICKET_STATUS[s].label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className={`badge ${st.cls}`}>{st.label}</span>
                    )}
                  </td>
                  <td className="small">{date(t.createdAt)}</td>
                  <td>
                    <button
                      type="button"
                      className="nx-icon-btn"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? 'Hide' : 'Show'} details of ${t.number}`}
                      onClick={() => setOpen(isOpen ? null : t.id)}
                    >
                      <ChevronDown size={16} style={{ transform: isOpen ? 'rotate(180deg)' : undefined }} />
                    </button>
                  </td>
                </tr>
                {isOpen ? (
                  <tr className="support-ticket-detail">
                    <td colSpan={inbox ? 7 : 6}>
                      <div className="stack" style={{ gap: 8 }}>
                        <div className="support-ticket-text">{t.details}</div>
                        <div className="row small" style={{ gap: 16, flexWrap: 'wrap' }}>
                          <span>
                            Email: <a href={`mailto:${t.email}?subject=${encodeURIComponent(`[${t.number}] ${t.subject}`)}`}>{t.email}</a>
                          </span>
                          <span>Phone: {t.phone ?? 'not given'}</span>
                          <span className={`badge ${EMAIL_STATE[t.emailState].cls}`} title={t.emailError ?? undefined}>
                            {EMAIL_STATE[t.emailState].label}
                          </span>
                          <MemberEmailBadge t={t} />
                        </div>
                        {t.emailState !== 'SENT' && t.emailError ? <div className="muted small">{t.emailError}</div> : null}
                        {t.memberEmail && t.memberEmail.state !== 'SENT' && t.memberEmail.error && t.memberEmail.error !== t.emailError ? (
                          <div className="muted small">{t.memberEmail.error}</div>
                        ) : null}
                        {t.attachments.length ? (
                          <ul className="support-files">
                            {t.attachments.map((a) => (
                              <li key={a.id}>
                                <Paperclip size={13} aria-hidden="true" />{' '}
                                <a href={`/api${inConsole ? '/console' : ''}/support/tickets/${t.id}/files/${a.id}`} download={a.name}>
                                  {a.name}
                                </a>{' '}
                                <span className="muted small">({Math.max(1, Math.round(a.size / 1024))} KB)</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="muted small">No attachments.</span>
                        )}
                        {inbox &&
                        onResend &&
                        (t.emailState !== 'SENT' || (t.memberEmail?.kind === 'RECEIVED' && t.memberEmail.state !== 'SENT')) ? (
                          <div>
                            <button type="button" onClick={() => onResend(t)}>
                              <RotateCcw size={14} aria-hidden="true" />{' '}
                              {t.emailState !== 'SENT' ? 'Send email to support again' : 'Send the confirmation to the member again'}
                            </button>
                          </div>
                        ) : null}
                        {inbox && onStatus ? <MessageMember t={t} onStatus={onStatus} /> : null}
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
