'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  ClipboardList,
  Building2,
  ChevronDown,
  FileBarChart,
  KeyRound,
  LayoutDashboard,
  Library,
  LifeBuoy,
  ArrowUpRight,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Settings,
  ShieldCheck,
  UserCog,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react';
import { api, hasFeature, type Me } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { BrandMark, BrandWordmark } from '@/components/neon/Brand';
import { GlobalSearch } from '@/components/neon/GlobalSearch';
import { NotificationBell } from '@/components/NotificationBell';
import { ModeToggle } from '@/components/neon/ModeToggle';
import { friendlyPath } from '@/lib/ids';
import { ProfileMenu } from '@/components/ProfileMenu';
import { ViewerStatus } from '@/components/ViewerStatus';
import { QuickCreate } from '@/components/QuickCreate';
import { Breadcrumbs, trailFor, type Crumb } from '@/components/Breadcrumbs';
import { canDo, type OptionKey } from '@/lib/permissions';
import { sectionFor } from '@/lib/sections';
import { WelcomeIntro } from '@/components/neon/WelcomeIntro';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Also active on these path prefixes. */
  match?: string[];
  /** Unread count shown on the right of the entry. */
  badge?: number;
}

/** 2026-12-31 redesign: the menu in labelled groups (order of entries unchanged). */
type NavGroupId = 'workspace' | 'operations' | 'admin' | 'help';
const NAV_GROUPS: Array<{ id: NavGroupId; label: string }> = [
  { id: 'workspace', label: 'Workspace' },
  { id: 'operations', label: 'Fieldwork & insight' },
  { id: 'admin', label: 'Administration' },
  { id: 'help', label: 'Help' },
];
function groupOf(item: NavItem): NavGroupId {
  if (item.href === '/support') return 'help';
  if (['/calls', '/automation', '/reports'].includes(item.href)) return 'operations';
  if (item.href.startsWith('/settings') || item.href === '/super-admin') return 'admin';
  return 'workspace';
}
const groupsKey = (userId?: string) => `sampcode.menu.groups${userId ? `.${userId}` : ''}`;

/** Support Assistance is for every member, whatever their role or permissions (ADR 0079). */
const SUPPORT_ITEM: NavItem = { href: '/support', label: 'Support Assistance', icon: LifeBuoy };

/** The addresses this member's left menu offers (used by the dashboard's start panel to show only those). */
export function menuHrefs(me: Me | null): Set<string> {
  return new Set(navFor(me).map((i) => i.href));
}

function navFor(me: Me | null): NavItem[] {
  if (!me) return [];
  // Entries whose feature the super admin switched off for this organization or member are hidden.
  const on = (key: string) => hasFeature(me, key);
  // ADR 0080: viewers only see the live status of the surveys shared with them.
  if (me.role === 'VIEWER')
    return [
      { href: '/', label: 'Survey status', icon: Activity },
      { href: '/settings/appearance', label: 'Settings', icon: Settings },
    ];
  if (me.role === 'INTERVIEWER')
    return [
      ...(on('cati') || on('calls') ? [{ href: '/calls', label: 'Calls', icon: PhoneCall }] : []),
      // Kunal 2026-12-16: themes and appearance live under Settings > Application view settings.
      { href: '/settings/appearance', label: 'Settings', icon: Settings },
      SUPPORT_ITEM,
    ];
  const items: NavItem[] = [];
  // ADR 0072: options an administrator switched off for this member on Users & permissions are hidden too.
  const may = (option: OptionKey) => canDo(me, option, 'view');
  if (me.superAdmin) items.push({ href: '/super-admin', label: 'Super admin', icon: ShieldCheck });
  if (on('dashboard') && may('dashboard')) items.push({ href: '/', label: 'Dashboard', icon: LayoutDashboard });
  // Issue #133: one pane for surveys and projects. Issue #144: old /projects/<id> links open the survey's Vendors tab.
  if (on('projects') && may('surveys'))
    items.push({ href: '/surveys', label: 'All surveys', icon: ClipboardList, match: ['/surveys', '/projects'] });
  if (on('projects') && may('companies')) items.push({ href: '/companies', label: 'Companies', icon: Building2 });
  if (on('library') && may('library')) items.push({ href: '/library', label: 'Question bank', icon: Library });
  if ((on('cati') || on('calls')) && may('phone')) items.push({ href: '/calls', label: 'Fieldwork calls', icon: PhoneCall });
  if (on('automation') && may('automation')) items.push({ href: '/automation', label: 'Automation', icon: Workflow });
  // Kunal 2026-12-30: one Reports entry right after Automation (ADR 0073); the five reports are tabs on the page.
  if (on('reports') && may('reports')) items.push({ href: '/reports', label: 'Reports', icon: FileBarChart });
  // Kunal 2026-12-16: "Themes & appearance" is no longer its own menu entry; it is the "Application view
  // settings" section of Settings (/settings/appearance), which every member can open.
  // Kunal 2026-12-30: "Users & permissions" (issue #145) is back in this menu, just above Settings. The
  // operation log (was "Audit log") and archived surveys stay under Settings only.
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings/users', label: 'Users & permissions', icon: UserCog });
  const viewSettings = [
    '/settings/plan',
    '/settings/appearance',
    '/settings/email',
    '/settings/greetings',
    '/settings/security',
    '/settings/integrations',
    '/settings/archived',
    '/settings/audit',
  ];
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings', label: 'Settings', icon: Settings, match: viewSettings });
  else
    items.push({
      href: '/settings/appearance',
      label: 'Settings',
      icon: Settings,
      match: ['/settings/integrations', '/settings/archived', '/settings/audit'],
    });
  if (me.role === 'PROGRAMMER' && on('api_keys') && may('api_keys')) items.push({ href: '/settings', label: 'API keys', icon: KeyRound });
  // Kunal 2026-12-30 (ADR 0079): FAQ, chat with the support team and support tickets, last in the menu.
  items.push(SUPPORT_ITEM);
  return items;
}

