'use client';
/**
 * Kunal 2026-12-30: "Customize" on the dashboard. A menu under the button lists every card: tick to show or
 * hide it, and pick its width (main column cards only). "Reset to default" brings back the default
 * dashboard. The look follows the Customize menu on All surveys.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Plus, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { DASHBOARD_CARDS, WIDTH_LABEL, type CardWidth, type useDashboardLayout } from '@/lib/dashboardLayout';

export function DashboardCustomize({ layout, onNew }: { layout: ReturnType<typeof useDashboardLayout>; onNew?: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // The menu opens leftwards from its button; when that would run under the left menu (button near the start of
  // the page, for example with the side column on), it opens rightwards instead. Measured again when the side column comes or goes.
  const [start, setStart] = useState(false);
  const rail = layout.shown('copilot') || layout.shown('recent');
  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const mainLeft = ref.current.closest('.nx-main')?.getBoundingClientRect().left ?? 0;
    setStart(r.right - 420 < mainLeft);
  }, [open, rail]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  return (
    <div className="nx-dash-toolbar">
      {onNew ? (
        <button type="button" className="primary nx-pane-show" onClick={onNew} data-testid="toolbar-new-survey">
          <Plus size={14} aria-hidden="true" /> New survey
        </button>
      ) : null}
      <div className="sc-customize" ref={ref}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="dashboard-cards"
          onClick={() => setOpen((v) => !v)}
          data-testid="customize-dashboard"
        >
          <SlidersHorizontal size={14} aria-hidden="true" /> Customize
          {layout.changed ? <span className="nx-tab-count">{layout.changed}</span> : null}
        </button>
        {open ? (
          <fieldset
            id="dashboard-cards"
            className="sc-customize-menu panel nx-dash-customize"
            aria-label="Dashboard cards"
            style={start ? { left: 0, right: 'auto' } : undefined}
          >
            <legend className="muted small">Show cards and choose their width</legend>
            {DASHBOARD_CARDS.map((c) => (
              <div key={c.id} className="nx-dash-customize-row" data-testid={`customize-card-${c.id}`}>
                <label className="check">
                  <input type="checkbox" checked={layout.shown(c.id)} onChange={(e) => layout.setShown(c.id, e.target.checked)} />
                  {c.label}
                </label>
                {c.widths.length > 1 ? (
                  <select
                    value={layout.width(c.id)}
                    onChange={(e) => layout.setWidth(c.id, e.target.value as CardWidth)}
                    disabled={!layout.shown(c.id)}
                    aria-label={`Width of ${c.label}`}
                  >
                    {c.widths.map((w) => (
                      <option key={w} value={w}>
                        {WIDTH_LABEL[w]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="small muted">Side column</span>
                )}
              </div>
            ))}
            <button
              type="button"
              className="link small nx-pane-show"
              onClick={layout.reset}
              disabled={!layout.changed}
              data-testid="customize-reset"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset to default
            </button>
          </fieldset>
        ) : null}
      </div>
    </div>
  );
}
