'use client';
/**
 * Support tickets as a list: the member's own (My tickets) or every organization's (Support inbox, where the
 * support team changes the status and sends a ticket's email again).
 */
import { Fragment, useState } from 'react';
import { ChevronDown, Paperclip, RotateCcw } from 'lucide-react';
import { PRIORITY_LABEL, type TicketView } from './TicketForm';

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
  onStatus?: (t: InboxTicket, status: TicketView['status']) => void;
  onResend?: (t: InboxTicket) => void;
}) {
  const [open, setOpen] = useState<string | null>(openId ?? null);
  return (
    <div className="support-table-wrap">
      <table className="data support-tickets" data-testid={inbox ? 'inbox-tickets' : 'my-tickets'}>
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Subject</th>
            {inbox ? <th>From</th> : null}
            <th>Priority</th>
            <th>Status</th>
            <th>Raised</th>
            <th aria-label="Details" />
          </tr>
        </thead>
        <tbody>
          {tickets.map((t) => {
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
                        onChange={(e) => onStatus(t, e.target.value as TicketView['status'])}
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
                        </div>
                        {t.emailState !== 'SENT' && t.emailError ? <div className="muted small">{t.emailError}</div> : null}
                        {t.attachments.length ? (
                          <ul className="support-files">
                            {t.attachments.map((a) => (
                              <li key={a.id}>
                                <Paperclip size={13} aria-hidden="true" />{' '}
                                <a href={`/api/support/tickets/${t.id}/files/${a.id}`} download={a.name}>
                                  {a.name}
                                </a>{' '}
                                <span className="muted small">({Math.max(1, Math.round(a.size / 1024))} KB)</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <span className="muted small">No attachments.</span>
                        )}
                        {inbox && onResend && t.emailState !== 'SENT' ? (
                          <div>
                            <button type="button" onClick={() => onResend(t)}>
                              <RotateCcw size={14} aria-hidden="true" /> Send email to support again
                            </button>
                          </div>
                        ) : null}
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
