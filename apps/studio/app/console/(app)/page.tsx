'use client';
/** Console: first page. A greeting with what needs attention now, then the overview the super admin pages show. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Building2, CircleCheck, HeartPulse, LifeBuoy, Mail, Receipt, type LucideIcon } from 'lucide-react';
import SuperAdminOverview from '@/app/super-admin/page';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { consoleApi, useCan, useConsole } from '@/lib/console';

interface Note {
  href: string;
  icon: LucideIcon;
  text: string;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What is waiting, from the sections this person may see. A section that cannot be read is named, not hidden. */
function useAttention() {
  const can = useCan();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [support, plans, settings] = [can('support.view'), can('plans.view'), can('settings.view')];
  useEffect(() => {
    let live = true;
    const check = async (on: boolean, href: string, icon: LucideIcon, what: string, read: () => Promise<Array<string | null>>) => {
      if (!on) return [];
      const texts = await read().catch(() => [`${what} could not be checked`]);
      return texts.flatMap((text) => (text ? [{ href, icon, text }] : []));
    };
    void Promise.all([
      check(support, '/console/support', LifeBuoy, 'The support inbox', async () => {
        const [chats, tickets] = await Promise.all([
          consoleApi<Array<{ unread: number }>>('/support/inbox/chats'),
          consoleApi<Array<{ status: string }>>('/support/inbox/tickets'),
        ]);
        const unread = chats.reduce((n, c) => n + c.unread, 0);
        const open = tickets.filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS').length;
        return [unread ? plural(unread, 'unread chat message') : null, open ? plural(open, 'open ticket') : null];
      }),
      check(plans, '/console/billing', Receipt, 'Plan requests', async () => {
        const { requests } = await consoleApi<{ requests: unknown[] }>('/billing');
        return [requests.length ? `${plural(requests.length, 'plan request')} from clients` : null];
      }),
      check(settings, '/console/email', Mail, 'The email setup', async () => {
        const e = await consoleApi<{ configured: boolean }>('/email');
        return [e.configured ? null : 'Email is not set up, so new clients get no invitation'];
      }),
      check(settings, '/console/health', HeartPulse, 'System health', async () => {
        const h = await consoleApi<{ status: string }>('/health');
        return [h.status === 'ok' ? null : 'Something needs a look in system health'];
      }),
    ]).then((found) => live && setNotes(found.flat()));
    return () => {
      live = false;
    };
  }, [support, plans, settings]);
  return notes;
}

export default function ConsoleHome() {
  const { me } = useConsole();
  const can = useCan();
  const notes = useAttention();
  return (
    <>
      <section className="cs-hero" data-testid="console-hero">
        <span className="cs-hero-orb a" aria-hidden="true" />
        <span className="cs-hero-orb b" aria-hidden="true" />
        <div className="cs-hero-text">
          <span className="cs-hero-eyebrow">SampCode Console</span>
          <h1>Welcome, {me.name.split(' ')[0]}.</h1>
          <p>Every client, plan, email and setting of SampCode, in one place.</p>
          <div className="cs-hero-notes" aria-live="polite">
            {notes === null ? (
              <span className="cs-chip">Checking what needs you…</span>
            ) : notes.length ? (
              notes.map((n) => (
                <Link key={n.text} href={n.href} className="cs-chip">
                  <n.icon size={15} aria-hidden="true" /> {n.text} <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ))
            ) : (
              <span className="cs-chip">
                <CircleCheck size={15} aria-hidden="true" /> Nothing is waiting for you
              </span>
            )}
          </div>
          {can('clients.manage') ? (
            <Link href="/console/organizations?new=1" className="cs-hero-btn">
              <Building2 size={17} aria-hidden="true" /> Register organization
            </Link>
          ) : null}
        </div>
        <div className="cs-hero-mark" aria-hidden="true">
          <AnimatedMark size={150} mode="reveal" />
        </div>
      </section>
      <SuperAdminOverview />
    </>
  );
}
