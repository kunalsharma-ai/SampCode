'use client';
/**
 * Support inbox (ADR 0079): only for the SampCode support team (administrators of the organization that
 * runs the installation, and the super admin). Every organization's chats, newest first with unread counts,
 * and every ticket with its status. Refreshes every 15 seconds while visible.
 */
import { useCallback, useState } from 'react';
import { CheckCircle2, MessageCircle, RotateCcw, Ticket } from 'lucide-react';
import { adminApi as api } from '@/lib/console';
import { ErrorNote } from '@/components/Shell';
import { ChatComposer, ChatThread, supportRead, usePolling, type ChatMessage } from './SupportChat';
import { TicketList, type InboxTicket } from './Tickets';
import type { TicketView } from './TicketForm';

interface ChatRow {
  id: string;
  status: 'OPEN' | 'RESOLVED';
  member: { id: string; name: string; email: string; role: string };
  organization: string;
  lastMessageAt: string;
  lastMessage: { body: string; fromSupport: boolean } | null;
  unread: number;
}

interface OpenChat {
  conversation: { id: string; status: 'OPEN' | 'RESOLVED'; lastMessageAt: string; userReadAt: string };
  member: { name: string; email: string; role: string } | null;
  organization: string;
  messages: ChatMessage[];
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
};

