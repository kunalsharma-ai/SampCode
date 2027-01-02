'use client';
/**
 * A button that plays the SampCode film in a full-screen player. The film's code and styles load only when it is
 * first asked for (next/dynamic), so the showcase page itself stays light.
 */
import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';

const Film = dynamic(() => import('./Film').then((m) => m.Film), { ssr: false });

export function FilmButton({ className, label, children }: { className?: string; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)} data-testid="film-open">
        {children}
      </button>
      {open ? <Film onClose={() => setOpen(false)} /> : null}
    </>
  );
}
