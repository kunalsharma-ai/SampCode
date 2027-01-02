'use client';
/**
 * "Your next step" card (Kunal 2027-01-01: even a first-time user must see what to do next). It picks the most
 * recently edited survey that is not finished and names its one next step, with the five survey stages and a
 * single big button that opens the existing tab. Everything comes from GET /api/surveys (real status and
 * responses, the same rule as NextSteps.stageOf); with no open survey it offers the existing New survey flow.
 * The picture on the right is a decorative isometric SVG: no image files, no library, CSS motion only.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { stageOf } from '@/components/neon/NextSteps';

interface Row {
  id: string;
  name: string;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  client?: string | null;
  published: boolean;
  responses: number;
}

const STAGES = ['Build', 'Test', 'Launch', 'Vendors', 'Results'] as const;

export function NextStepCard({ onCreate }: { onCreate?: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    void api<{ items: Row[] }>('/surveys?sort=edited&page=1&pageSize=8').then(
      (r) => setRows(r.items),
      () => setRows([]),
    );
  }, []);
  if (!rows) return <section className="pro-next is-loading" aria-hidden="true" />;
  const open = rows.find((r) => stageOf(r).at < 5) ?? null;
  // Nothing open and nothing the member may create: no card rather than a button that goes nowhere.
  if (!open && !onCreate) return null;
  const st = open ? stageOf(open) : null;
  return (
    <section className="pro-next" aria-labelledby="pro-next-title" data-testid="next-step-card">
      <div className="pro-next-body">
        <span className="pro-next-eyebrow">Your next step</span>
        {open && st ? (
          <>
            <h2 id="pro-next-title">
              {st.next}: <span className="pro-next-name">{open.name}</span>
            </h2>
            <p className="pro-next-note">
              {open.client ? `${open.client} · ` : ''}
              {st.note}
            </p>
            <ol className="pro-next-steps" aria-label="Survey progress">
              {STAGES.map((label, i) => (
                <li
                  key={label}
                  className={i < st.at ? 'is-done' : i === st.at ? 'is-now' : ''}
                  aria-current={i === st.at ? 'step' : undefined}
                >
                  <span className="pro-next-dot" aria-hidden="true">
                    {i < st.at ? <Check size={12} strokeWidth={3} /> : i + 1}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
            <div className="pro-next-actions">
              <Link href={`/surveys/${open.id}?tab=${st.tab}`} className="btn primary pro-next-go" data-testid="next-step-go">
                {st.next} <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href="/surveys" className="pro-next-more">
                See all surveys
              </Link>
            </div>
          </>
        ) : (
          <>
            <h2 id="pro-next-title">{rows.length ? 'All your surveys are finished. Start the next one.' : 'Create your first survey'}</h2>
            <p className="pro-next-note">Start from scratch, a template, AI or an import. You can change everything later.</p>
            <div className="pro-next-actions">
              <button type="button" className="primary pro-next-go" onClick={onCreate} data-testid="next-step-go">
                New survey <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </>
        )}
      </div>
      <IsoScene />
    </section>
  );
}

/** Isometric research desk: a clipboard, rising bars and a progress coin, drawn with soft light faces. */
function IsoScene() {
  return (
    <svg className="pro-iso" viewBox="0 0 260 190" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="pro-iso-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e8ecfb" />
        </linearGradient>
        <linearGradient id="pro-iso-blue" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7b93fb" />
          <stop offset="1" stopColor="#3f5bd8" />
        </linearGradient>
        <linearGradient id="pro-iso-green" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4fd1a5" />
          <stop offset="1" stopColor="#12a27a" />
        </linearGradient>
        <radialGradient id="pro-iso-shadow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#3f5bd8" stopOpacity="0.18" />
          <stop offset="1" stopColor="#3f5bd8" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="130" cy="160" rx="110" ry="24" fill="url(#pro-iso-shadow)" />
      {/* base slab */}
      <g>
        <path d="M130 92 L226 136 L130 180 L34 136 Z" fill="url(#pro-iso-top)" />
        <path d="M34 136 L130 180 L130 188 L34 144 Z" fill="#cfd6f3" />
        <path d="M226 136 L130 180 L130 188 L226 144 Z" fill="#bcc5ee" />
      </g>
      {/* bars */}
      <g className="pro-iso-bars">
        <g className="pro-iso-bar" style={{ ['--d' as string]: '0s' }}>
          <path d="M150 126 L166 118 L166 92 L150 100 Z" fill="#3f5bd8" />
          <path d="M166 118 L182 126 L182 100 L166 92 Z" fill="#5b7cfa" />
          <path d="M150 100 L166 92 L182 100 L166 108 Z" fill="#a5b4fc" />
        </g>
        <g className="pro-iso-bar" style={{ ['--d' as string]: '0.12s' }}>
          <path d="M172 138 L188 130 L188 88 L172 96 Z" fill="#3f5bd8" />
          <path d="M188 130 L204 138 L204 96 L188 88 Z" fill="#5b7cfa" />
          <path d="M172 96 L188 88 L204 96 L188 104 Z" fill="#a5b4fc" />
        </g>
        <g className="pro-iso-bar" style={{ ['--d' as string]: '0.24s' }}>
          <path d="M194 150 L210 142 L210 80 L194 88 Z" fill="#0f8a68" />
          <path d="M210 142 L226 150 L226 88 L210 80 Z" fill="#12a27a" />
          <path d="M194 88 L210 80 L226 88 L210 96 Z" fill="#7ee0bf" />
        </g>
      </g>
      {/* clipboard */}
      <g className="pro-iso-float">
        <path d="M62 112 L118 84 L118 30 L62 58 Z" fill="#ffffff" stroke="#d6dcf5" />
        <path d="M118 84 L124 87 L124 33 L118 30 Z" fill="#c7d0f3" />
        <path d="M80 52 L100 42 L100 36 L80 46 Z" fill="url(#pro-iso-blue)" />
        <g stroke="#c3cbef" strokeWidth="3" strokeLinecap="round">
          <path d="M72 70 L108 52" />
          <path d="M72 82 L100 68" />
          <path d="M72 94 L104 78" />
        </g>
        <g fill="url(#pro-iso-green)">
          <circle cx="69" cy="71.5" r="3" />
          <circle cx="69" cy="83.5" r="3" />
        </g>
        <circle cx="69" cy="95.5" r="3" fill="none" stroke="#3f5bd8" strokeWidth="1.6" />
      </g>
      {/* progress coin */}
      <g className="pro-iso-float is-late">
        <ellipse cx="206" cy="48" rx="22" ry="22" fill="url(#pro-iso-blue)" />
        <ellipse cx="206" cy="48" rx="15" ry="15" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="3" />
        <path d="M198 48 L204 54 L215 42" fill="none" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </svg>
  );
}
