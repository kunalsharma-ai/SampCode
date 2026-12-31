'use client';
/**
 * Pictures in a Support FAQ answer (Kunal 2026-12-31): real screens with amber numbered markers that match the
 * answer's steps. The light or dark picture follows the page colours; a click opens it full size (Escape,
 * the close button or a click outside closes it, arrow keys move between pictures).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, X } from 'lucide-react';
import type { FaqImage } from '@/lib/supportFaq';
import { useTheme } from '@/lib/theme/ThemeProvider';
import sizes from '@/public/support/faq/sizes.json';

const SIZES = sizes as Record<string, { w: number; h: number } | undefined>;

export function faqPictureSrc(file: string, dark: boolean): string {
  return `/support/faq/${file}${dark ? '-dark' : ''}.webp`;
}

export function FaqPictures({ images }: { images: FaqImage[] }) {
  const { resolved } = useTheme();
  const dark = resolved.attrs['data-q-scheme'] === 'dark';
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => {
    setOpen(null);
    opener.current?.focus();
  }, []);

  if (!images.length) return null;
  return (
    <div className="support-faq-pictures" data-testid="faq-pictures">
      {images.map((img, i) => {
        const size = SIZES[img.file];
        return (
          <figure key={img.file} className="support-faq-figure">
            <button
              type="button"
              className="support-faq-thumb"
              onClick={(e) => {
                opener.current = e.currentTarget;
                setOpen(i);
              }}
              aria-label={`Enlarge picture: ${img.alt}`}
              data-testid="faq-picture"
            >
              <img src={faqPictureSrc(img.file, dark)} alt={img.alt} width={size?.w} height={size?.h} loading="lazy" decoding="async" />
              <span className="support-faq-zoom" aria-hidden="true">
                <Maximize2 size={14} /> Enlarge
              </span>
            </button>
            {img.caption ? <figcaption className="muted small">{img.caption}</figcaption> : null}
          </figure>
        );
      })}
      {open !== null && images[open] ? <Lightbox images={images} index={open} dark={dark} onMove={setOpen} onClose={close} /> : null}
    </div>
  );
}

function Lightbox({
  images,
  index,
  dark,
  onMove,
  onClose,
}: {
  images: FaqImage[];
  index: number;
  dark: boolean;
  onMove: (i: number) => void;
  onClose: () => void;
}) {
  const img = images[index]!;
  const closeRef = useRef<HTMLButtonElement>(null);
  const many = images.length > 1;
  useEffect(() => {
    closeRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (many && e.key === 'ArrowRight') onMove((index + 1) % images.length);
      else if (many && e.key === 'ArrowLeft') onMove((index - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, images.length, many, onClose, onMove]);
  const size = SIZES[img.file];
  return (
    <div className="nx-modal-backdrop support-lightbox-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="support-lightbox" role="dialog" aria-modal="true" aria-label={img.alt} data-testid="faq-lightbox">
        <div className="support-lightbox-bar">
          <span className="small">
            {many ? `${index + 1} of ${images.length} · ` : ''}
            {img.caption ?? img.alt}
          </span>
          <span className="row" style={{ gap: 6 }}>
            {many ? (
              <>
                <button type="button" aria-label="Previous picture" onClick={() => onMove((index - 1 + images.length) % images.length)}>
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <button type="button" aria-label="Next picture" onClick={() => onMove((index + 1) % images.length)}>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </>
            ) : null}
            <button type="button" ref={closeRef} aria-label="Close picture" onClick={onClose} data-testid="faq-lightbox-close">
              <X size={16} aria-hidden="true" />
            </button>
          </span>
        </div>
        <div className="support-lightbox-body">
          <img src={faqPictureSrc(img.file, dark)} alt={img.alt} width={size?.w} height={size?.h} />
        </div>
      </div>
    </div>
  );
}
