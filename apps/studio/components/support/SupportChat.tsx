'use client';
/**
 * Support Assistance > Chat with support (ADR 0079): the member's one conversation with the SampCode
 * support team. Messages are plain text; new replies arrive by polling every 10 seconds while the page is
 * visible. `ChatThread` and `ChatComposer` are shared with the support team's inbox.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Headset, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';

export interface ChatMessage {
  id: string;
  authorName: string;
  fromSupport: boolean;
  body: string;
  createdAt: string;
}

const MAX = 2000;
export const POLL_MS = 10_000;

/** Tell the menu badge to count again (after reading messages). */
export const supportRead = () => window.dispatchEvent(new Event('sampcode:support-read'));

/** Runs `fn` now and every `ms` while the page is visible. */
export function usePolling(fn: () => void, ms: number, enabled = true) {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!enabled) return;
    const tick = () => document.visibilityState !== 'hidden' && ref.current();
    tick();
    const t = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [ms, enabled]);
}

const time = (iso: string) => {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

/** The messages, newest at the bottom. `mine` says which side is "me" (member: false = support is the other side). */
export function ChatThread({ messages, mineIsSupport, empty }: { messages: ChatMessage[]; mineIsSupport: boolean; empty: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  const last = messages.at(-1)?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [last]);
  return (
    <div className="support-thread" role="log" aria-live="polite" aria-label="Messages" data-testid="support-thread">
      {messages.length === 0 ? <div className="support-thread-empty muted">{empty}</div> : null}
      {messages.map((m) => {
        const mine = m.fromSupport === mineIsSupport;
        return (
          <div key={m.id} className={`support-msg${mine ? ' mine' : ''}${m.fromSupport ? ' from-support' : ''}`} data-testid="support-msg">
            <div className="support-msg-meta small">
              <strong>{mine ? 'You' : m.authorName}</strong> · <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
            </div>
            <div className="support-msg-body">{m.body}</div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

export function ChatComposer({
  onSend,
  placeholder,
  disabled,
}: {
  onSend: (body: string) => Promise<void>;
  placeholder: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(body);
      setText('');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="support-composer">
        <label htmlFor="support-chat-input" className="sr-only">
          Your message
        </label>
        <textarea
          id="support-chat-input"
          rows={2}
          maxLength={MAX}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter starts a new line.
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <button type="button" className="primary" disabled={busy || disabled || !text.trim()} onClick={() => void send()}>
          <Send size={15} aria-hidden="true" /> Send
        </button>
      </div>
      <div className="row muted small" style={{ justifyContent: 'space-between' }}>
        <span>Enter sends, Shift+Enter adds a line. Do not share passwords or API keys in the chat.</span>
        <span>
          {text.length}/{MAX}
        </span>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

interface MyChat {
  conversation: { id: string; status: 'OPEN' | 'RESOLVED'; lastMessageAt: string; supportReadAt: string | null } | null;
  messages: ChatMessage[];
}

export function SupportChat({ onTicket }: { onTicket: () => void }) {
  const [chat, setChat] = useState<MyChat | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = useCallback(() => {
    api<MyChat>('/support/chat')
      .then((c) => {
        setChat(c);
        setError(null);
        supportRead();
      })
      .catch(setError);
  }, []);
  usePolling(load, POLL_MS);

  const send = async (body: string) => {
    const m = await api<ChatMessage>('/support/chat/messages', { body: { body } });
    setChat((c) => ({ conversation: c?.conversation ?? null, messages: [...(c?.messages ?? []), m] }));
    load();
  };

  const conv = chat?.conversation;
  const lastMine = [...(chat?.messages ?? [])].reverse().find((m) => !m.fromSupport);
  const seen = !!(conv?.supportReadAt && lastMine && new Date(conv.supportReadAt) >= new Date(lastMine.createdAt));
  return (
    <div className="panel stack support-chat" style={{ gap: 12 }} data-testid="support-chat">
      <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="support-agent-icon" aria-hidden="true">
          <Headset size={18} />
        </span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <h2 style={{ margin: 0 }}>Chat with the SampCode support team</h2>
          <p className="muted small" style={{ margin: 0 }}>
            Ask anything about setting up or using SampCode. Replies appear here and in the bell; this page checks for new replies every 10
            seconds.
          </p>
        </div>
        {conv ? (
          <span className={`badge ${conv.status === 'RESOLVED' ? 'good' : 'warn'}`} data-testid="support-chat-status">
            {conv.status === 'RESOLVED' ? 'Resolved' : 'Open'}
          </span>
        ) : null}
      </div>
      <ErrorNote error={error} />
      {chat ? (
        <ChatThread
          messages={chat.messages}
          mineIsSupport={false}
          empty={
            <>
              <strong>No messages yet.</strong> Write your question below. Include the survey name or ID and what you expected to happen.
            </>
          }
        />
      ) : (
        <p className="muted">Loading…</p>
      )}
      {lastMine ? (
        <p className="muted small" style={{ margin: 0 }} data-testid="support-chat-seen">
          {seen ? 'Seen by support.' : 'Sent. The support team will reply here.'}
        </p>
      ) : null}
      <ChatComposer onSend={send} placeholder="Type your message to the support team…" disabled={!chat} />
      <p className="muted small" style={{ margin: 0 }}>
        Need to send screenshots or files, or is it urgent?{' '}
        <button type="button" className="support-link-btn" onClick={onTicket}>
          Raise a ticket
        </button>{' '}
        instead.
      </p>
    </div>
  );
}
