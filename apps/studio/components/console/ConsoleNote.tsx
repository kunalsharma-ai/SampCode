'use client';
/** On the studio's super admin pages: the way to the SampCode Console, or to setting it up while it has no owner. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';

export function ConsoleNote() {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(
    () =>
      void api<{ ready: boolean }>('/console/status').then(
        (s) => setReady(s.ready),
        () => undefined,
      ),
    [],
  );
  if (ready === null) return null;
  return (
    <Link href={ready ? '/console' : '/console/setup'} className="cs-note" data-testid="console-note">
      <Sparkles size={16} aria-hidden="true" />
      <span>
        <strong>{ready ? 'Open the SampCode Console' : 'Set up the SampCode Console'}</strong>{' '}
        <span className="muted">
          {ready ? 'The same controls, with its own accounts, roles and email setup.' : 'It has no owner yet. It takes a minute.'}
        </span>
      </span>
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  );
}
