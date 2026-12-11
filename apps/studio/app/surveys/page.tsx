'use client';
/**
 * All surveys (2026-12 revamp): every survey the member can see, across projects, with its permanent
 * link, status, real response counts and the survey actions. Search, status filter, sort and pages.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Archive, ClipboardList, Copy, CopyPlus, ExternalLink, Pause, Play, Plus, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell, copyText } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { CreateSurveyDialog, type StartMode } from '@/components/neon/CreateSurvey';

interface Row {
  id: string;
  name: string;
  description: string | null;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED';
  projectId: string;
  projectName: string;
  createdAt: string;
  lastModified: string;
  publishedAt: string | null;
  archivedAt: string | null;
  published: boolean;
  openLink: boolean;
  responses: number;
  completes: number;
  completionRate: number | null;
  publicUrl: string;
  customUrl: string | null;
}
interface Page {
  total: number;
  page: number;
  pageSize: number;
  items: Row[];
}

const STATUSES = ['', 'DRAFT', 'LIVE', 'PAUSED', 'CLOSED'] as const;
const SORTS = [
  ['edited', 'Last modified'],
  ['created', 'Newest'],
  ['name', 'Name'],
  ['responses', 'Most responses'],
] as const;

export default function SurveysPage() {
  const me = useMe();
  const router = useRouter();
  const readOnly = me?.role === 'VIEWER';
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('');
  const [archived, setArchived] = useState(false);
  // The dashboard links here with ?status=LIVE (or ?archived=1).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const v = p.get('status') ?? '';
    if ((STATUSES as readonly string[]).includes(v)) setStatus(v as (typeof STATUSES)[number]);
    if (p.get('archived') === '1') setArchived(true);
  }, []);
  const [sort, setSort] = useState<string>('edited');
  const [pageNo, setPageNo] = useState(1);
  const [data, setData] = useState<Page | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [dialog, setDialog] = useState<StartMode | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);

  // Search as you type, a moment after the last key.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPageNo(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    const p = new URLSearchParams({ sort, page: String(pageNo), pageSize: '20' });
    if (query) p.set('q', query);
    if (status) p.set('status', status);
    if (archived) p.set('archived', 'true');
    try {
      setData(await api<Page>(`/surveys?${p}`));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [query, status, archived, sort, pageNo]);
  useEffect(() => {
    void load();
  }, [load]);

  const act = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e);
    }
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <Shell>
      <PageHeader
        icon={ClipboardList}
        eyebrow="Workspace"
        title="All surveys"
        actions={
          !readOnly ? (
            <button className="primary" onClick={() => setDialog('blank')} data-testid="new-survey">
              <Plus size={15} aria-hidden="true" /> New survey
            </button>
          ) : null
        }
      >
        Every survey with its permanent link. Links never change when you edit or publish again.
      </PageHeader>

      <div className="sc-toolbar" role="search">
        <label className="sc-search">
          <Search size={15} aria-hidden="true" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, survey ID or URL ending"
            aria-label="Search surveys"
          />
        </label>
        <div className="tabs nx-tabs sc-status-tabs" role="tablist" aria-label="Status">
          {STATUSES.map((s) => (
            <button
              key={s || 'all'}
              role="tab"
              aria-selected={!archived && status === s}
              onClick={() => {
                setArchived(false);
                setStatus(s);
                setPageNo(1);
              }}
            >
              {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
            </button>
          ))}
          <button
            role="tab"
            aria-selected={archived}
            onClick={() => {
              setArchived(true);
              setStatus('');
              setPageNo(1);
            }}
          >
            Archived
          </button>
        </div>
        <label className="sc-sort">
          <span className="muted small">Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort surveys">
            {SORTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ErrorNote error={error} />

      {!data ? (
        <div className="panel sc-skeleton" aria-busy="true">
          <p className="muted">Loading surveys…</p>
        </div>
      ) : data.items.length === 0 ? (
        <div className="panel sc-empty">
          <ClipboardList size={36} aria-hidden="true" />
          <h2>{query || status || archived ? 'No surveys match' : 'No surveys yet'}</h2>
          <p className="muted">
            {query || status || archived ? 'Try another search or filter.' : 'Start from scratch or pick one of the templates.'}
          </p>
          {!readOnly && !(query || status || archived) ? (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="primary" onClick={() => setDialog('blank')}>
                Create from scratch
              </button>
              <button onClick={() => setDialog('template')}>Start from a template</button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="panel sc-table-wrap">
          <table className="data sc-survey-table" data-testid="survey-table">
            <thead>
              <tr>
                <th scope="col">Survey</th>
                <th scope="col">Status</th>
                <th scope="col" className="num">
                  Responses
                </th>
                <th scope="col" className="num">
                  Completion
                </th>
                <th scope="col">Last modified</th>
                <th scope="col">Survey link</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => {
                const url = s.customUrl ?? s.publicUrl;
                return (
                  <tr key={s.id}>
                    <td data-label="Survey">
                      <Link href={`/surveys/${s.id}`} className="sc-survey-name">
                        {s.name}
                      </Link>
                      <div className="muted small">
                        <Link href={`/projects/${s.projectId}`}>{s.projectName}</Link> · <span className="mono">{s.id}</span>
                      </div>
                    </td>
                    <td data-label="Status">
                      <span className={`badge ${s.status.toLowerCase()}`}>{s.status.toLowerCase()}</span>
                      {s.archivedAt ? <span className="badge">archived</span> : null}
                    </td>
                    <td data-label="Responses" className="num">
                      {s.responses}
                      <div className="muted small">{s.completes} complete</div>
                    </td>
                    <td data-label="Completion" className="num">
                      {s.completionRate === null ? '—' : `${s.completionRate}%`}
                    </td>
                    <td data-label="Last modified">{new Date(s.lastModified).toLocaleString()}</td>
                    <td data-label="Survey link">
                      <div className="sc-cell-link">
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Copy the link of ${s.name}`}
                          title="Copy link"
                          onClick={async () => {
                            if (await copyText(url)) {
                              setCopied(s.id);
                              setTimeout(() => setCopied(null), 1500);
                            }
                          }}
                        >
                          <Copy size={14} aria-hidden="true" />
                        </button>
                        <a href={url} target="_blank" rel="noreferrer" className="icon btn" aria-label={`Open ${s.name}`} title="Open">
                          <ExternalLink size={14} aria-hidden="true" />
                        </a>
                        <span className="mono small sc-url" title={url}>
                          {copied === s.id ? 'Copied' : url.replace(/^https?:\/\//, '')}
                        </span>
                      </div>
                    </td>
                    <td data-label="Actions" className="sc-row-actions">
                      <Link className="btn" href={`/surveys/${s.id}`}>
                        Edit
                      </Link>
                      {!readOnly ? (
                        <>
                          {s.status === 'LIVE' ? (
                            <button
                              className="icon"
                              title="Pause"
                              aria-label={`Pause ${s.name}`}
                              onClick={() => void act(() => api(`/surveys/${s.id}/status`, { body: { status: 'PAUSED' } }))}
                            >
                              <Pause size={14} aria-hidden="true" />
                            </button>
                          ) : s.published && !s.archivedAt ? (
                            <button
                              className="icon"
                              title={s.status === 'PAUSED' ? 'Resume' : 'Go live'}
                              aria-label={`Resume ${s.name}`}
                              onClick={() => void act(() => api(`/surveys/${s.id}/status`, { body: { status: 'LIVE' } }))}
                            >
                              <Play size={14} aria-hidden="true" />
                            </button>
                          ) : null}
                          <button
                            className="icon"
                            title="Duplicate"
                            aria-label={`Duplicate ${s.name}`}
                            onClick={() =>
                              void act(async () => {
                                const c = await api<{ id: string }>(`/surveys/${s.id}/duplicate`, { body: {} });
                                router.push(`/surveys/${c.id}`);
                              })
                            }
                          >
                            <CopyPlus size={14} aria-hidden="true" />
                          </button>
                          {s.archivedAt ? (
                            <button onClick={() => void act(() => api(`/surveys/${s.id}/restore`, { body: {} }))}>Restore</button>
                          ) : (
                            <button
                              className="icon"
                              title={s.status === 'LIVE' ? 'Pause or close it first' : 'Archive'}
                              aria-label={`Archive ${s.name}`}
                              disabled={s.status === 'LIVE'}
                              onClick={() => void act(() => api(`/surveys/${s.id}/archive`, { body: {} }))}
                            >
                              <Archive size={14} aria-hidden="true" />
                            </button>
                          )}
                        </>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="sc-pager">
            <span className="muted small">
              {data.total} survey{data.total === 1 ? '' : 's'} · page {data.page} of {pages}
            </span>
            <div className="row" style={{ gap: 6 }}>
              <button disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>
                Previous
              </button>
              <button disabled={pageNo >= pages} onClick={() => setPageNo((p) => p + 1)}>
                Next
              </button>
            </div>
          </div>
        </div>
      )}
      <CreateSurveyDialog open={dialog !== null} mode={dialog ?? 'blank'} onClose={closeDialog} />
    </Shell>
  );
}
