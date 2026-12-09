'use client';
/**
 * Studio feedback V2: light / dark / system colour mode right in the top bar. It changes the same
 * setting as Appearance (saved to the member's account), and keeps the chosen theme preset.
 */
import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react';
import type { ThemeMode } from '@zapx/quantum';
import { useTheme } from '@/lib/theme/ThemeProvider';

const MODES: Array<{ mode: ThemeMode; label: string; icon: LucideIcon }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
  { mode: 'system', label: 'As per system', icon: Monitor },
];

export function ModeToggle() {
  const { appearance, update } = useTheme();
  return (
    <div className="nx-mode-toggle" role="radiogroup" aria-label="Page colours: light, dark or as per system" data-testid="mode-toggle">
      {MODES.map(({ mode, label, icon: Icon }) => {
        const on = appearance.mode === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${label} mode`}
            title={`${label} mode`}
            className={on ? 'on' : undefined}
            onClick={() => update({ mode })}
          >
            <Icon size={15} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
