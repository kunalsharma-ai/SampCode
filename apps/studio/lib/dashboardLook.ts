'use client';
/**
 * Dashboard style (Kunal 2027-01-01): "Night Ops" (dark control room, the default) or "Daylight Editorial"
 * (bright, bold type). Look only: the same cards, numbers and actions either way. Remembered per user in this
 * browser (localStorage), like the card layout.
 */
import { useCallback, useEffect, useState } from 'react';

export type DashboardLook = 'night' | 'daylight';
export const DASHBOARD_LOOKS: Array<{ id: DashboardLook; label: string }> = [
  { id: 'night', label: 'Night Ops' },
  { id: 'daylight', label: 'Daylight' },
];

const key = (userId?: string) => `sampcode.dashboard.look${userId ? `.${userId}` : ''}`;
const valid = (v: unknown): v is DashboardLook => v === 'night' || v === 'daylight';

function read(userId?: string): DashboardLook | null {
  try {
    const v = window.localStorage.getItem(key(userId));
    return valid(v) ? v : null;
  } catch {
    return null;
  }
}

export function useDashboardLook(userId?: string) {
  const [look, setLook] = useState<DashboardLook>('night');
  useEffect(() => {
    setLook((userId ? read(userId) : null) ?? read() ?? 'night');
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
