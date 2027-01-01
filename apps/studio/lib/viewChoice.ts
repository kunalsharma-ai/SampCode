'use client';
/**
 * Page layouts (Kunal 2027-01-01, "build all three"): pages with a new layout keep their old one as a second view
 * (Companies: profiles or table; All surveys: board or list). The choice is remembered per user in this browser.
 */
import { useCallback, useEffect, useState } from 'react';

export function useViewChoice<T extends string>(page: string, userId: string | undefined, views: readonly T[], fallback: T) {
  const key = (id?: string) => `sampcode.view.${page}${id ? `.${id}` : ''}`;
  const [view, setView] = useState<T>(fallback);
  useEffect(() => {
    try {
      const saved = (userId && window.localStorage.getItem(key(userId))) || window.localStorage.getItem(key());
      if (saved && (views as readonly string[]).includes(saved)) setView(saved as T);
    } catch {
      // Storage blocked: keep the default view.
    }
  }, [userId]);
  const choose = useCallback(
    (next: T) => {
      setView(next);
      try {
        if (userId) window.localStorage.setItem(key(userId), next);
        window.localStorage.setItem(key(), next);
      } catch {
        // Private mode: the choice lasts for this page only.
      }
    },
    [userId],
  );
  return [view, choose] as const;
}
