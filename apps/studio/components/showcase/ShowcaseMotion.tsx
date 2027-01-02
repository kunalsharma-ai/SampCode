'use client';
/**
 * Scroll reveal for the showcase: blocks marked `data-reveal` fade and rise into place once, when they come into
 * view. Without scripts (and for search engines) everything is simply visible: the hidden starting state only
 * applies once this component has marked the page with `sx-js`. Reduced motion shows everything at once.
 * One IntersectionObserver for the page; each block is unobserved after it has appeared (nothing keeps running).
 */
import { useEffect } from 'react';

export function ShowcaseMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.sx');
    if (!root) return;
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-reveal]'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || !('IntersectionObserver' in window)) {
      blocks.forEach((b) => b.classList.add('is-in'));
      return;
    }
    root.classList.add('sx-js');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.classList.add('is-in');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    blocks.forEach((b) => io.observe(b));
    return () => io.disconnect();
  }, []);
  return null;
}
