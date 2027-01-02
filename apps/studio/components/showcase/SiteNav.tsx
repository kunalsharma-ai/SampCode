'use client';
/**
 * Website navigation: brand, section links with an indicator under the section in view, and Login. On tablets
 * and phones the links move into a menu sheet that opens under the bar (Escape, a link or the button close it).
 * The bar is sticky and reserves its own height, so it never covers the hero or a section heading
 * (sections use scroll-margin-top for anchor jumps).
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { BrandWordmark } from '@/components/neon/Brand';

export function SiteNav({ sections }: { sections: Array<{ id: string; label: string }> }) {
  const [active, setActive] = useState(sections[0]?.id ?? '');
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const els = sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    if (!('IntersectionObserver' in window) || !els.length) return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
        let best = '';
        let top = 0;
        for (const s of sections) {
          const r = seen.get(s.id) ?? 0;
          if (r > top) {
            top = r;
            best = s.id;
          }
        }
        if (best) setActive(best);
      },
      { rootMargin: '-72px 0px -45% 0px', threshold: [0, 0.15, 0.4, 0.7] },
    );
    els.forEach((el) => io.observe(el));
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      io.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [sections]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onResize = () => window.innerWidth >= 1080 && setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  const links = sections.map((s) => (
    <a
      key={s.id}
      href={`#${s.id}`}
      className={active === s.id ? 'on' : undefined}
      aria-current={active === s.id ? 'true' : undefined}
      onClick={() => setOpen(false)}
    >
      {s.label}
    </a>
  ));

  return (
    <header className={`sx-nav${scrolled ? ' is-scrolled' : ''}${open ? ' is-open' : ''}`} data-testid="sx-nav">
      <div className="sx-wrap sx-nav-row">
        <a href="#top" className="sx-nav-brand" aria-label="SampCode, back to top">
          <AnimatedMark size={32} mode="still" ring={false} />
          <BrandWordmark />
        </a>
        <nav className="sx-nav-links" aria-label="Website sections">
          {links}
        </nav>
        <div className="sx-nav-end">
          <Link href="/login" className="sx-btn sx-btn-primary sx-btn-sm">
            Login <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="sx-nav-toggle"
            aria-expanded={open}
            aria-controls="sx-nav-sheet"
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>
      </div>
      <nav id="sx-nav-sheet" className="sx-nav-sheet" aria-label="Website sections" hidden={!open}>
        <div className="sx-wrap">{links}</div>
      </nav>
    </header>
  );
}
