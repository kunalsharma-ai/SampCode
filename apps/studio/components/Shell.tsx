'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ClipboardList,
  Building2,
  FileBarChart,
  ChevronsLeft,
  ChevronsRight,
  KeyRound,
  LayoutDashboard,
  Library,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Settings,
  ShieldCheck,
  Sparkles,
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
import { useConfirm } from '@/components/neon/ConfirmDialog';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Also active on these path prefixes. */
  match?: string[];
  /** A group that opens to show these entries (Reports, ADR 0073). */
  children?: Array<{ href: string; label: string; testId: string }>;
}

/** The Reports group's entries (ADR 0073), in menu order. */
export const REPORT_LINKS = [
  { href: '/reports/overall', label: 'Overall report', testId: 'nav-report-overall' },
  { href: '/reports/conversion', label: 'Conversion report', testId: 'nav-report-conversion' },
  { href: '/reports/client', label: 'Client report', testId: 'nav-report-client' },
  { href: '/reports/vendor', label: 'Vendor report', testId: 'nav-report-vendor' },
  { href: '/reports/clicks', label: 'Clicks report', testId: 'nav-report-clicks' },
];

function navFor(me: Me | null): NavItem[] {
  if (!me) return [];
  // Entries whose feature the super admin switched off for this organization or member are hidden.
  const on = (key: string) => hasFeature(me, key);
  if (me.role === 'INTERVIEWER')
    return [
      ...(on('cati') || on('calls') ? [{ href: '/calls', label: 'Calls', icon: PhoneCall }] : []),
      // Kunal 2026-12-16: themes and appearance live under Settings > Application view settings.
      { href: '/settings/appearance', label: 'Settings', icon: Settings },
    ];
  const items: NavItem[] = [];
  if (me.superAdmin) items.push({ href: '/super-admin', label: 'Super admin', icon: ShieldCheck });
  if (on('dashboard')) items.push({ href: '/', label: 'Dashboard', icon: LayoutDashboard });
  // Issue #133: one pane for surveys and projects. Issue #144: old /projects/<id> links open the survey's Vendors tab.
  if (on('projects')) items.push({ href: '/surveys', label: 'All surveys', icon: ClipboardList, match: ['/surveys', '/projects'] });
  if (on('projects')) items.push({ href: '/companies', label: 'Companies', icon: Building2 });
  if (on('library')) items.push({ href: '/library', label: 'Question bank', icon: Library });
  if (me.role !== 'VIEWER' && (on('cati') || on('calls'))) items.push({ href: '/calls', label: 'Fieldwork calls', icon: PhoneCall });
  if (on('automation')) items.push({ href: '/automation', label: 'Automation', icon: Workflow });
  // Kunal 2026-12-30: a Reports section right after Automation, combining every survey (ADR 0073).
  if (on('reports')) items.push({ href: '/reports', label: 'Reports', icon: FileBarChart, children: REPORT_LINKS });
  // Kunal 2026-12-16: "Themes & appearance" is no longer its own menu entry; it is the "Application view
  // settings" section of Settings (/settings/appearance), which every member can open.
  const viewSettings = ['/settings/appearance', '/settings/integrations', '/settings/users', '/settings/audit'];
  if (me.role === 'ADMIN' && on('settings')) items.push({ href: '/settings', label: 'Settings', icon: Settings, match: viewSettings });
  else
    items.push({ href: '/settings/appearance', label: 'Settings', icon: Settings, match: ['/settings/integrations', '/settings/audit'] });
  // Kunal 2026-12-26: "Users & permissions" (issue #145) and "Audit log" are only under Settings, not in this menu.
  if (me.role === 'PROGRAMMER' && on('api_keys')) items.push({ href: '/settings', label: 'API keys', icon: KeyRound });
  return items;
}

function isActive(item: NavItem, path: string) {
  if (item.href === '/') return path === '/';
  if (item.href === '/settings') return path === '/settings' || (item.match ?? []).some((p) => path.startsWith(p));
  return [item.href, ...(item.match ?? [])].some((p) => path === p || path.startsWith(`${p}/`));
}

