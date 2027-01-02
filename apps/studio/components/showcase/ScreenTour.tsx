'use client';
/**
 * Product tour: a row of tabs and one real screen at a time, with the screen's story beside it (below it on a
 * phone). Tabs follow the WAI-ARIA tabs pattern (arrow keys, Home/End). Every panel is in the HTML from the start
 * (search engines read all of them); only the chosen one is shown. Screens after the first load lazily.
 * Auto-advances every 7 s until the visitor picks a tab, hovers or focuses the tour, or asks for reduced motion.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

interface Screen {
  id: string;
  label: string;
  title: string;
  text: string;
  alt: string;
  src: string;
}

export function ScreenTour({ screens, width, height }: { screens: Screen[]; width: number; height: number }) {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const base = useId().replace(/[^a-zA-Z0-9]/g, '');
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setAuto(false);
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!auto || paused || !visible) return;
    const t = setTimeout(() => setActive((a) => (a + 1) % screens.length), 7000);
    return () => clearTimeout(t);
  }, [auto, paused, visible, active, screens.length]);

  const pick = (i: number, focus = false) => {
    setAuto(false);
    setActive(i);
    if (focus) tabs.current[i]?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    const n = screens.length;
    const map: Record<string, number> = { ArrowRight: (active + 1) % n, ArrowLeft: (active - 1 + n) % n, Home: 0, End: n - 1 };
    if (e.key in map) {
      e.preventDefault();
      pick(map[e.key] ?? 0, true);
    }
  };

  return (
    <div
      ref={box}
      className="sx-tour"
      data-reveal
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      data-testid="sx-tour"
    >
      <div className="sx-tour-tabs" role="tablist" aria-label="SampCode screens" onKeyDown={onKey}>
        {screens.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${base}-tab-${s.id}`}
            aria-selected={i === active}
            aria-controls={`${base}-panel-${s.id}`}
            tabIndex={i === active ? 0 : -1}
            className={i === active ? 'on' : undefined}
            onClick={() => pick(i)}
          >
            {s.label}
            {i === active && auto && !paused && visible ? <span className="sx-tour-timer" aria-hidden="true" key={active} /> : null}
          </button>
        ))}
      </div>
      {screens.map((s, i) => (
        <div
          key={s.id}
          role="tabpanel"
          id={`${base}-panel-${s.id}`}
          aria-labelledby={`${base}-tab-${s.id}`}
          hidden={i !== active}
          className="sx-tour-panel"
        >
          <div className="sx-tour-text">
            <p className="sx-eyebrow">
              {String(i + 1).padStart(2, '0')} / {String(screens.length).padStart(2, '0')}
            </p>
            <h3>{s.title}</h3>
            <p>{s.text}</p>
          </div>
          <div className="sx-frame sx-tour-frame">
            <div className="sx-frame-bar" aria-hidden="true">
              <i />
              <i />
              <i />
              <span>SampCode · {s.label}</span>
            </div>
            <img src={s.src} alt={s.alt} width={width} height={height} loading={i === 0 ? 'eager' : 'lazy'} decoding="async" />
          </div>
        </div>
      ))}
    </div>
  );
}
