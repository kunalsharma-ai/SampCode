'use client';
/**
 * Dashboard style (Kunal 2027-01-01): "Night Ops" (dark control room, the default) or "Daylight Editorial"
 * (bright, bold type). Look only: the same cards, numbers and actions either way. Remembered per user in this
 * browser (localStorage), like the card layout.
 */
import { useCallback, useEffect, useState } from 'react';

export type DashboardLook = 'pro' | 'night' | 'daylight';
export const DASHBOARD_LOOKS: Array<{ id: DashboardLook; label: string }> = [
  // Kunal 2027-01-01 (evening): the standard look matches the rest of the platform; the other two stay as options.
  { id: 'pro', label: 'Standard' },
  { id: 'night', label: 'Night Ops' },
  { id: 'daylight', label: 'Daylight' },
];

// v2: everyone starts on the standard look once (earlier picks were made when Night Ops was the default).
const key = (userId?: string) => `sampcode.dashboard.look.v2${userId ? `.${userId}` : ''}`;
const valid = (v: unknown): v is DashboardLook => v === 'pro' || v === 'night' || v === 'daylight';

function read(userId?: string): DashboardLook | null {
  try {
    const v = window.localStorage.getItem(key(userId));
    return valid(v) ? v : null;
  } catch {
    return null;
  }
}

export function useDashboardLook(userId?: string) {
  const [look, setLook] = useState<DashboardLook>('pro');
  useEffect(() => {
    setLook((userId ? read(userId) : null) ?? read() ?? 'pro');
  }, [userId]);
  const choose = useCallback(
    (next: DashboardLook) => {
      setLook(next);
      try {
        if (userId) window.localStorage.setItem(key(userId), next);
        window.localStorage.setItem(key(), next);
      } catch {
        // Private mode or storage full: the choice lasts for this page only.
      }
    },
    [userId],
  );
  return { look, choose };
}