export function SupportInbox({ initialChat, initialTicket }: { initialChat?: string | null; initialTicket?: string | null }) {
  const [view, setView] = useState<'chats' | 'tickets'>(initialTicket ? 'tickets' : 'chats');
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [tickets, setTickets] = useState<InboxTicket[] | null>(null);
  const [selected, setSelected] = useState<string | null>(initialChat ?? null);
  const [chat, setChat] = useState<OpenChat | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [error, setError] = useState<unknown>(null);

  const loadLists = useCallback(() => {
    Promise.all([api<ChatRow[]>('/support/inbox/chats'), api<InboxTicket[]>('/support/inbox/tickets')])
      .then(([c, t]) => {
        setChats(c);
        setTickets(t);
        setError(null);
      })
      .catch(setError);
  }, []);
  const loadChat = useCallback(() => {
    if (!selected) return;
    api<OpenChat>(`/support/inbox/chats/${selected}`)
      .then((c) => {
        setChat(c);
        supportRead();
      })
      .catch(setError);
  }, [selected]);
  usePolling(loadLists, 15_000);
  usePolling(loadChat, 10_000, !!selected);

  const reply = async (body: string) => {
    if (!selected) return;
    await api(`/support/inbox/chats/${selected}/messages`, { body: { body } });
    loadChat();
    loadLists();
  };
  const setChatStatus = async (status: 'OPEN' | 'RESOLVED') => {
    if (!selected) return;
    await api(`/support/inbox/chats/${selected}`, { method: 'PATCH', body: { status } }).catch(setError);
    loadChat();
    loadLists();
  };
  /** Changes the status (and emails the member from support@sampledge.com, with the message when one is written). */
  const setTicketStatus = async (t: InboxTicket, status: TicketView['status'], note?: string) => {
    let ok = true;
    await api(`/support/inbox/tickets/${t.id}`, { method: 'PATCH', body: { status, ...(note ? { note } : {}) } }).catch((e) => {
      ok = false;
      setError(e);
    });
    loadLists();
    return ok;
  };
  const resend = async (t: InboxTicket) => {
    await api(`/support/inbox/tickets/${t.id}/resend`, { method: 'POST' }).catch(setError);
    loadLists();
  };

  const unreadChats = (chats ?? []).reduce((n, c) => n + c.unread, 0);
  const openTickets = (tickets ?? []).filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length;
  const shownChats = (chats ?? []).filter((c) => filter === 'all' || c.status === 'OPEN' || c.unread);
  const shownTickets = (tickets ?? []).filter((t) => filter === 'all' || t.status === 'OPEN' || t.status === 'IN_PROGRESS');

  return (
    <div className="stack" style={{ gap: 12 }} data-testid="support-inbox">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="support-areas" role="group" aria-label="Inbox">
          <button
            type="button"
            className={view === 'chats' ? 'is-active' : undefined}
            aria-pressed={view === 'chats'}
            onClick={() => setView('chats')}
          >
            <MessageCircle size={14} aria-hidden="true" /> Chats{unreadChats ? ` (${unreadChats} unread)` : ''}
          </button>
          <button
            type="button"
            className={view === 'tickets' ? 'is-active' : undefined}
            aria-pressed={view === 'tickets'}
            onClick={() => setView('tickets')}
          >
            <Ticket size={14} aria-hidden="true" /> Tickets{openTickets ? ` (${openTickets} open)` : ''}
          </button>
        </div>
        <span style={{ flex: 1 }} />
        <label className="check small">
          <input type="checkbox" checked={filter === 'all'} onChange={(e) => setFilter(e.target.checked ? 'all' : 'open')} />
          Show resolved and closed too
        </label>
        <button type="button" className="nx-icon-btn" aria-label="Refresh" onClick={loadLists}>
          <RotateCcw size={15} />
        </button>
      </div>
      <ErrorNote error={error} />

      {view === 'chats' ? (
        <div className="support-inbox-grid">
          <div className="panel support-inbox-list" data-testid="inbox-chats">
            {chats === null ? <p className="muted">Loading…</p> : null}
            {chats && !shownChats.length ? <p className="muted">No conversations {filter === 'open' ? 'waiting' : 'yet'}.</p> : null}
            {shownChats.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`support-inbox-row${selected === c.id ? ' is-active' : ''}${c.unread ? ' has-unread' : ''}`}
                onClick={() => {
                  setSelected(c.id);
                  setChat(null);
                }}
                data-testid="inbox-chat-row"
              >
                <span className="support-inbox-who">
                  <strong>{c.member.name}</strong>
                  <span className="muted small">{c.organization}</span>
                </span>
                <span className="support-inbox-last muted small">
                  {c.lastMessage ? `${c.lastMessage.fromSupport ? 'You: ' : ''}${c.lastMessage.body}` : ''}
                </span>
                <span className="support-inbox-side small">
                  {ago(c.lastMessageAt)}
                  {c.unread ? (
                    <span className="nx-nav-badge">{c.unread}</span>
                  ) : c.status === 'RESOLVED' ? (
                    <CheckCircle2 size={14} aria-label="Resolved" />
                  ) : null}
                </span>
              </button>
            ))}
          </div>
          <div className="panel stack" style={{ gap: 10 }} data-testid="inbox-chat">
            {!selected ? (
              <p className="muted">Pick a conversation on the left.</p>
            ) : !chat ? (
              <p className="muted">Loading…</p>
            ) : (
              <>
                <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <strong>{chat.member?.name ?? 'Removed member'}</strong>{' '}
                    <span className="muted small">
                      {chat.member ? `${chat.member.email} · ${chat.member.role.toLowerCase()} · ` : ''}
                      {chat.organization}
                    </span>
                  </div>
                  {chat.conversation.status === 'OPEN' ? (
                    <button type="button" onClick={() => void setChatStatus('RESOLVED')}>
                      <CheckCircle2 size={14} aria-hidden="true" /> Mark resolved
                    </button>
                  ) : (
                    <button type="button" onClick={() => void setChatStatus('OPEN')}>
                      Reopen
                    </button>
                  )}
                </div>
                <ChatThread messages={chat.messages} mineIsSupport empty="No messages." />
                <ChatComposer onSend={reply} placeholder={`Reply to ${chat.member?.name ?? 'the member'}…`} />
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="panel">
          {tickets === null ? <p className="muted">Loading…</p> : null}
          {tickets && !shownTickets.length ? <p className="muted">No tickets {filter === 'open' ? 'waiting' : 'yet'}.</p> : null}
          {shownTickets.length ? (
            <TicketList
              tickets={shownTickets}
              inbox
              openId={initialTicket}
              onStatus={(t, s, note) => setTicketStatus(t, s, note)}
              onResend={(t) => void resend(t)}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}