/**
 * Unread support messages for the menu badge: replies for the member, plus unread chats for the SampCode
 * support team. Asked every minute while the page is visible, and right away when a page says so.
 */
export function useSupportUnread(me: Me | null): number {
  const [count, setCount] = useState(0);
  // Outside viewers (ADR 0080) have no Support Assistance.
  const userId = me && me.role !== 'VIEWER' ? me.id : undefined;
  useEffect(() => {
    if (!userId) return;
    let stopped = false;
    const load = () => {
      if (document.visibilityState === 'hidden') return;
      api<{ unread: number; agent: boolean; inbox: number }>('/support/summary')
        .then((s) => !stopped && setCount(s.unread + (s.agent ? s.inbox : 0)))
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('sampcode:support-read', load);
    document.addEventListener('visibilitychange', load);
    return () => {
      stopped = true;
      clearInterval(t);
      window.removeEventListener('sampcode:support-read', load);
      document.removeEventListener('visibilitychange', load);
    };
  }, [userId]);
  return count;
}

function isActive(item: NavItem, path: string) {
  if (item.href === '/') return path === '/';
  if (item.href === '/settings') return path === '/settings' || (item.match ?? []).some((p) => path.startsWith(p));
  return [item.href, ...(item.match ?? [])].some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * Kunal 2026-12-29: the left menu can be hidden (top bar button or Ctrl+\), so a task gets the full page
 * width. The icon rail was removed 2026-12-30 (one control is enough); an old stored `rail` is ignored. Remembered per user in this browser (localStorage); phones keep the slide-in drawer.
 */
export interface MenuLayout {
  /** Menu hidden; the top bar button or Ctrl+\ brings it back. */
  hidden: boolean;
}
const MENU_DEFAULT: MenuLayout = { hidden: false };
const menuKey = (userId?: string) => `sampcode.menu${userId ? `.${userId}` : ''}`;
function readMenu(userId?: string): MenuLayout | null {
  try {
    const raw = window.localStorage.getItem(menuKey(userId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<MenuLayout>;
    return { hidden: v.hidden === true };
  } catch {
    return null;
  }
}
function saveMenu(layout: MenuLayout, userId?: string) {
  try {
    const raw = JSON.stringify(layout);
    // The per-user entry is the real one; the plain entry is read before the user is known, so the
    // page does not flash the full menu first.
    if (userId) window.localStorage.setItem(menuKey(userId), raw);
    window.localStorage.setItem(menuKey(), raw);
  } catch {
    // Private mode or storage full: the choice lasts for this page only.
  }
}
/** Ctrl+\ (Cmd+\ on a Mac), the same shortcut as Notion's sidebar. */
const isMenuShortcut = (e: KeyboardEvent) => e.key === '\\' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;

/** `forInterviewers`: the page is also for the interviewer role (the phone calling screen). */
/**
 * `forViewers`: the page is also for viewers (their account and view settings). Any other page shows a viewer the
 * survey status dashboard instead (ADR 0080).
 */
export function Shell({
  children,
  crumbs,
  forInterviewers,
  forViewers,
}: {
  children: ReactNode;
  /** The path after Dashboard at the top left of the page; made from the address when left out. */
  crumbs?: Crumb[];
  forInterviewers?: boolean;
  forViewers?: boolean;
}) {
  const me = useMe();
  const path = usePathname() ?? '/';
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [path]);
  // While the window is resized across the phone/desktop breakpoint the drawer must not animate
  // (it used to slide half-way into view); a wide window also closes it. Escape closes it too.
  const [resizing, setResizing] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      setResizing(true);
      clearTimeout(t);
      t = setTimeout(() => setResizing(false), 200);
      if (window.innerWidth >= 1024) setNavOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  const supportUnread = useSupportUnread(me);
  const items = navFor(me).map((i) => (i === SUPPORT_ITEM ? { ...i, badge: supportUnread } : i));
  // Folded menu groups, remembered per user in this browser (2026-12-31 redesign).
  const [foldedGroups, setFoldedGroups] = useState<NavGroupId[]>([]);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(groupsKey(me?.id));
      const v = raw ? (JSON.parse(raw) as unknown) : [];
      setFoldedGroups(Array.isArray(v) ? (v.filter((x) => NAV_GROUPS.some((g) => g.id === x)) as NavGroupId[]) : []);
    } catch {
      setFoldedGroups([]);
    }
  }, [me?.id]);
  const toggleGroup = (id: NavGroupId) =>
    setFoldedGroups((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      try {
        window.localStorage.setItem(groupsKey(me?.id), JSON.stringify(next));
      } catch {
        // Private mode: the choice lasts for this page only.
      }
      return next;
    });

  const [menu, setMenuState] = useState<MenuLayout>(MENU_DEFAULT);
  const userId = me?.id;
  // A change made before the signed-in user is known is kept (and saved for that user) rather than
  // overwritten by the user's older stored choice.
  const menuChanged = useRef<MenuLayout | null>(null);
  useEffect(() => {
    if (menuChanged.current) {
      if (userId) saveMenu(menuChanged.current, userId);
      return;
    }
    const stored = readMenu(userId) ?? (userId ? null : readMenu());
    if (stored) setMenuState(stored);
  }, [userId]);
  const setMenu = (next: MenuLayout) => {
    menuChanged.current = next;
    setMenuState(next);
    saveMenu(next, userId);
  };
  const toggleHidden = () => setMenu({ ...menu, hidden: !menu.hidden });
  const toggleHiddenRef = useRef(toggleHidden);
  useEffect(() => {
    toggleHiddenRef.current = toggleHidden;
  });
  const [shortcut, setShortcut] = useState('Ctrl+\\');
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut('⌘\\');
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isMenuShortcut(e) || window.innerWidth < 1024) return;
      e.preventDefault();
      toggleHiddenRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const menuClass = menu.hidden ? ' menu-hidden' : '';

  return (
    <div
      className={`nx-app${menuClass}${navOpen ? ' nav-open' : ''}${resizing ? ' nx-resizing' : ''}`}
      data-testid="app-shell"
      data-section={sectionFor(path)}
    >
      <aside className="nx-sidebar" aria-label="Main" id="nx-main-menu">
        <div className="nx-sidebar-head">
          <Link href="/" className="nx-logo" aria-label="SampCode home">
            <BrandMark size={40} className="nx-logo-mark au-logo-mark" />
            <span className="nx-logo-text">
              <BrandWordmark className="nx-logo-word" />
              <span className="nx-logo-sub">Write. Run. Ship. &middot; by Sampledge</span>
            </span>
          </Link>
          <button className="nx-icon-btn nx-only-mobile" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav className="nx-nav au-nav">
          {NAV_GROUPS.map((g) => {
            const list = items.filter((i) => groupOf(i) === g.id);
            if (!list.length) return null;
            const hasActive = list.some((i) => isActive(i, path));
            // A group with the open page never folds away.
            const open = hasActive || !foldedGroups.includes(g.id);
            return (
              <div key={g.id} className={`au-nav-group${open ? ' open' : ''}`}>
                {items.length > 4 ? (
                  <button
                    type="button"
                    className="au-nav-group-head"
                    aria-expanded={open}
                    aria-controls={`au-nav-${g.id}`}
                    onClick={() => !hasActive && toggleGroup(g.id)}
                    disabled={hasActive}
                    title={hasActive ? 'This group holds the page you are on' : open ? `Fold ${g.label}` : `Show ${g.label}`}
                  >
                    <span>{g.label}</span>
                    <ChevronDown size={13} aria-hidden="true" className="au-nav-chevron" />
                  </button>
                ) : null}
                <div className="au-nav-list" id={`au-nav-${g.id}`} hidden={!open}>
                  {list.map((item) => {
                    const Icon = item.icon;
                    const active = isActive(item, path);
                    return (
                      <Link
                        key={item.href + item.label}
                        href={item.href}
                        className={`nx-nav-item${active ? ' active' : ''}`}
                        aria-current={active ? 'page' : undefined}
                        data-section={sectionFor(item.href)}
                      >
                        <span className="au-nav-icon" aria-hidden="true">
                          <Icon size={17} />
                        </span>
                        <span className="au-nav-label">{item.label}</span>
                        {item.badge ? (
                          <span className="nx-nav-badge" data-testid="support-unread-badge">
                            {item.badge > 99 ? '99+' : item.badge}
                            <span className="sr-only"> unread</span>
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
        {items.some((i) => i.href === '/support') ? (
          <Link href="/support" className="au-nav-help" data-testid="nav-help-card" onClick={() => setNavOpen(false)}>
            <span className="au-help-beacon" aria-hidden="true">
              <i />
              <i />
              <LifeBuoy size={20} />
            </span>
            <span className="au-help-text">
              <strong>Stuck? We&apos;re here.</strong>
              <span>Guides, answers and a chat with our team.</span>
            </span>
            <ArrowUpRight size={16} className="au-help-go" aria-hidden="true" />
          </Link>
        ) : (
          <div className="au-nav-foot" aria-hidden="true">
            <span className="au-nav-foot-glow" />
            <span className="au-nav-foot-text">Write. Run. Ship.</span>
          </div>
        )}
      </aside>
      <div className="nx-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />
      {me ? <WelcomeIntro name={me.name} organization={me.tenant?.name} /> : null}

      <div className="nx-main">
        <header className="topbar nx-topbar">
          <button className="nx-icon-btn nx-only-mobile" onClick={() => setNavOpen(true)} aria-label="Open menu">
            <Menu size={18} />
          </button>
          <button
            type="button"
            className="nx-icon-btn nx-menu-toggle nx-only-desktop"
            onClick={toggleHidden}
            aria-label={menu.hidden ? 'Show menu' : 'Hide menu'}
            aria-controls="nx-main-menu"
            aria-expanded={!menu.hidden}
            data-tip={menu.hidden ? `Show menu (${shortcut})` : `Hide menu for full page view (${shortcut})`}
            data-testid="menu-toggle"
          >
            {menu.hidden ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
          </button>
          {/* With the menu hidden (or on phones) the brand moves into the top bar. */}
          <Link href="/" className="au-topbar-brand" aria-label="SampCode home">
            <BrandMark size={28} className="au-logo-mark" />
            <BrandWordmark className="au-topbar-word" />
          </Link>
          {me && me.role !== 'INTERVIEWER' && me.role !== 'VIEWER' ? <GlobalSearch /> : null}
          <div className="spacer" />
          {me && me.role !== 'VIEWER' ? <QuickCreate me={me} /> : null}
          <ModeToggle />
          {me && me.role !== 'INTERVIEWER' && me.role !== 'VIEWER' ? <NotificationBell /> : null}
          {me ? <ProfileMenu me={me} /> : null}
        </header>
        {/* Keyed by address: each page fades and rises in when it opens (aurora.css .au-page). */}
        <main className="container nx-container au-page" key={path}>
          {me?.role === 'INTERVIEWER' && !forInterviewers ? (
            <section className="panel" data-testid="interviewer-notice">
              <h1>Use the interviewer app</h1>
              <p>
                Your account is for interviewing. For face-to-face interviews, sign in to the SampCode interviewer (CAPI) app on your tablet
                or phone. For phone interviews, open <Link href="/calls">Calls</Link>.
              </p>
            </section>
          ) : me?.role === 'VIEWER' && !forViewers ? (
            <ViewerStatus />
          ) : (
            <>
              {/* Viewers and interviewers have no dashboard to go back to. Shown before the member is known too,
                  so the page does not jump down when the trail appears (2026-12-31 performance work, CLS). */}
              {!me || (me.role !== 'VIEWER' && me.role !== 'INTERVIEWER') ? (
                <Breadcrumbs
                  trail={crumbs ?? trailFor(path, !me || me.role === 'ADMIN' ? '/settings' : '/settings/appearance')}
                  path={path}
                />
              ) : null}
              {children}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const e = error as { message?: string; body?: { issues?: Array<{ path: string; message: string }> } };
  return (
    <div className="error-text" role="alert">
      {e.message ?? String(error)}
      {e.body?.issues?.length ? (
        <ul>
          {e.body.issues.slice(0, 10).map((i, n) => (
            <li key={n}>
              <span title={i.path}>{i.path ? friendlyPath(i.path) : '(root)'}</span>: {i.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * Copy text to the clipboard. `navigator.clipboard` exists only on https (and localhost), so on a plain
 * http address the hidden-textarea fallback does it; returns whether it worked.
 */
export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the fallback.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function CopyField({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = setTimeout(() => setState('idle'), 1800);
    return () => clearTimeout(t);
  }, [state]);
  return (
    <div className="copy">
      <input readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={async () => setState((await copyText(value)) ? 'copied' : 'failed')} aria-live="polite">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Select and copy' : 'Copy'}
      </button>
    </div>
  );
}
