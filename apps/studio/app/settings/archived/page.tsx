'use client';
/**
 * Settings > Archived surveys (Kunal, 2026-12-30): every archived survey in one list, instead of an "Archived"
 * tab on All surveys. Members who may delete and archive surveys restore one here; it goes back to All surveys
 * with the status it had (Draft or Closed).
 * Kunal 2026-12-30: a survey that was only ever a draft (never published or launched in any market) can also be
 * removed permanently here, after a confirmation. The API checks the same rule and writes it to the operation log.
 * Kunal 2026-12-30 (ADR 0078): only an admin restores or deletes here, after entering their own current password.
 * Kunal 2026-12-31: an archived survey cannot be opened or viewed until it is restored, so names here are plain text
 * (no link to the survey) and the API refuses every other call for it (409 SURVEY_ARCHIVED).
 */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, ArchiveRestore, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { Pager, usePageSize } from '@/components/neon/Pager';
import { PasswordConfirmDialog } from '@/components/neon/PasswordConfirmDialog';
import { SettingsNav } from '@/components/SettingsNav';

interface Row {
  id: string;
  name: string;
  status: string;
  published: boolean;
  publishedAt: string | null;
  client?: string | null;
  responses: number;
  completes: number;
  archivedAt: string | null;
}
interface Page {
  total: number;
  page: number;
  pageSize: number;
  items: Row[];
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '–');

