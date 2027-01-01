'use client';
/**
 * "Your surveys, and what to do next" (Kunal 2026-12-31, Concept A). The latest surveys, each with the five
 * stages of a survey (Build, Test, Launch, Vendors, Results) and one button for its next step. The stage
 * comes only from the survey's real status and responses; the button opens an existing survey tab.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface Row {
  id: string;
  name: string;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  client?: string | null;
  published: boolean;
  responses: number;
}

const STAGES = ['Build', 'Test', 'Launch', 'Vendors', 'Results'] as const;

/** Where a survey is, from what the server knows, and which tab its next step opens. */
export function stageOf(r: Pick<Row, 'status' | 'published' | 'responses'>): { at: number; next: string; tab: string; note: string } {
  if (r.status === 'DRAFT' && !r.published) return { at: 0, next: 'Continue building', tab: 'build', note: 'Draft, not launched yet' };
  if (r.status === 'DRAFT') return { at: 1, next: 'Test the changes', tab: 'qa', note: 'Draft with unpublished changes' };
  if (r.status === 'CLOSED' || r.status === 'INVOICING') return { at: 5, next: 'See results', tab: 'analysis', note: 'Fieldwork finished' };
  if (r.responses === 0)
    return {
      at: 3,
      next: 'Add vendors',
      tab: 'vendors',
      note: r.status === 'PAUSED' ? 'On hold, no answers yet' : 'Live, waiting for answers',
    };
  return {
    at: 4,
    next: 'See results',
    tab: 'analysis',
    note: `${r.status === 'PAUSED' ? 'On hold' : 'Live'} · ${r.responses.toLocaleString()} answers`,
  };
}

export function NextSteps() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    void api<{ items: Row[] }>('/surveys?sort=edited&page=1&pageSize=4').then(
      (r) => setRows(r.items),
      () => setRows([]),
    );
  }, []);
  if (rows && !rows.length) return null;
  return (
    <section className="panel nx-card au-next" aria-labelledby="dash-next-title" data-testid="dashboard-next-steps">
      <div className="au-next-head">
        <h2 id="dash-next-title">Your surveys, and what to do next</h2>
        <Link href="/surveys" className="small">
          All surveys
        </Link>
      </div>
      {!rows ? (
        // Same rows, invisible, while the list loads: the cards below do not jump down when it arrives (CLS).
        <>
          <p className="sr-only" role="status">
            Loading…
          </p>
          <ul className="au-next-list" aria-hidden="true" style={{ visibility: 'hidden' }}>
            {[0, 1, 2, 3].map((n) => (
              <NextRow key={n} r={{ id: '', name: 'Loading', client: null, status: 'DRAFT', published: false, responses: 0 }} placeholder />
            ))}
          </ul>
        </>
      ) : (
        <ul className="au-next-list">
          {rows.map((r) => (
            <NextRow key={r.id} r={r} />
          ))}
        </ul>
      )}
    </section>
  );
}

function NextRow({ r, placeholder }: { r: Row; placeholder?: boolean }) {
  const st = stageOf(r);
  return (
    <li className="au-next-row">
      <div className="au-next-name">
        <strong>{r.name}</strong>
        <span className="muted small">
          {r.client ? `${r.client} · ` : ''}
          {st.note}
        </span>
      </div>
      <ol className="au-next-stages" aria-label="Progress">
        {STAGES.map((label, i) => (
          <li key={label} className={i < st.at ? 'done' : i === st.at ? 'now' : ''} aria-current={i === st.at ? 'step' : undefined}>
            <span className="bar" aria-hidden="true" />
            <span>{label}</span>
          </li>
        ))}
      </ol>
      {placeholder ? (
        <span className="au-next-go">{st.next} →</span>
      ) : (
        <Link href={`/surveys/${r.id}?tab=${st.tab}`} className="au-next-go" data-testid="next-step">
          {st.next} →
        </Link>
      )}
    </li>
  );
}
