'use client';
/**
 * Sub-sections of Settings (Kunal, 2026-12-16): the organization's settings, "Application view
 * settings" (themes and appearance, for every member), integrations, archived surveys and the operation log.
 * Each member sees only the sections their role can open.
 * Kunal 2026-12-30: "Users & permissions" moved to the left menu (just above Settings); "Archived surveys"
 * sits before "Operation log" (the audit log, renamed). "Plan & billing" (plan, usage, invoices) follows Organization.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Archive, CreditCard, KeyRound, Mail, Monitor, PartyPopper, Plug, ScrollText, Settings, Share2, ShieldCheck } from 'lucide-react';
import { hasFeature } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { canDo } from '@/lib/permissions';

export function SettingsNav() {
  const me = useMe();
  const path = usePathname() ?? '';
  if (!me) return null;
  const on = (key: string) => hasFeature(me, key);
  const items: Array<{ href: string; label: string; icon: typeof Settings }> = [];
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings', label: 'Organization', icon: Settings });
  // Kunal 2026-12-30: the plan, plan comparison, usage, upgrade/downgrade and invoices have their own section.
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/plan', label: 'Plan & billing', icon: CreditCard });
  // ADR 0075: organization defaults of the security checks at survey entry.
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/security', label: 'Security checks', icon: ShieldCheck });
  if (me.role === 'PROGRAMMER' && on('api_keys') && canDo(me, 'api_keys'))
    items.push({ href: '/settings', label: 'API keys', icon: KeyRound });
  // Settings > Email (ADR 0074): the organization's mail server and notification emails.
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/email', label: 'Email (SMTP)', icon: Mail });
  // ADR 0095: the greeting manager (categories, own messages, occasions, preview).
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/greetings', label: 'Greetings', icon: PartyPopper });
  items.push({ href: '/settings/appearance', label: 'Application view settings', icon: Monitor });
  if (me.canManageIntegrations) items.push({ href: '/settings/integrations', label: 'Integrations', icon: Plug });
  // ADR 0096: every survey that goes live is sent to Supply360 (the organization's own connection, so every admin).
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/supply360', label: 'Supply360', icon: Share2 });
  if (me.role !== 'INTERVIEWER' && on('projects') && canDo(me, 'surveys'))
    items.push({ href: '/settings/archived', label: 'Archived surveys', icon: Archive });
  if (me.role === 'ADMIN' && on('audit_log')) items.push({ href: '/settings/audit', label: 'Operation log', icon: ScrollText });
  return (
    <nav className="tabs nx-tabs sc-settings-nav" aria-label="Settings sections" data-testid="settings-nav">
      {items.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className={path === href ? 'is-active' : undefined}>
          <Icon size={15} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}