export default function ArchivedSurveysPage() {
  const me = useMe();
  const canRestore = me?.role === 'ADMIN';
  // ADR 0078: the restore or permanent delete waiting for the admin's password.
  const [pending, setPending] = useState<{ row: Row; kind: 'restore' | 'delete' } | null>(null);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [pageSize, setPageSize] = usePageSize('sampcode.archived.pageSize', 20);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<{ name: string; kind: 'restored' | 'deleted' } | null>(null);

  useEffect(() => {
    if (q.trim() === query) return;
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPageNo(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q, query]);

  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    const p = new URLSearchParams({ archived: 'true', sort: 'edited', page: String(pageNo), pageSize: String(pageSize) });
    if (query) p.set('q', query);
    try {
      const page = await api<Page>(`/surveys?${p}`);
      if (ticket !== latest.current) return;
      setData(page);
      setError(null);
    } catch (e) {
      if (ticket === latest.current) setError(e);
    }
  }, [query, pageNo, pageSize]);
  useEffect(() => {
    if (me && me.role !== 'INTERVIEWER') void load();
  }, [me, load]);

  /** Only a survey that was never published (so never launched in any market) can be removed for good. */
  const neverPublished = (s: Row) => s.status === 'DRAFT' && !s.published && !s.publishedAt;

  /** Sends the restore or permanent delete with the admin's password; throws so the dialog can show a wrong one. */
  const run = async (currentPassword: string) => {
    if (!pending) return;
    const { row, kind } = pending;
    if (kind === 'restore') await api(`/surveys/${row.id}/restore`, { body: { currentPassword } });
    else await api(`/surveys/${row.id}/permanent`, { method: 'DELETE', body: { currentPassword } });
    setPending(null);
    setNotice({ name: row.name, kind: kind === 'restore' ? 'restored' : 'deleted' });
    await load();
  };

  const crumbs = (
    <>
      <Link href="/">Dashboard</Link> / <span>Archived surveys</span>
    </>
  );
  if (me && me.role === 'INTERVIEWER')
    return (
      <Shell crumbs={crumbs}>
        <p className="muted">Interviewers do not see archived surveys.</p>
      </Shell>
    );

  return (
    <Shell crumbs={crumbs}>
      <PageHeader icon={Archive} tone={3} title="Archived surveys" help="page.archived">
        Surveys archived from All surveys (only Draft or Closed surveys can be archived). An admin restores one to bring it back, after
        entering their own password; a draft that was never published can also be deleted permanently.
      </PageHeader>
      <SettingsNav />
      <p className="small muted" data-testid="archived-restore-note">
        Archived surveys cannot be opened or viewed. To view one, restore it first: it goes back to <Link href="/surveys">All surveys</Link>{' '}
        with the status it had.
      </p>
      <ErrorNote error={error} />
      {me && !canRestore ? (
        <p className="small muted" data-testid="archived-admin-only">
          Only an admin can restore or delete archived surveys.
        </p>
      ) : null}
      {pending ? (
        <PasswordConfirmDialog
          title={pending.kind === 'restore' ? `Restore ${pending.row.name}?` : `Delete ${pending.row.name} permanently?`}
          message={
            pending.kind === 'restore' ? (
              <p>
                It goes back to All surveys as {surveyStatusLabel(pending.row.status)}. Its link works again once the survey is Live. Enter
                your own password to confirm.
              </p>
            ) : (
              <p>
                This draft was never published or launched, so it can be removed for good: its questions, design and test answers are
                deleted and cannot be restored. The operation log keeps a record that you deleted it. Enter your own password to confirm.
              </p>
            )
          }
          confirmLabel={pending.kind === 'restore' ? 'Restore survey' : 'Delete permanently'}
          onConfirm={run}
          onCancel={() => setPending(null)}
          onError={(e) => {
            setPending(null);
            setError(e);
          }}
        />
      ) : null}
      {notice ? (
        <p className="small" role="status" data-testid="archived-notice">
          {notice.kind === 'restored' ? (
            <>
              {notice.name} is back in <Link href="/surveys">All surveys</Link>.
            </>
          ) : (
            <>{notice.name} was deleted permanently.</>
          )}
        </p>
      ) : null}
      <div className="sc-toolbar" role="search" style={{ marginTop: 16 }}>
        <label className="sc-search">
          <Search size={15} aria-hidden="true" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, survey ID or URL ending"
            aria-label="Search archived surveys"
          />
        </label>
      </div>
      {!data ? (
        <p className="muted">Loading…</p>
      ) : data.items.length === 0 ? (
        <section className="panel sc-empty" data-testid="archived-empty">
          <h2>{query ? 'No archived surveys match' : 'No archived surveys'}</h2>
          <p className="muted">{query ? 'Try another search.' : 'Archive a Draft or Closed survey from All surveys and it shows here.'}</p>
        </section>
      ) : (
        <div className="panel sc-table-wrap">
          <table className="data sc-survey-table" data-testid="archived-surveys">
            <thead>
              <tr>
                <th>Survey</th>
                <th>Status</th>
                <th>Client</th>
                <th>Responses</th>
                <th>Archived</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id}>
                  <td data-label="Survey">
                    {/* Plain text: the survey opens only after it is restored (Kunal, 2026-12-31). */}
                    <span className="sc-archived-name" data-testid="archived-name">
                      {s.name}
                    </span>
                    <div className="small muted mono">{s.id}</div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${s.status.toLowerCase()}`}>{surveyStatusLabel(s.status)}</span>
                  </td>
                  <td data-label="Client">{s.client ?? '–'}</td>
                  <td data-label="Responses">
                    {s.responses} ({s.completes} complete)
                  </td>
                  <td data-label="Archived">{fmt(s.archivedAt)}</td>
                  <td data-label="Actions" className="sc-row-actions">
                    {canRestore ? (
                      <button onClick={() => setPending({ row: s, kind: 'restore' })} aria-label={`Restore ${s.name}`}>
                        <ArchiveRestore size={14} aria-hidden="true" /> Restore
                      </button>
                    ) : null}
                    {canRestore && neverPublished(s) ? (
                      <button
                        className="danger"
                        onClick={() => setPending({ row: s, kind: 'delete' })}
                        aria-label={`Delete ${s.name} permanently`}
                      >
                        <Trash2 size={14} aria-hidden="true" /> Delete permanently
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager
            total={data.total}
            page={data.page}
            pageSize={pageSize}
            onPage={setPageNo}
            onPageSize={(n) => {
              setPageSize(n);
              setPageNo(1);
            }}
            testId="archived-pages"
          />
        </div>
      )}
    </Shell>
  );
}
