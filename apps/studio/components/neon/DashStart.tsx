'use client';
/**
 * "What do you want to do?" (Kunal 2026-12-31: every page must be easy for people who are not programmers).
 * Big plain-language tiles at the top of the dashboard. Each one opens a place that already exists, so no
 * feature or process changes: Create survey opens the usual Create survey window, the rest are links. A tile
 * only shows when this member's menu has that place (permissions and switched-off features stay respected).
 */
import Link from 'next/link';
import type { ComponentType, ReactNode } from 'react';
import { BarChart3, Building2, ClipboardList, LifeBuoy, PlugZap, Plus, Rocket } from 'lucide-react';
import { menuHrefs } from '@/components/Shell';
import type { Me } from '@/lib/api';

interface Tile {
  id: string;
  title: string;
  text: string;
  icon: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  href?: string;
  /** The menu address that must be available for this tile to show. */
  needs: string;
  tone: string;
}

const TILES: Tile[] = [
  {
    id: 'create',
    title: 'Create a survey',
    text: 'Start blank, from a template, with AI or from your own questionnaire.',
    icon: Plus,
    needs: '/surveys',
    tone: 'violet',
  },
  {
    id: 'continue',
    title: 'Continue a survey',
    text: 'Pick up where you left off: build, test or check fieldwork.',
    icon: ClipboardList,
    href: '/surveys',
    needs: '/surveys',
    tone: 'blue',
  },
  {
    id: 'launch',
    title: 'Launch a survey',
    text: 'Pick a draft, check it in the QA lab, then press Publish.',
    icon: Rocket,
    href: '/surveys?status=DRAFT',
    needs: '/surveys',
    tone: 'cyan',
  },
  {
    id: 'vendors',
    title: 'Add a vendor',
    text: 'Panel companies send you respondents. Add them and their details here.',
    icon: Building2,
    href: '/companies',
    needs: '/companies',
    tone: 'teal',
  },
  {
    id: 'results',
    title: 'See results',
    text: 'How many finished, who dropped out, and downloads in Excel.',
    icon: BarChart3,
    href: '/reports',
    needs: '/reports',
    tone: 'amber',
  },
  {
    id: 'connect',
    title: 'Connect a tool',
    text: 'Email, AI, phone or translation: paste a key and switch it on.',
    icon: PlugZap,
    href: '/settings/integrations',
    needs: '/settings',
    tone: 'pink',
  },
  {
    id: 'help',
    title: 'Get help',
    text: 'Guides with pictures, answers, and a chat with our team.',
    icon: LifeBuoy,
    href: '/support',
    needs: '/support',
    tone: 'green',
  },
];

export function DashStart({ me, onCreate, greeting }: { me: Me | null; onCreate?: () => void; greeting?: ReactNode }) {
  // Until the member is known, an invisible copy holds the panel's place so the dashboard does not jump down
  // when it appears (2026-12-31 performance work, CLS).
  if (!me)
    return (
      <section className="panel nx-card au-start" aria-hidden="true" style={{ visibility: 'hidden' }}>
        <div className="au-start-hero">
          {greeting}
          <h2>What would you like to do today?</h2>
          <p>Pick a task below. We&apos;ll take you to the right place and tell you what to do at every step.</p>
        </div>
        <div className="au-start-grid">
          {TILES.map((t) => (
            <span key={t.id} className={`au-start-tile tone-${t.tone}`}>
              <span className="au-start-icon" />
              <span className="au-start-text">
                <strong>{t.title}</strong>
                <span>{t.text}</span>
              </span>
            </span>
          ))}
        </div>
      </section>
    );
  const hrefs = menuHrefs(me);
  const admin = me.role === 'ADMIN';
  const tiles = TILES.filter((t) => hrefs.has(t.needs) && (t.id !== 'create' || onCreate) && (t.id !== 'connect' || admin));
  if (!tiles.length) return null;
  return (
    <section className="panel nx-card au-start" aria-labelledby="dash-start-title" data-testid="dashboard-start">
      <div className="au-start-hero">
        {greeting}
        <h2 id="dash-start-title">What would you like to do today?</h2>
        <p>Pick a task below. We&apos;ll take you to the right place and tell you what to do at every step.</p>
      </div>
      <div className="au-start-grid">
        {tiles.map((t) => {
          const Icon = t.icon;
          const body = (
            <>
              <span className="au-start-icon" aria-hidden="true">
                <Icon size={22} aria-hidden />
              </span>
              <span className="au-start-text">
                <strong>{t.title}</strong>
                <span>{t.text}</span>
              </span>
            </>
          );
          return t.href ? (
            <Link key={t.id} href={t.href} className={`au-start-tile tone-${t.tone}`} data-testid={`start-${t.id}`}>
              {body}
            </Link>
          ) : (
            <button key={t.id} type="button" className={`au-start-tile tone-${t.tone}`} onClick={onCreate} data-testid={`start-${t.id}`}>
              {body}
            </button>
          );
        })}
      </div>
    </section>
  );
}
