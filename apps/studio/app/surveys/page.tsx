'use client';
/**
 * All surveys (2026-12 revamp): every survey the member can see, across projects, with its permanent
 * link, status, real response counts and the survey actions. Search, status filter, sort and pages.
 * Issue #133: this is the one pane for surveys and projects (no separate project list): each row shows
 * its project, the status can be switched Live / Hold right here, "Customize" adds optional columns
 * (client, category, completes against the target, terminates, quota full, incidence rate), and the
 * New project form sat under the list.
 * Issue #141: no project folders any more. Surveys are filed by client: the "Client" filter on top shows one
 * client's surveys, a new survey picks its client (not a project), and the list pages by page number.
 * Issue #144: no folders at all. Every survey is its own row (own link, vendors, end links and tracking) with its
 * publish information: the live version and when it was published.
 */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Building2, ClipboardList, Copy, CopyPlus, ExternalLink, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { can } from '@/lib/permissions';
import { ErrorNote, Shell, copyText } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { CreateSurveyDialog, type StartMode } from '@/components/neon/CreateSurvey';
import { projectCategoryLabel } from '@/lib/categories';
import { pageNumbers } from '@/lib/pageNumbers';
import { publishInfo } from '@/lib/publishInfo';

interface Row {
  id: string;
  name: string;
  description: string | null;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED';
  projectId: string;
  projectName: string;
  client?: string | null;
  clientId?: string | null;
  category?: string | null;
  terminates?: number;
  quotaFull?: number;
  incidenceRate?: number | null;
  target?: number | null;
  createdAt: string;
  lastModified: string;
  publishedAt: string | null;
  liveVersion?: number | null;
  lastPublishedAt?: string | null;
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
/** What the team calls each status (as on projects: paused is "Hold"). */
const STATUS_LABEL: Record<string, string> = { '': 'All', DRAFT: 'Draft', LIVE: 'Live', PAUSED: 'Hold', CLOSED: 'Closed' };

/** Columns "Customize" can add (issue #133). Off by default: the list looks as before until one is ticked. */
const OPTIONAL_COLUMNS = [
  ['client', 'Client'],
  ['category', 'Category'],
  ['target', 'Completes / target'],
  ['terminates', 'Terminations'],
  ['quotaFull', 'Quota full'],
  ['incidence', 'Incidence rate'],
] as const;
type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number][0];
const COLUMNS_KEY = 'sampcode-survey-columns';

/** Quick status from the list, like projects: a published survey goes Live or on Hold (and back). */
function quickChoices(s: Row): Array<['LIVE' | 'PAUSED', string]> {
  if (!s.published || s.archivedAt || (s.status !== 'LIVE' && s.status !== 'PAUSED')) return [];
  return [
    ['LIVE', 'Live'],
    ['PAUSED', 'Hold'],
  ];
}
const SORTS = [
  ['edited', 'Last modified'],
  ['created', 'Newest'],
  ['name', 'Name'],
  ['responses', 'Most responses'],
] as const;

