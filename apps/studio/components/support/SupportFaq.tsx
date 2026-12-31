'use client';
/**
 * Support Assistance > FAQ (ADR 0079): every answer and every screen guide, searchable, grouped by area.
 * When nothing helps, the member moves on to the chat or a ticket from here.
 */
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BookOpen, ChevronDown, Compass, MessageCircle, Search, Ticket, UserRound } from 'lucide-react';
import { Scene3D } from '@/components/neon/Scene3D';
import { FAQ_AREAS, allFaqs, searchFaqs, type FaqItem } from '@/lib/supportFaq';
import { FaqPictures } from './FaqPictures';

export function SupportFaq({
  superAdmin,
  onChat,
  onTicket,
}: {
  superAdmin: boolean;
  onChat: () => void;
  onTicket: (subject?: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [area, setArea] = useState<string>('all');
  const [open, setOpen] = useState<string | null>(null);
  const items = useMemo(() => allFaqs(superAdmin), [superAdmin]);
  const results = useMemo(() => {
    const found = searchFaqs(items, query);
    return area === 'all' ? found : found.filter((f) => f.area === area);
  }, [items, query, area]);
  // Without a search, the screen guides wait behind their own area button, so the common questions come first.
  const shown = query.trim() || area !== 'all' ? results : results.filter((f) => f.area !== 'guide');
  const groups = FAQ_AREAS.map((a) => ({ area: a, items: shown.filter((f) => f.area === a.key) })).filter((g) => g.items.length);
  const searching = query.trim().length > 0;

  return (
    <div className="stack" style={{ gap: 14 }} data-testid="support-faq">
      <div className="panel stack support-search" style={{ gap: 10 }}>
        {/* 2026-12-31 redesign: help centre welcome with quick ways in (they use the same area filter). */}
        <div className="au-help-hero">
          <div className="au-help-hero-copy">
            <h2 className="au-help-hero-title">How can we help?</h2>
            <p className="muted small">
              Guides for every part of SampCode, answers to common questions, and the support team when you need them.
            </p>
          </div>
          <Scene3D kind="support" size={170} className="au-help-hero-art" />
        </div>
        <div className="au-help-quick">
          {(
            [
              ['Start here', 'First steps and setup order', Compass, () => setArea('start')],
              ['Screen guides', 'What each page and tab does', BookOpen, () => setArea('guide')],
              ['Account help', 'Sign-in, password, plan, theme', UserRound, () => setArea('account')],
              ['Talk to us', 'Chat with the support team', MessageCircle, onChat],
            ] as const
          ).map(([label, hint, Icon, act], i) => (
            <button key={label} type="button" className={`au-help-tile t${i}`} onClick={act}>
              <span className="au-help-tile-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="au-help-tile-text">
                <strong>{label}</strong>
                <span className="muted small">{hint}</span>
              </span>
            </button>
          ))}
        </div>
        <label className="support-search-box" htmlFor="support-search">
          <Search size={18} aria-hidden="true" />
          <span className="sr-only">Search the FAQ</span>
          <input
            id="support-search"
            type="search"
            value={query}
            autoComplete="off"
            placeholder="Search setup guidance, e.g. vendor link, SMTP, quotas, permissions"
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(null);
            }}
          />
        </label>
        <div className="support-areas" role="group" aria-label="Filter by area">
          <button
            type="button"
            className={area === 'all' ? 'is-active' : undefined}
            aria-pressed={area === 'all'}
            onClick={() => setArea('all')}
          >
            All topics
          </button>
          {FAQ_AREAS.map((a) => (
            <button
              key={a.key}
              type="button"
              className={area === a.key ? 'is-active' : undefined}
              aria-pressed={area === a.key}
              onClick={() => setArea(area === a.key ? 'all' : a.key)}
            >
              {a.label}
            </button>
          ))}
        </div>
        <p className="muted small" style={{ margin: 0 }} aria-live="polite" data-testid="support-faq-count">
          {searching ? `${shown.length} ${shown.length === 1 ? 'answer' : 'answers'} for "${query.trim()}"` : `${shown.length} answers`}
        </p>
      </div>

      {groups.length ? (
        groups.map((g) => (
          <section key={g.area.key} className="stack" style={{ gap: 6 }} aria-labelledby={`faq-area-${g.area.key}`}>
            <h2 id={`faq-area-${g.area.key}`} className="support-area-title">
              {g.area.label}
            </h2>
            {g.items.map((f) => (
              <FaqEntry
                key={f.id}
                item={f}
                open={open === f.id}
                onToggle={() => setOpen(open === f.id ? null : f.id)}
                onTicket={onTicket}
              />
            ))}
          </section>
        ))
      ) : (
        <div className="panel stack" data-testid="support-faq-empty">
          <strong>No answer matches &quot;{query.trim()}&quot;.</strong>
          <span className="muted">Try other words, or ask the support team directly.</span>
        </div>
      )}

      <div className="panel support-still" data-testid="support-still">
        <div>
          <strong>Didn&apos;t find what you need?</strong>
          <p className="muted small" style={{ margin: '2px 0 0' }}>
            Chat with the SampCode support team, or raise a ticket. We connect within 24 to 48 hours with a resolution.
          </p>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={onChat}>
            <MessageCircle size={15} aria-hidden="true" /> Chat with support
          </button>
          <button type="button" className="primary" onClick={() => onTicket(query.trim() || undefined)}>
            <Ticket size={15} aria-hidden="true" /> Raise a ticket
          </button>
        </div>
      </div>
    </div>
  );
}

function FaqEntry({
  item,
  open,
  onToggle,
  onTicket,
}: {
  item: FaqItem;
  open: boolean;
  onToggle: () => void;
  onTicket: (subject?: string) => void;
}) {
  const id = `faq-${item.id}`;
  return (
    <div className={`support-faq-item${open ? ' is-open' : ''}`} data-testid="faq-item">
      <button type="button" className="support-faq-q" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        <span>{item.question}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open ? (
        <div id={id} className="support-faq-a stack" style={{ gap: 8 }}>
          <p style={{ margin: 0 }}>{item.answer}</p>
          {item.steps.length ? (
            <ol className="support-steps">
              {item.steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          ) : null}
          {item.images?.length ? <FaqPictures images={item.images} /> : null}
          {item.tip ? (
            <p className="muted small" style={{ margin: 0 }}>
              Tip: {item.tip}
            </p>
          ) : null}
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            {item.link ? (
              <Link href={item.link.href} className="support-faq-link">
                {item.link.label} →
              </Link>
            ) : null}
            <span style={{ flex: 1 }} />
            <button type="button" className="support-link-btn" onClick={() => onTicket(item.question.replace(/\?$/, ''))}>
              This did not solve it: raise a ticket
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
