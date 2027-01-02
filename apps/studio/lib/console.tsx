'use client';
/**
 * The super admin pages serve two places (ADR 0106): the studio at /super-admin and the SampCode Console at /console.
 * This file holds what differs: which API address is called, where links lead, and what the signed-in Console
 * administrator may change. In the studio everything is as before.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, type ComponentProps, type ReactNode } from 'react';
import { api, ApiError } from './api';

export type ConsolePermission = `${'clients' | 'users' | 'plans' | 'support' | 'settings'}.${'view' | 'manage'}` | 'audit.view';

export interface ConsoleAdmin {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'SUPPORT' | 'VIEWER' | 'CUSTOM';
  permissions: ConsolePermission[];
  owner: boolean;
  twoStep: boolean;
  status: 'active' | 'invited' | 'disabled';
  lastLoginAt: string | null;
  createdAt: string;
}
/** `fromMaster`: opened from the Master Console, without a sign-in here. */
export type ConsoleMe = ConsoleAdmin & { twoStepRequired: boolean; fromMaster: boolean };

export const isConsolePath = (path: string | null | undefined) => path === '/console' || !!path?.startsWith('/console/');
export const useInConsole = () => isConsolePath(usePathname());

/** Calls the Console API. Someone who must still set up two-step sign-in is taken to the page for it. */
export async function consoleApi<T = unknown>(path: string, init?: Parameters<typeof api>[1]): Promise<T> {
  try {
    return await api<T>(`/console${path}`, init);
  } catch (e) {
    if (e instanceof ApiError && e.body.code === 'TWO_STEP_REQUIRED' && window.location.pathname !== '/console/account')
      window.location.href = '/console/account';
    throw e;
  }
}

/** For pages shown in both places: in the Console, `/super/x` and the other addresses are its own copies under `/console`. */
export const adminApi = <T = unknown,>(path: string, init?: Parameters<typeof api>[1]): Promise<T> =>
  isConsolePath(window.location.pathname) ? consoleApi<T>(path.replace(/^\/super\//, '/'), init) : api<T>(path, init);

/** The address of a studio super admin page, in the Console. */
const consoleHref = (href: string) =>
  href.replace(/^\/super-admin/, '/console').replace(/^\/settings\/integrations$/, '/console/integrations/setup');

export function AdminLink({ href, ...rest }: Omit<ComponentProps<typeof Link>, 'href'> & { href: string }) {
  return <Link {...rest} href={useInConsole() ? consoleHref(href) : href} />;
}

export const ConsoleContext = createContext<{ me: ConsoleMe; reload: () => Promise<void> } | null>(null);

export function useConsole() {
  const c = useContext(ConsoleContext);
  if (!c) throw new Error('useConsole must be used inside the Console');
  return c;
}

/** Whether the signed-in person may do something. Always yes in the studio, where only super admins get this far. */
export function useCan() {
  const c = useContext(ConsoleContext);
  return (p: ConsolePermission) => !c || c.me.permissions.includes(p);
}

/** Greys out everything inside for a Console role that may look but not change. The API refuses the change as well. */
export function Allowed({ to, children }: { to: ConsolePermission; children: ReactNode }) {
  const ok = useCan()(to);
  return (
    <fieldset className="cs-allowed" disabled={!ok}>
      {ok ? null : <p className="muted small">Your Console role can look at this, but not change it.</p>}
      {children}
    </fieldset>
  );
}
