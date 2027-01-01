'use client';
/**
 * Issue #144: no survey folders. The dashboard lists the latest surveys, each on its own row with its
 * client and publish information, instead of a project list with a New project form.
 * Kunal 2026-12-26: a pagination bar under the list (rows per page 10/20/30/50/100 and page numbers).
 * Kunal 2026-12-30: an X closes the pane (lib/dashboardPanes.ts); the full list stays on All surveys.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ClipboardList, Plus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';
import { publishInfo, type PublishFields } from '@/lib/publishInfo';
import { Pager, usePageSize } from '@/components/neon/Pager';
import { CopySurveyButton } from '@/components/CopySurvey';
import { useTable } from '@/lib/useTable';
import { SortTh } from '@/components/table/TableTools';

interface Row extends PublishFields {
  id: string;
  name: string;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  client?: string | null;
  responses: number;
  completes: number;
}

export function DashboardSurveys({
  canEdit,
  onNew,
  onClose,
}: {
  canEdit: boolean;
  onNew: () => void;
  /** Closes (hides) the pane on the dashboard. */
  onClose?: () => void;
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pageSize, setPageSize] = usePageSize('sampcode.dashboard.pageSize', 10);
  useEffect(() => {
    // A newer page or size replaces this request: its late answer must not show.
    let stale = false;
    void api<{ total: number; items: Row[] }>(`/surveys?sort=edited&page=${pageNo}&pageSize=${pageSize}`).then(
      (p) => {
        if (stale) return;
        setRows(p.items);
        setTotal(p.total);
      },
      (e) => {
        if (stale) return;
        setError(e);
        setRows([]);
      },
    );
    return () => {
      stale = true;
    };
  }, [pageNo, pageSize]);
  // Kunal 2027-01-01: click a heading to sort the rows on this page.
  const table = useTable(rows, {
    columns: [
      { key: 'name', sort: (s) => s.name },
      { key: 'status', sort: (s) => surveyStatusLabel(s.status) },
      { key: 'responses', sort: (s) => s.responses },
    ],
  });
  return (
    <section className="panel nx-card" aria-labelledby="dash-surveys-title" data-testid="dashboard-surveys">
      <div className="nx-card-head">
        <h2 id="dash-surveys-title">
          <ClipboardList size={17} aria-hidden="true" /> Surveys
          <InfoTip k="section.dashSurveys" />
        </h2>
        <div className="row" style={{ gap: 8 }}>
          {canEdit ? (
            <button className="primary" onClick={onNew} data-testid="dashboard-new-survey">
              <Plus size={15} aria-hidden="true" /> New survey
            </button>
          ) : null}
          <Link href="/surveys" className="btn">
            View all{total ? ` ${total}` : ''}
          </Link>
          {onClose ? (
            <button
              type="button"
              className="nx-pane-close"
              onClick={onClose}
              aria-label="Hide surveys list"
              title="Hide this list from the dashboard. Bring it back with Show surveys list on Surveys by status."
              data-testid="dashboard-surveys-close"
            >
              <X size={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
      <ErrorNote error={error} />
      {!rows ? (
        <p className="muted small">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="muted">No surveys yet. Click New survey to start one from scratch, a template, AI or an import.</p>
      ) : (
        <div className="sc-table-wrap">
          <table className="data">
            <thead>
              <tr>
                <SortTh t={table} k="name">
                  Survey
                </SortTh>
                <SortTh t={table} k="status">
                  Status
                </SortTh>
                <th scope="col">Published</th>
                <SortTh t={table} k="responses" className="num">
                  Responses
                </SortTh>
                {canEdit ? <th scope="col">Actions</th> : null}
              </tr>
            </thead>
            <tbody>
              {table.shown.map((s) => (
                <tr key={s.id}>
                  <td data-label="Survey">
                    {/* A draft opens on its questions, a published survey on its links (Kunal, 2026-12-16). */}
                    <Link href={`/surveys/${s.id}?tab=${s.published ? 'share' : 'build'}`} data-testid="survey-open-link">
                      {s.name}
                    </Link>
                    <div className="muted small">{s.client ?? 'No client'}</div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${s.status.toLowerCase()}`}>{surveyStatusLabel(s.status)}</span>
                  </td>
                  <td data-label="Published" className="small" data-testid="survey-publish-info">
                    {publishInfo(s)}
                  </td>
                  <td data-label="Responses" className="num">
                    {s.responses}
                    <div className="muted small">{s.completes} complete</div>
                  </td>
                  {canEdit ? (
                    <td data-label="Actions">
                      <CopySurveyButton survey={s} />
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <Pager
            total={total}
            page={pageNo}
            pageSize={pageSize}
            onPage={setPageNo}
            onPageSize={(n) => {
              setPageSize(n);
              setPageNo(1);
            }}
            testId="dashboard-survey-pages"
          />
        </div>
      )}
    </section>
  );
}
