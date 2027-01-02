'use client';
/**
 * The SampCode Console's own frame (ADR 0106): menu by permission, top bar and the signed-in administrator. It uses the
 * Console session only, never the studio's. Keeps people out of pages their role cannot open; the API does too.
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { LogOut, Menu, ShieldAlert, X } from 'lucide-react';
import { ConsoleContext, consoleApi, type ConsoleMe } from '@/lib/console';
import { BrandMark, BrandWordmark } from '@/components/neon/Brand';
import { ModeToggle } from '@/components/neon/ModeToggle';
import { ErrorNote } from '@/components/Shell';
import { SECTION_GROUPS, consoleSection, mayOpen } from './sections';
import { ROLE_LABEL } from './roles';

export function ConsoleShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<ConsoleMe | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [navOpen, setNavOpen] = useState(false);
  const reload = useCallback(() => consoleApi<ConsoleMe>('/me').then(setMe, setError), []);
  useEffect(() => void reload(), [reload]);
  useEffect(() => setNavOpen(false), [path]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setNavOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const groups = me
    ? SECTION_GROUPS.map((g) => ({ ...g, sections: g.sections.filter((s) => mayOpen(me, s.need)) })).filter((g) => g.sections.length)
    : [];
  const section = consoleSection(path);
  const allowed = !!me && mayOpen(me, section?.need ?? null);
  // Someone whose role has no overview starts on the first page they do have.
  const start = groups[0]?.sections[0]?.href ?? '/console/account';
  const goTo = me && !allowed && (path === '/console' || me.twoStepRequired) ? start : null;
  useEffect(() => {
    if (goTo) router.replace(goTo);
  }, [goTo, router]);

  const signOut = () =>
    consoleApi('/logout', { method: 'POST' }).then(() => {
      window.location.href = '/console/login';
    }, setError);

  return (
    <div className={`nx-app cs-app${navOpen ? ' nav-open' : ''}`} data-testid="console-shell" data-section="settings">
      <aside className="nx-sidebar cs-sidebar" aria-label="Console menu" id="cs-menu">
        <div className="nx-sidebar-head">
          <Link href={start} className="nx-logo" aria-label="SampCode Console home">
            <BrandMark size={40} className="nx-logo-mark au-logo-mark" />
            <span className="nx-logo-text">
              <BrandWordmark className="nx-logo-word" />
              <span className="cs-badge">Console</span>
            </span>
          </Link>
          <button className="nx-icon-btn nx-only-mobile" onClick={() => setNavOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <nav className="nx-nav au-nav">
          {groups.map((g) => (
            <div key={g.label} className="au-nav-group open">
              <span className="cs-group">{g.label}</span>
              <div className="au-nav-list">
                {g.sections.map((s) => {
                  const active = section?.href === s.href;
                  return (
                    <Link
                      key={s.href}
                      href={s.href}
                      className={`nx-nav-item${active ? ' active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                    >
                      <span className={`au-nav-icon cs-nav-icon tone-${s.tone}`} aria-hidden="true">
                        <s.icon size={17} />
                      </span>
                      <span className="au-nav-label">{s.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      <div className="nx-scrim" onClick={() => setNavOpen(false)} aria-hidden="true" />
      <div className="nx-main">
        <header className="topbar nx-topbar">
          <button
            className="nx-icon-btn nx-only-mobile"
            onClick={() => setNavOpen(true)}
            aria-label="Open menu"
            aria-controls="cs-menu"
            aria-expanded={navOpen}
          >
            <Menu size={18} />
          </button>
          <strong className="cs-where">{section?.label}</strong>
          {me?.fromMaster ? <span className="badge good cs-from">Opened from the Master Console</span> : null}
          <div className="spacer" />
          <ModeToggle />
          {me ? (
            <>
              <Link href="/console/account" className="cs-person" data-testid="console-me">
                <span className="cs-avatar" aria-hidden="true">
                  {me.name.trim()[0]?.toUpperCase()}
                </span>
                <span className="cs-person-text">
                  <strong>{me.name}</strong>
                  <span className="muted small">{ROLE_LABEL[me.role]}</span>
                </span>
              </Link>
              <button className="nx-icon-btn" onClick={() => void signOut()} aria-label="Sign out" title="Sign out">
                <LogOut size={17} aria-hidden="true" />
              </button>
            </>
          ) : null}
        </header>
        <main className="container nx-container au-page" key={path}>
          <ErrorNote error={error} />
          {!me || goTo ? (
            error ? null : (
              <div className="nx-skeleton" style={{ height: 320 }} />
            )
          ) : allowed ? (
            <ConsoleContext.Provider value={{ me, reload }}>{children}</ConsoleContext.Provider>
          ) : (
            <section className="panel nx-card" data-testid="console-denied">
              <h1>
                <ShieldAlert size={22} aria-hidden="true" /> Your role does not include this page
              </h1>
              <p className="muted">Ask a Console owner if you need it.</p>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
