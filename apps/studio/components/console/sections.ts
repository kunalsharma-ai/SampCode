/** The sections of the SampCode Console: its menu, who sees each, and the icon of each page's heading. */
import {
  Activity,
  Building2,
  CreditCard,
  Globe2,
  HeartPulse,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  LockKeyhole,
  Mail,
  PlugZap,
  Receipt,
  ShieldCheck,
  UserCog,
  Users,
  Workflow,
  type LucideIcon,
} from 'lucide-react';
import type { ConsoleMe, ConsolePermission } from '@/lib/console';

type Tone = 0 | 1 | 2 | 3 | 4 | 5;
export interface Section {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: Tone;
  /** 'owner': Console owners only. */
  need: ConsolePermission | 'owner';
}

export const SECTION_GROUPS: Array<{ label: string; sections: Section[] }> = [
  {
    label: 'Clients',
    sections: [
      { href: '/console', label: 'Overview', icon: LayoutGrid, tone: 0, need: 'clients.view' },
      { href: '/console/organizations', label: 'Organizations', icon: Building2, tone: 0, need: 'clients.view' },
      { href: '/console/members', label: 'Users', icon: Users, tone: 1, need: 'users.view' },
      { href: '/console/support', label: 'Support inbox', icon: LifeBuoy, tone: 3, need: 'support.view' },
    ],
  },
  {
    label: 'Subscriptions',
    sections: [
      { href: '/console/plans', label: 'Plans & features', icon: CreditCard, tone: 2, need: 'plans.view' },
      { href: '/console/billing', label: 'Billing', icon: Receipt, tone: 5, need: 'plans.view' },
      { href: '/console/automation', label: 'Automation', icon: Workflow, tone: 3, need: 'settings.view' },
    ],
  },
  {
    label: 'Platform',
    sections: [
      { href: '/console/email', label: 'Email', icon: Mail, tone: 1, need: 'settings.view' },
      { href: '/console/client-sign-in', label: 'Client sign-in', icon: KeyRound, tone: 3, need: 'settings.view' },
      { href: '/console/integrations', label: 'Integrations', icon: PlugZap, tone: 2, need: 'settings.view' },
      { href: '/console/website', label: 'Website & SEO', icon: Globe2, tone: 0, need: 'settings.view' },
      { href: '/console/health', label: 'System health', icon: HeartPulse, tone: 4, need: 'settings.view' },
    ],
  },
  {
    label: 'Security',
    sections: [
      { href: '/console/admins', label: 'Console admins', icon: UserCog, tone: 5, need: 'owner' },
      { href: '/console/security', label: 'Sign-in rules', icon: LockKeyhole, tone: 4, need: 'owner' },
      { href: '/console/activity', label: 'Audit log', icon: Activity, tone: 3, need: 'audit.view' },
    ],
  },
];

const ACCOUNT = { href: '/console/account', label: 'My account', icon: ShieldCheck, tone: 1 as Tone, need: null };
const ALL = [...SECTION_GROUPS.flatMap((g) => g.sections), ACCOUNT];

export const mayOpen = (me: ConsoleMe, need: Section['need'] | null) =>
  need === null || (!me.twoStepRequired && (need === 'owner' ? me.owner : me.permissions.includes(need)));

/** The section a page belongs to; an organization's own page belongs to Organizations. */
export const consoleSection = (path: string | null) =>
  ALL.find((s) => (s.href === '/console' ? path === s.href : path === s.href || path?.startsWith(`${s.href}/`)));
