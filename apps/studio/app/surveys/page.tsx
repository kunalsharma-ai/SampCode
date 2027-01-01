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
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Building2,
  ClipboardList,
  Columns3,
  Copy,
  ExternalLink,
  List,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useViewChoice } from '@/lib/viewChoice';
import { api } from '@/lib/api';
import { SURVEY_STATUS_LABEL, archiveConfirm, canArchive, surveyStatusLabel } from '@/lib/surveyStatus';
import { useMe } from '@/lib/useMe';
import { can } from '@/lib/permissions';
import { ErrorNote, Shell, copyText } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { CreateSurveyDialog, type StartMode } from '@/components/neon/CreateSurvey';
import { projectCategoryLabel } from '@/lib/categories';
import { Pager, usePageSize } from '@/components/neon/Pager';
import { publishInfo } from '@/lib/publishInfo';
import { ServerSortTh } from '@/components/table/TableTools';
import { CopySurveyButton } from '@/components/CopySurvey';

interface Row {
  id: string;
  name: string;
  description: string | null;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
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

const STATUSES = ['', 'DRAFT', 'LIVE', 'PAUSED', 'CLOSED', 'INVOICING'] as const;
/** What the team calls each status (as on projects: paused is "Hold"). */
const STATUS_LABEL: Record<string, string> = { '': 'All', ...SURVEY_STATUS_LABEL };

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

/** Board columns (Kunal 2027-01-01): Hold sits with Live, Invoicing with Closed. */
const LANES: Array<{ id: string; label: string; statuses: Row['status'][]; empty: string }> = [
  { id: 'live', label: 'Live & on hold', statuses: ['LIVE', 'PAUSED'], empty: 'No live surveys on this page.' },
  { id: 'draft', label: 'Drafts', statuses: ['DRAFT'], empty: 'No drafts on this page.' },
  { id: 'closed', label: 'Closed & invoicing', statuses: ['CLOSED', 'INVOICING'], empty: 'No closed surveys on this page.' },
];

/**
 * The board's spotlight: the live survey on this page furthest towards its target (or, without targets, with the
 * most completes). Only real numbers; nothing shows when no survey on the page is live.
 */
function Spotlight({ items }: { items: Row[] }) {
  const live = items.filter((s) => s.status === 'LIVE');
  if (!live.length) return null;
  const score = (s: Row) => (s.target ? s.completes / s.target : -1 / (1 + s.completes));
  const top = live.reduce((a, b) => (score(b) > score(a) ? b : a));
  const pct = top.target ? Math.min(100, Math.round((top.completes / top.target) * 100)) : null;
  const R = 44;
  const C = 2 * Math.PI * R;
  return (
    <Link href={`/surveys/${top.id}`} className="sc-spot" data-testid="survey-spotlight">
      <span className="sc-spot-ring" aria-hidden="true">
        <svg viewBox="0 0 100 100">
          <circle cx="50" cy="50" r={R} className="sc-spot-track" />
          <circle cx="50" cy="50" r={R} className="sc-spot-fill" strokeDasharray={`${(C * (pct ?? 0)) / 100} ${C}`} />
        </svg>
        <b>{pct !== null ? `${pct}%` : top.completes.toLocaleString()}</b>
      </span>
      <span className="sc-spot-text">
        <small>
          <Sparkles size={13} aria-hidden="true" /> In the spotlight
        </small>
        <strong>{top.name}</strong>
        <span className="muted">
          {top.completes.toLocaleString()}
          {top.target ? ` of ${top.target.toLocaleString()}` : ''} completes · {top.responses.toLocaleString()} responses
          {top.client ? ` · ${top.client}` : ''}
        </span>
      </span>
    </Link>
  );
}

export default function SurveysPage() {
  const me = useMe();
  // Issue #145: the member's permission checkboxes decide which actions show.
  const canCreate = can(me, 'survey.create');
  const canPublish = can(me, 'survey.publish');
  const canDelete = can(me, 'survey.delete');
  const confirm = useConfirm();
  // Kunal 2027-01-01 ("build all three"): a mission board (Live / Drafts / Closed columns) is the default; the list stays.
  const [view, setView] = useViewChoice('surveys', me?.id, ['board', 'list'] as const, 'board');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('');
  // Client filter (issue #141): '' = all clients, 'none' = surveys without a client, else a company id.
  const [clientId, setClientId] = useState('');
  const [clients, setClients] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    void api<Array<{ id: string; name: string }>>('/companies?kind=CLIENT').then(setClients, () => setClients([]));
  }, []);
  // The dashboard links here with ?status=LIVE (or ?sort=responses); ?client=<id> opens one client's surveys.
  // Archived surveys are listed under Settings > Archived surveys (Kunal 2026-12-30); ?archived=1 goes there.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const c = p.get('client');
    if (c) setClientId(c);
    const v = p.get('status') ?? '';
    if ((STATUSES as readonly string[]).includes(v)) setStatus(v as (typeof STATUSES)[number]);
    if (p.get('archived') === '1') window.location.replace('/settings/archived');
  }, []);
  const [sort, setSort] = useState<string>('edited');
  // Kunal 2026-12-30: the dashboard response counts link here with ?sort=responses.
  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get('sort');
    if (v && SORTS.some(([k]) => k === v)) setSort(v);
  }, []);
  const [pageNo, setPageNo] = useState(1);
  // Rows per page under the list (10, 20, 30, 50, 100), remembered in this browser.
  const [pageSize, setPageSize] = usePageSize('sampcode.surveys.pageSize', 20);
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
    // Only a changed search goes back to page 1; on first render this would undo a quick page click.
    if (q.trim() === query) return;
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPageNo(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q, query]);

  // Only the latest request may show: an older, slower answer (for example the default page size,
  // before the remembered one is read) must not replace it.
  const latest = useRef(0);
  const load = useCallback(async () => {
    const ticket = ++latest.current;
    const p = new URLSearchParams({ sort, page: String(pageNo), pageSize: String(pageSize) });
    if (query) p.set('q', query);
    if (status) p.set('status', status);
    if (clientId) p.set('clientId', clientId);
    try {
      const page = await api<Page>(`/surveys?${p}`);
      if (ticket !== latest.current) return;
      setData(page);
      setError(null);
    } catch (e) {
      if (ticket === latest.current) setError(e);
    }
  }, [query, status, clientId, sort, pageNo, pageSize]);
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

  // Kunal 2027-01-01 ("build all three"): the board and the list share the same controls.
  const statusControl = (s: Row) => (
    <>
      {canPublish && quickChoices(s).length ? (
        <select
          className={`nx-quick-status status-${s.status.toLowerCase()}`}
          value={s.status}
          aria-label={`Status of ${s.name}`}
          title="Live surveys can go on Hold and back. Open the survey to close it."
          data-testid="survey-quick-status"
          onChange={(e) => void act(() => api(`/surveys/${s.id}/status`, { body: { status: e.target.value as 'LIVE' | 'PAUSED' } }))}
        >
          {quickChoices(s).map(([k, label]) => (
            <option key={k} value={k} className={`status-${k.toLowerCase()}`}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <span className={`badge ${s.status.toLowerCase()}`} title={s.status === 'DRAFT' ? 'Publish the survey to make it live' : undefined}>
          {surveyStatusLabel(s.status)}
        </span>
      )}
      {s.archivedAt ? <span className="badge">archived</span> : null}
    </>
  );
  const linkButtons = (s: Row, url: string) => (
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
      {/* Kunal 2026-12-28: the link text is hidden; the copy and open buttons are enough. */}
      {copied === s.id ? (
        <span className="small sc-url" role="status">
          Copied
        </span>
      ) : null}
    </div>
  );
  const rowActions = (s: Row) => (
    <>
      <Link className="btn" href={`/surveys/${s.id}`}>
        Edit
      </Link>
      {canCreate ? <CopySurveyButton survey={s} /> : null}
      {canDelete ? (
        // Kunal 2026-12-30: Archive works only for Draft or Closed surveys, after a confirmation.
        <button
          className="icon"
          title={canArchive(s.status) ? 'Archive' : 'Close the survey first: only Draft or Closed surveys can be archived'}
          aria-label={`Archive ${s.name}`}
          disabled={!canArchive(s.status)}
          onClick={async () => {
            if (!(await confirm(archiveConfirm(s.name)))) return;
            await act(() => api(`/surveys/${s.id}/archive`, { body: {} }));
          }}
        >
          <Archive size={14} aria-hidden="true" />
        </button>
      ) : null}
    </>
  );

  return (
    <Shell>
      <PageHeader
        compact
        icon={ClipboardList}
        title="All surveys"
        help="page.surveys"
        actions={
          <>
            <div className="segmented sc-view-switch" role="radiogroup" aria-label="Layout">
              <button
                role="radio"
                aria-checked={view === 'board'}
                onClick={() => setView('board')}
                title="Surveys in Live, Draft and Closed columns"
              >
                <Columns3 size={14} aria-hidden="true" /> Board
              </button>
              <button role="radio" aria-checked={view === 'list'} onClick={() => setView('list')} title="Every survey in one table">
                <List size={14} aria-hidden="true" /> List
              </button>
            </div>
            {canCreate ? (
              <button className="primary" onClick={() => setDialog('blank')} data-testid="new-survey">
                <Plus size={15} aria-hidden="true" /> New survey
              </button>
            ) : null}
          </>
        }
      />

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
              aria-selected={status === s}
              className={s ? `status-tab status-${s.toLowerCase()}` : undefined}
              onClick={() => {
                setStatus(s);
                setPageNo(1);
              }}
            >
              {s ? <span className="status-dot" aria-hidden="true" /> : null}
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <label className="sc-sort sc-client-filter">
          <Building2 size={15} aria-hidden="true" />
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
          <ArrowUpDown size={15} aria-hidden="true" />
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
          <h2>{query || status || clientId ? 'No surveys match' : 'No surveys yet'}</h2>
          <p className="muted">
            {query || status || clientId ? 'Try another search or filter.' : 'Start from scratch or pick one of the templates.'}
          </p>
          {canCreate && !(query || status || clientId) ? (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="primary" onClick={() => setDialog('blank')}>
                Create from scratch
              </button>
              <button onClick={() => setDialog('template')}>Start from a template</button>
            </div>
          ) : null}
        </div>
      ) : view === 'board' ? (
        <div className="sc-board-wrap" data-testid="survey-board">
          <Spotlight items={data.items} />
          <div className="sc-board">
            {LANES.map((lane) => {
              const cards = data.items.filter((s) => lane.statuses.includes(s.status));
              return (
                <section key={lane.id} className={`sc-lane lane-${lane.id}`} aria-label={lane.label} data-testid={`survey-lane-${lane.id}`}>
                  <header className="sc-lane-head">
                    <span className="sc-lane-dot" aria-hidden="true" />
                    <h2>{lane.label}</h2>
                    <span className="sc-lane-count">{cards.length}</span>
                  </header>
                  {cards.length === 0 ? <p className="muted small sc-lane-empty">{lane.empty}</p> : null}
                  {cards.map((s) => {
                    const url = s.customUrl ?? s.publicUrl;
                    const pct = s.target ? Math.min(100, Math.round((s.completes / s.target) * 100)) : null;
                    return (
                      <article
                        key={s.id}
                        className={`sc-card status-${s.status.toLowerCase()}`}
                        data-testid="survey-card"
                        aria-label={s.name}
                      >
                        <div className="sc-card-top">
                          <div className="sc-card-status">{statusControl(s)}</div>
                          <span className="sc-card-time" title="Last modified">
                            {new Date(s.lastModified).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                          </span>
                        </div>
                        <Link href={`/surveys/${s.id}`} className="sc-card-name">
                          {s.name}
                        </Link>
                        <div className="sc-card-sub muted small">
                          <span data-testid="survey-client">{s.client ?? 'No client'}</span> · <span className="mono">{s.id}</span>
                        </div>
                        <div className="sc-card-nums">
                          <span>
                            <b>{s.responses.toLocaleString()}</b> responses
                          </span>
                          <span>
                            <b>{s.completes.toLocaleString()}</b>
                            {s.target ? ` of ${s.target.toLocaleString()}` : ''} complete
                          </span>
                          <span>
                            <b>{s.completionRate === null ? '—' : `${s.completionRate}%`}</b> completion
                          </span>
                        </div>
                        {pct !== null ? (
                          <span className="sc-card-bar" role="img" aria-label={`${pct}% of the target`}>
                            <span style={{ width: `${pct}%` }} />
                          </span>
                        ) : null}
                        {columns.length ? (
                          <div className="sc-card-extra small">
                            {show('client') ? <span>Client: {s.client ?? '—'}</span> : null}
                            {show('category') ? <span>Category: {projectCategoryLabel(s.category) ?? '—'}</span> : null}
                            {show('target') ? (
                              <span>Completes / target: {s.target ? `${s.completes}/${s.target}` : `${s.completes} (no target)`}</span>
                            ) : null}
                            {show('terminates') ? <span>Terminations: {s.terminates ?? 0}</span> : null}
                            {show('quotaFull') ? <span>Quota full: {s.quotaFull ?? 0}</span> : null}
                            {show('incidence') ? (
                              <span>
                                Incidence rate: {s.incidenceRate === null || s.incidenceRate === undefined ? '—' : `${s.incidenceRate}%`}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        <div className="sc-card-pub small muted" data-testid="survey-publish-info">
                          {publishInfo(s)}
                        </div>
                        <div className="sc-card-foot">
                          {linkButtons(s, url)}
                          <div className="sc-row-actions">{rowActions(s)}</div>
                        </div>
                      </article>
                    );
                  })}
                </section>
              );
            })}
          </div>
          <Pager
            total={data.total}
            page={data.page}
            pageSize={pageSize}
            onPage={setPageNo}
            onPageSize={(n) => {
              setPageSize(n);
              setPageNo(1);
            }}
          />
        </div>
      ) : (
        <div className="panel sc-table-wrap">
          <table className="data sc-survey-table" data-testid="survey-table">
            <thead>
              <tr>
                <ServerSortTh value="name" current={sort} onSort={(v) => (setSort(v), setPageNo(1))}>
                  Survey
                </ServerSortTh>
                {show('client') ? <th scope="col">Client</th> : null}
                {show('category') ? <th scope="col">Category</th> : null}
                <th scope="col">Status</th>
                <th scope="col">Published</th>
                <ServerSortTh value="responses" current={sort} onSort={(v) => (setSort(v), setPageNo(1))} desc className="num">
                  Responses
                </ServerSortTh>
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
                <ServerSortTh value="edited" current={sort} onSort={(v) => (setSort(v), setPageNo(1))} desc>
                  Last modified
                </ServerSortTh>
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
                    <td data-label="Status">{statusControl(s)}</td>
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
                    <td data-label="Survey link">{linkButtons(s, url)}</td>
                    <td data-label="Actions" className="sc-row-actions">
                      {rowActions(s)}
                    </td>
                  </tr>
                );
              })}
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
          />
        </div>
      )}
      <CreateSurveyDialog open={dialog !== null} mode={dialog ?? 'blank'} onClose={closeDialog} />
    </Shell>
  );
}