interface PlanSummary {
  plan: { name: string };
  limits: { completesPerMonth: number | null };
  usage: { completesThisMonth: number };
}

/** The organization's plan and this month's completes, from GET /api/plan. */
function PlanCard({ me }: { me: Me }) {
  const [plan, setPlan] = useState<PlanSummary | null>(null);
  useEffect(() => {
    if (me.role === 'INTERVIEWER') return;
    void api<PlanSummary>('/plan').then(setPlan, () => undefined);
  }, [me.role]);
  if (!plan) return null;
  const limit = plan.limits.completesPerMonth;
  const used = plan.usage.completesThisMonth;
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return (
    <div className="nx-plan" data-testid="sidebar-plan">
      <div className="nx-plan-title">
        <Sparkles size={15} aria-hidden="true" /> SampCode {plan.plan.name}
      </div>
      <div className="small muted">
        {used.toLocaleString()} completes this month{limit ? ` of ${limit.toLocaleString()}` : ' (unlimited)'}
      </div>
      {limit ? (
        <div className="nx-meter" role="progressbar" aria-label="Completes this month" aria-valuenow={pct}>
          <div style={{ width: `${pct}%` }} />
        </div>
      ) : null}
      {me.role === 'ADMIN' ? (
        <Link href="/settings" className="nx-plan-link">
          Manage plan
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Kunal 2026-12-29: the left menu can be folded to an icon rail or hidden, so a task gets the full page
 * width. Remembered per user in this browser (localStorage); phones keep the slide-in drawer.
 */
export interface MenuLayout {
  /** Icons only (a 72px rail) instead of the full 248px menu. */
  rail: boolean;
  /** Menu hidden; the top bar button or Ctrl+\ brings it back. */
  hidden: boolean;
}
const MENU_DEFAULT: MenuLayout = { rail: false, hidden: false };
const menuKey = (userId?: string) => `sampcode.menu${userId ? `.${userId}` : ''}`;
function readMenu(userId?: string): MenuLayout | null {
  try {
    const raw = window.localStorage.getItem(menuKey(userId));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<MenuLayout>;
    return { rail: v.rail === true, hidden: v.hidden === true };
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

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** `forInterviewers`: the page is also for the interviewer role (the phone calling screen). */
export function Shell({ children, crumbs, forInterviewers }: { children: ReactNode; crumbs?: ReactNode; forInterviewers?: boolean }) {
  const confirm = useConfirm();
  const me = useMe();
  const path = usePathname() ?? '/';
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => setNavOpen(false), [path]);
  // The Reports group is open while a report is shown and closed elsewhere, until the member clicks it.
  const [reportsOpen, setReportsOpen] = useState<boolean | null>(null);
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
  const items = navFor(me);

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
  const toggleRail = () => setMenu({ ...menu, rail: !menu.rail });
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
  const menuClass = menu.hidden ? ' menu-hidden' : menu.rail ? ' menu-rail' : '';

  return (
    <div className={`nx-app${menuClass}${navOpen ? ' nav-open' : ''}${resizing ? ' nx-resizing' : ''}`} data-testid="app-shell">
      <aside className="nx-sidebar" aria-label="Main" id="nx-main-menu">
        <div className="nx-sidebar-head">
          <Link href="/" className="nx-logo" aria-label="SampCode home">
            <BrandMark size={40} className="nx-logo-mark" />
            <span className="nx-logo-text">
              <BrandWordmark className="nx-logo-word" />
              <span className="nx-logo-sub">Write. Run. Ship. &middot; by Sampledge</span>
            </span>
          </Link>
          <button className="nx-icon-btn nx-only-mobile" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav className="nx-nav">
          {items.map((item) => {
            const Icon = item.icon;
            const active = isActive(item, path);
            if (item.children) {
              const open = reportsOpen ?? active;
              return (
                <div key={item.href} className={`nx-nav-group${open ? ' open' : ''}`}>
                  <button
                    type="button"
                    className={`nx-nav-item nx-nav-group-head${active ? ' active' : ''}`}
                    aria-expanded={open}
                    aria-controls="nx-nav-reports"
                    onClick={() => setReportsOpen(!open)}
                    data-testid="nav-reports"
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span>{item.label}</span>
                    <ChevronDown size={16} className="nx-nav-group-chevron" aria-hidden="true" />
                  </button>
                  {open ? (
                    <div className="nx-nav-sub" id="nx-nav-reports" role="group" aria-label={item.label}>
                      {item.children.map((c) => {
                        const here = path === c.href || path.startsWith(`${c.href}/`);
                        return (
                          <Link
                            key={c.href}
                            href={c.href}
                            className={`nx-nav-subitem${here ? ' active' : ''}`}
                            aria-current={here ? 'page' : undefined}
                            data-testid={c.testId}
                          >
                            {c.label}
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            }
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nx-nav-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                data-tip={item.label}
              >
                <Icon size={18} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="nx-sidebar-foot">
          <button
            type="button"
            className="nx-text-btn nx-rail-toggle nx-only-desktop"
            onClick={toggleRail}
            aria-label={menu.rail ? 'Expand menu' : 'Collapse menu to icons'}
            data-tip={menu.rail ? 'Expand menu' : 'Icons only'}
            data-testid="menu-rail-toggle"
          >
            {menu.rail ? <ChevronsRight size={16} aria-hidden="true" /> : <ChevronsLeft size={16} aria-hidden="true" />}
            <span className="nx-rail-toggle-text">Collapse menu</span>
          </button>
          {me ? <PlanCard me={me} /> : null}
          {me ? (
            <div className="nx-account">
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="nx-text-btn nx-sign-out"
                  data-tip="Sign out"
                  onClick={async () => {
                    await api('/auth/logout', { method: 'POST' });
                    window.location.href = '/login';
                  }}
                >
                  <LogOut size={14} aria-hidden="true" /> <span className="nx-sign-out-text">Sign out</span>
                </button>
                <button
                  className="nx-text-btn"
                  title="Ends your sessions on every computer and phone"
                  data-testid="sign-out-everywhere"
                  onClick={async () => {
                    if (
                      !(await confirm({
                        title: 'Sign out on every device?',
                        message: 'This includes this one.',
                        confirmLabel: 'Sign out everywhere',
                        tone: 'danger',
                      }))
                    )
                      return;
                    await api('/auth/logout-all', { method: 'POST' });
                    window.location.href = '/login';
                  }}
                >
                  Sign out everywhere
                </button>
                <Link href="/account" className="nx-text-btn" data-testid="my-account">
                  My account
                </Link>
              </div>
            </div>
          ) : null}
        </div>
      </aside>
      <div className="nx-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />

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
          {me && me.role !== 'INTERVIEWER' ? <GlobalSearch /> : null}
          {crumbs ? <nav className="muted small nx-crumbs">{crumbs}</nav> : null}
          <div className="spacer" />
          <ModeToggle />
          {me && me.role !== 'INTERVIEWER' ? <NotificationBell /> : null}
          {me ? (
            <div className="nx-user" title={`${me.name} · ${me.email}`}>
              <span className="nx-avatar" aria-hidden="true">
                {initials(me.name)}
              </span>
              <span className="nx-user-text">
                <strong>
                  {me.name} · {me.role.toLowerCase()}
                </strong>
                <span className="muted small">{me.tenant.name}</span>
              </span>
            </div>
          ) : null}
        </header>
        <main className="container nx-container">
          {me?.role === 'INTERVIEWER' && !forInterviewers ? (
            <section className="panel" data-testid="interviewer-notice">
              <h1>Use the interviewer app</h1>
              <p>
                Your account is for interviewing. For face-to-face interviews, sign in to the SampCode interviewer (CAPI) app on your tablet
                or phone. For phone interviews, open <Link href="/calls">Calls</Link>.
              </p>
            </section>
          ) : (
            children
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
