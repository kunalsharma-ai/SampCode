'use client';
/**
 * Top-bar page colours button: Light (white pages), Dark or As per system, one click away on every
 * page and on phones. It changes the same setting as the Appearance page (saved to the member's
 * account, so both stay in step) and keeps the chosen theme preset. A disclosure (button + panel);
 * the three modes are a radio group with arrow keys.
 */
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown, Monitor, Moon, Settings2, Sun, type LucideIcon } from 'lucide-react';
import { PRESETS, SIGNATURE_PRESET_IDS, type ThemeMode } from '@zapx/quantum';
import { useTheme } from '@/lib/theme/ThemeProvider';

const MODES: Array<{ mode: ThemeMode; label: string; hint: string; icon: LucideIcon }> = [
  { mode: 'light', label: 'Light', hint: 'White pages', icon: Sun },
  { mode: 'dark', label: 'Dark', hint: 'Dark pages, easy on the eyes', icon: Moon },
  { mode: 'system', label: 'As per system', hint: 'Follows your computer or phone', icon: Monitor },
];

export function ModeToggle() {
  const { appearance, resolved, update } = useTheme();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);
  const index = Math.max(
    0,
    MODES.findIndex((m) => m.mode === appearance.mode),
  );
  const current = MODES[index]!;
  // With "As per system" the icon shows what the page uses right now.
  const Icon = current.mode === 'system' ? (resolved.scheme === 'dark' ? Moon : Sun) : current.icon;

  useEffect(() => {
    if (!open) return;
    items.current[index]?.focus();
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
    // Focus the selected mode only when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      close();
    }
  };

  const onItemKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (i + step + MODES.length) % MODES.length;
    update({ mode: MODES[next]!.mode });
    items.current[next]?.focus();
  };

  return (
    <div className="nx-mode-menu" ref={root} onKeyDown={onKey} data-testid="mode-toggle">
      <button
        ref={trigger}
        type="button"
        className="nx-mode-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Page colours: ${current.label}`}
        title="Page colours: light, dark or as per system"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon size={16} aria-hidden />
        <span className="nx-mode-trigger-name">{current.label}</span>
        <ChevronDown size={13} aria-hidden className="nx-mode-chevron" />
      </button>
      {open ? (
        <div id={panelId} className="nx-mode-panel" role="dialog" aria-label="Page colours">
          <div role="radiogroup" aria-label="Page colours" className="nx-mode-list">
            {MODES.map(({ mode, label, hint, icon: ItemIcon }, i) => {
              const on = appearance.mode === mode;
              return (
                <button
                  key={mode}
                  ref={(el) => {
                    items.current[i] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  className={`nx-mode-item${on ? ' on' : ''}`}
                  onClick={() => update({ mode })}
                  onKeyDown={(e) => onItemKey(e, i)}
                >
                  <ItemIcon size={16} aria-hidden />
                  <span className="nx-mode-item-text">
                    <span>{label}</span>
                    <span className="muted small" aria-hidden>
                      {hint}
                    </span>
                  </span>
                  {on ? <Check size={15} aria-hidden className="nx-mode-check" /> : null}
                </button>
              );
            })}
          </div>
          {/* 2026-12-31 redesign: the eight signature themes, one click away. */}
          <div className="au-theme-quick" role="radiogroup" aria-label="Theme" data-testid="quick-themes">
            {SIGNATURE_PRESET_IDS.map((id) => {
              const p = PRESETS[id];
              const on = appearance.preset === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={p.name}
                  title={p.name}
                  className={`au-theme-dot${on ? ' on' : ''}`}
                  style={{
                    background: `linear-gradient(135deg, ${p.accents[0]}, ${p.accents[2]} 55%, ${p.accents[1]})`,
                  }}
                  onClick={() => update({ preset: id })}
                >
                  {on ? <Check size={13} aria-hidden /> : null}
                </button>
              );
            })}
          </div>
          <Link href="/settings/appearance" className="nx-mode-more" onClick={() => setOpen(false)} data-testid="mode-appearance-link">
            <Settings2 size={14} aria-hidden /> Application view settings
          </Link>
        </div>
      ) : null}
    </div>
  );
}
