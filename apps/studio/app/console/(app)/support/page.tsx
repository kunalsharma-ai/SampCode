'use client';
/** Console: every client's support chats and tickets, the same inbox the support team has in the studio. */
import { useEffect, useState } from 'react';
import { SupportInbox } from '@/components/support/SupportInbox';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { useCan } from '@/lib/console';

export default function ConsoleSupport() {
  const can = useCan();
  const [from, setFrom] = useState<URLSearchParams | null>(null);
  useEffect(() => setFrom(new URLSearchParams(window.location.search)), []);
  return (
    <SuperAdminFrame title="Support inbox" intro="Chats and tickets from every organization. Answers reach the member in SampCode.">
      {can('support.manage') ? null : <p className="muted small">Your Console role can read the inbox, but not answer.</p>}
      {from ? <SupportInbox initialChat={from.get('chat')} initialTicket={from.get('ticket')} /> : null}
    </SuperAdminFrame>
  );
}
