'use client';
/**
 * Support Assistance (Kunal 2026-12-30, ADR 0079), for every member whatever their role or permissions:
 *
 *   FAQ             setup guidance for each area and every screen, with a search bar
 *   Chat            talk to the SampCode support team directly
 *   Raise a ticket  subject, details, attachments, email, phone, priority; emailed to support@sampledge.com,
 *                   then a pop-up: the team connects within 24 to 48 hours
 *   My tickets      the member's tickets and their status
 *   Support inbox   (support team only) every organization's chats and tickets
 *
 * The tab is in the address (?tab=faq|chat|ticket|tickets|inbox), so the bell's links open the right one.
 */
import { Suspense, useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { BookOpen, Inbox, LifeBuoy, ListChecks, MessageCircle, Ticket } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { SupportFaq } from '@/components/support/SupportFaq';
import { SupportChat, usePolling } from '@/components/support/SupportChat';
import { TicketForm, type TicketView } from '@/components/support/TicketForm';
import { TicketList } from '@/components/support/Tickets';
import { SupportInbox } from '@/components/support/SupportInbox';

type Tab = 'faq' | 'chat' | 'ticket' | 'tickets' | 'inbox';
const TABS: Tab[] = ['faq', 'chat', 'ticket', 'tickets', 'inbox'];

interface Summary {
  unread: number;
  agent: boolean;
  inbox: number;
  openTickets: number;
}

function SupportPage() {
  const me = useMe();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname() ?? '/support';
  const fromUrl = params?.get('tab') as Tab | null;
  const tab: Tab = fromUrl && TABS.includes(fromUrl) ? fromUrl : 'faq';
  const [summary, setSummary] = useState<Summary | null>(null);
  const [ticketSubject, setTicketSubject] = useState<string | undefined>();
  const [ticketKey, setTicketKey] = useState(0);
  const [tickets, setTickets] = useState<TicketView[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const go = useCallback((t: Tab) => router.replace(t === 'faq' ? path : `${path}?tab=${t}`, { scroll: false }), [router, path]);
  const loadSummary = useCallback(() => {
    api<Summary>('/support/summary')
      .then(setSummary)
      .catch(() => undefined);
  }, []);
  usePolling(loadSummary, 30_000);
  useEffect(() => {
    if (tab !== 'tickets') return;
    api<TicketView[]>('/support/tickets').then(setTickets).catch(setError);
  }, [tab, ticketKey]);
  useEffect(() => {
    if (tab === 'inbox' && summary && !summary.agent) go('faq');
  }, [tab, summary, go]);

  const openTicket = (subject?: string) => {
    setTicketSubject(subject);
    setTicketKey((k) => k + 1);
    go('ticket');
  };

  const tabs: Array<[Tab, string, typeof BookOpen, number?]> = [
    ['faq', 'FAQ & setup guides', BookOpen],
    ['chat', 'Chat with support', MessageCircle, summary?.unread],
    ['ticket', 'Raise a ticket', Ticket],
    ['tickets', 'My tickets', ListChecks],
  ];
  if (summary?.agent) tabs.push(['inbox', 'Support inbox', Inbox, summary.inbox]);

  return (
    <Shell forInterviewers>
      <PageHeader icon={LifeBuoy} tone={3} title="Support Assistance" help="page.support">
        Find setup guidance for every part of SampCode, chat with the SampCode support team, or raise a ticket.
      </PageHeader>
      <div className="tabs nx-tabs" role="tablist" aria-label="Support Assistance">
        {tabs.map(([k, label, Icon, count]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => go(k)} data-testid={`support-tab-${k}`}>
            <Icon size={15} aria-hidden="true" />
            {label}
            {count ? (
              <span className="nx-nav-badge">
                {count}
                <span className="sr-only"> unread</span>
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <ErrorNote error={error} />
      <div role="tabpanel" className="support-panel">
        {tab === 'faq' ? <SupportFaq superAdmin={!!me?.superAdmin} onChat={() => go('chat')} onTicket={openTicket} /> : null}
        {tab === 'chat' ? <SupportChat onTicket={() => openTicket()} /> : null}
        {tab === 'ticket' && me ? (
          <TicketForm
            key={ticketKey}
            defaultEmail={me.email}
            defaultSubject={ticketSubject}
            onRaised={() => {
              setTicketKey((k) => k + 1);
              go('tickets');
            }}
          />
        ) : null}
        {tab === 'tickets' ? (
          <div className="panel stack" style={{ gap: 10 }}>
            <h2 style={{ margin: 0 }}>My tickets</h2>
            {tickets === null ? <p className="muted">Loading…</p> : null}
            {tickets && !tickets.length ? (
              <p className="muted" data-testid="my-tickets-empty">
                You have not raised a ticket yet.{' '}
                <button type="button" className="support-link-btn" onClick={() => openTicket()}>
                  Raise a ticket
                </button>
              </p>
            ) : null}
            {tickets?.length ? <TicketList tickets={tickets} /> : null}
          </div>
        ) : null}
        {tab === 'inbox' && summary?.agent ? (
          <SupportInbox initialChat={params?.get('chat')} initialTicket={params?.get('ticket')} />
        ) : null}
      </div>
    </Shell>
  );
}

export default function SupportAssistancePage() {
  return (
    <Suspense>
      <SupportPage />
    </Suspense>
  );
}