export default function SurveysPage() {
  const me = useMe();
  const router = useRouter();
  // Issue #145: the member's permission checkboxes decide which actions show.
  const canCreate = can(me, 'survey.create');
  const canPublish = can(me, 'survey.publish');
  const canDelete = can(me, 'survey.delete');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('');
  const [archived, setArchived] = useState(false);
  // Client filter (issue #141): '' = all clients, 'none' = surveys without a client, else a company id.
  const [clientId, setClientId] = useState('');
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    void api<Array<{ id: string; name: string }>>('/companies?kind=CLIENT').then(setClients, () => setClients([]));
  }, []);
  // The dashboard links here with ?status=LIVE (or ?archived=1); ?client=<id> opens one client's surveys.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const c = p.get('client');
    if (c) setClientId(c);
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
  // Customize: optional columns, remembered in this browser.
  const [columns, setColumns] = useState<OptionalColumn[]>([]);
  const [customizing, setCustomizing] = useState(false);
  const customizeRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '[]') as string[];
      setColumns(OPTIONAL_COLUMNS.map(([k]) => k).filter((k) => saved.includes(k)));
    } catch {
      /* keep the default view */
    }
  }, []);
  const toggleColumn = (k: OptionalColumn, on: boolean) => {
    const next = OPTIONAL_COLUMNS.map(([c]) => c).filter((c) => (c === k ? on : columns.includes(c)));
    setColumns(next);
    localStorage.setItem(COLUMNS_KEY, JSON.stringify(next));
  };
  const show = (k: OptionalColumn) => columns.includes(k);
  useEffect(() => {
    if (!customizing) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !customizeRef.current?.contains(e.target as Node)) setCustomizing(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', close);
    };
  }, [customizing]);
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
    if (clientId) p.set('clientId', clientId);
    try {
      setData(await api<Page>(`/surveys?${p}`));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }, [query, status, archived, clientId, sort, pageNo]);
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
          canCreate ? (
            <button className="primary" onClick={() => setDialog('blank')} data-testid="new-survey">
              <Plus size={15} aria-hidden="true" /> New survey
            </button>
          ) : null
        }
      >
        Every survey in one list, by client, with its permanent link. Links never change when you edit or publish again.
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
              {STATUS_LABEL[s]}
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
        <label className="sc-sort sc-client-filter">
          <Building2 size={15} aria-hidden="true" />
          <span className="muted small">Client</span>
          <select
            value={clientId}
            onChange={(e) => {
              setClientId(e.target.value);
              setPageNo(1);
            }}
            aria-label="Filter by client"
            data-testid="client-filter"
          >
            <option value="">All clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">No client</option>
          </select>
        </label>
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
        <div className="sc-customize" ref={customizeRef}>
          <button
            type="button"
            aria-expanded={customizing}
            aria-controls="survey-columns"
            onClick={() => setCustomizing((v) => !v)}
            data-testid="customize-columns"
          >
            <SlidersHorizontal size={14} aria-hidden="true" /> Customize
            {columns.length ? <span className="nx-tab-count">{columns.length}</span> : null}
          </button>
          {customizing ? (
            <fieldset id="survey-columns" className="sc-customize-menu panel" aria-label="Extra columns">
              <legend className="muted small">Show these columns</legend>
              {OPTIONAL_COLUMNS.map(([k, label]) => (
                <label key={k} className="check">
                  <input type="checkbox" checked={show(k)} onChange={(e) => toggleColumn(k, e.target.checked)} />
                  {label}
                </label>
              ))}
              {columns.length ? (
                <button
                  type="button"
                  className="link small"
                  onClick={() => {
                    setColumns([]);
                    localStorage.removeItem(COLUMNS_KEY);
                  }}
                >
                  Back to the default view
                </button>
              ) : null}
            </fieldset>
          ) : null}
        </div>
      </div>
      <ErrorNote error={error} />

      {!data ? (
        <div className="panel sc-skeleton" aria-busy="true">
          <p className="muted">Loading surveys…</p>
        </div>
      ) : data.items.length === 0 ? (
        <div className="panel sc-empty">
          <ClipboardList size={36} aria-hidden="true" />
          <h2>{query || status || archived || clientId ? 'No surveys match' : 'No surveys yet'}</h2>
          <p className="muted">
            {query || status || archived || clientId ? 'Try another search or filter.' : 'Start from scratch or pick one of the templates.'}
          </p>
          {canCreate && !(query || status || archived || clientId) ? (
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
                {show('client') ? <th scope="col">Client</th> : null}
                {show('category') ? <th scope="col">Category</th> : null}
                <th scope="col">Status</th>
                <th scope="col">Published</th>
                <th scope="col" className="num">
                  Responses
                </th>
                {show('target') ? (
                  <th scope="col" className="num">
                    Completes / target
                  </th>
                ) : null}
                {show('terminates') ? (
                  <th scope="col" className="num">
                    Terminations
                  </th>
                ) : null}
                {show('quotaFull') ? (
                  <th scope="col" className="num">
                    Quota full
                  </th>
                ) : null}
                {show('incidence') ? (
                  <th scope="col" className="num">
                    Incidence rate
                  </th>
                ) : null}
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
                        <span data-testid="survey-client">{s.client ?? 'No client'}</span> · <span className="mono">{s.id}</span>
                      </div>
                    </td>
                    {show('client') ? <td data-label="Client">{s.client ?? '—'}</td> : null}
                    {show('category') ? <td data-label="Category">{projectCategoryLabel(s.category) ?? '—'}</td> : null}
                    <td data-label="Status">
                      {canPublish && quickChoices(s).length ? (
                        <select
                          className={`nx-quick-status survey-${s.status.toLowerCase()}`}
                          value={s.status}
                          aria-label={`Status of ${s.name}`}
                          title="Live surveys can go on Hold and back. Open the survey to close it."
                          data-testid="survey-quick-status"
                          onChange={(e) =>
                            void act(() => api(`/surveys/${s.id}/status`, { body: { status: e.target.value as 'LIVE' | 'PAUSED' } }))
                          }
                        >
                          {quickChoices(s).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`badge ${s.status.toLowerCase()}`}
                          title={s.status === 'DRAFT' ? 'Publish the survey to make it live' : undefined}
                        >
                          {STATUS_LABEL[s.status]?.toLowerCase() ?? s.status.toLowerCase()}
                        </span>
                      )}
                      {s.archivedAt ? <span className="badge">archived</span> : null}
                    </td>
                    <td data-label="Published" className="small" data-testid="survey-publish-info">
                      {publishInfo(s)}
                    </td>
                    <td data-label="Responses" className="num">
                      {s.responses}
                      <div className="muted small">{s.completes} complete</div>
                    </td>
                    {show('target') ? (
                      <td data-label="Completes / target" className="num">
                        {s.target ? `${s.completes}/${s.target}` : s.completes}
                        {s.target ? null : <div className="muted small">no target</div>}
                      </td>
                    ) : null}
                    {show('terminates') ? (
                      <td data-label="Terminations" className="num">
                        {s.terminates ?? 0}
                      </td>
                    ) : null}
                    {show('quotaFull') ? (
                      <td data-label="Quota full" className="num">
                        {s.quotaFull ?? 0}
                      </td>
                    ) : null}
                    {show('incidence') ? (
                      <td data-label="Incidence rate" className="num">
                        {s.incidenceRate === null || s.incidenceRate === undefined ? '—' : `${s.incidenceRate}%`}
                      </td>
                    ) : null}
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
                      {canCreate ? (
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
                      ) : null}
                      {!canDelete ? null : s.archivedAt ? (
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
            <nav className="row sc-pages" style={{ gap: 6 }} aria-label="Pages" data-testid="survey-pages">
              <button disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>
                Previous
              </button>
              {pageNumbers(data.page, pages).map((n, i) =>
                n === '…' ? (
                  <span key={`gap${i}`} className="muted" aria-hidden="true">
                    …
                  </span>
                ) : (
                  <button
                    key={n}
                    className={n === data.page ? 'primary' : undefined}
                    aria-current={n === data.page ? 'page' : undefined}
                    aria-label={`Page ${n}`}
                    onClick={() => setPageNo(n)}
                  >
                    {n}
                  </button>
                ),
              )}
              <button disabled={pageNo >= pages} onClick={() => setPageNo((p) => p + 1)}>
                Next
              </button>
            </nav>
          </div>
        </div>
      )}
      <CreateSurveyDialog open={dialog !== null} mode={dialog ?? 'blank'} onClose={closeDialog} />
    </Shell>
  );
}
