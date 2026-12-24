'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FolderKanban, FolderOpen, FolderPlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote } from '@/components/Shell';
import { InfoTip } from '@/components/neon/InfoTip';

export const PROJECT_STATUS_TABS = [
  ['ALL', 'All'],
  ['DRAFT', 'Draft'],
  ['UNDER_APPROVAL', 'Under approval'],
  ['APPROVED', 'Approved'],
  ['RUNNING', 'Live'],
  ['PAUSED', 'Hold'],
  ['COMPLETED', 'Completed'],
] as const;
export type ProjectStatus = Exclude<(typeof PROJECT_STATUS_TABS)[number][0], 'ALL'>;
export const projectStatusLabel = (s: string) => PROJECT_STATUS_TABS.find(([k]) => k === s)?.[1] ?? s;

/**
 * Quick status changes allowed straight from the project list (Kunal, 2026-12-16): a draft project can
 * only go Live, and only once one of its surveys is published; a live project can go on Hold and back.
 * Every other change is made inside the project, where a confirmation pops up first.
 */
export function quickStatusChoices(status: string, published = false): Array<[ProjectStatus, string]> {
  if (status === 'DRAFT' && !published) return [];
  if (status === 'DRAFT')
    return [
      ['DRAFT', 'Draft'],
      ['RUNNING', 'Live'],
    ];
  if (status === 'RUNNING' || status === 'PAUSED')
    return [
      ['RUNNING', 'Live'],
      ['PAUSED', 'Hold'],
    ];
  return [];
}

interface Project {
  id: string;
  name: string;
  client: string | null;
  createdAt: string;
  updatedAt?: string;
  status?: ProjectStatus;
  /** One of its surveys has been published: only then can the project be Live or on Hold. */
  published?: boolean;
  /** The survey the project link opens (its most recently changed one). Older servers leave it out. */
  openSurvey?: { id: string; published: boolean } | null;
  _count: { surveys: number; vendors: number };
}

/**
 * Where a project's name leads (Kunal, 2026-12-16): straight into its survey's question list while the
 * survey is a draft, to its survey link page once it is live (the questions are view only there), and
 * to the project page when it has no survey yet.
 */
export function projectOpenHref(p: Pick<Project, 'id' | 'openSurvey'>): string {
  if (!p.openSurvey) return `/projects/${p.id}`;
  return `/surveys/${p.openSurvey.id}?tab=${p.openSurvey.published ? 'share' : 'build'}`;
}

type Sort = 'newest' | 'oldest' | 'updated' | 'name';

/** Redirect links asked for when a project is created; the rest are set on the project page. */
const NEW_PROJECT_REDIRECTS = [
  ['complete', 'Complete'],
  ['terminate', 'Terminate'],
  ['quota_full', 'Quota full'],
  ['security_reject', 'Security reject'],
] as const;

/**
 * The projects table and the "New project" form. On the dashboard it shows the latest projects with
 * a "View all" link (`limit`); on the Projects page it shows all of them.
 */
export function ProjectsSection({ limit, heading, onCreated }: { limit?: number; heading?: string; onCreated?: () => void }) {
  const me = useMe();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [tab, setTab] = useState<(typeof PROJECT_STATUS_TABS)[number][0]>('ALL');
  const [sort, setSort] = useState<Sort>('newest');
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(() => api<Project[]>('/projects').then(setProjects).catch(setError), []);
  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ALL: projects?.length ?? 0 };
    for (const p of projects ?? []) c[p.status ?? 'DRAFT'] = (c[p.status ?? 'DRAFT'] ?? 0) + 1;
    return c;
  }, [projects]);
  const sorted = useMemo(() => {
    if (!projects) return null;
    const list = tab === 'ALL' ? [...projects] : projects.filter((p) => (p.status ?? 'DRAFT') === tab);
    const time = (d?: string) => (d ? new Date(d).getTime() : 0);
    list.sort((a, b) =>
      sort === 'oldest'
        ? time(a.createdAt) - time(b.createdAt)
        : sort === 'updated'
          ? time(b.updatedAt ?? b.createdAt) - time(a.updatedAt ?? a.createdAt)
          : sort === 'name'
            ? a.name.localeCompare(b.name)
            : time(b.createdAt) - time(a.createdAt),
    );
    return list;
  }, [projects, tab, sort]);
  const shown = sorted && limit ? sorted.slice(0, limit) : sorted;
  const canCreate = me?.role !== 'VIEWER';

  const quickStatus = async (p: Project, status: ProjectStatus) => {
    if (status === (p.status ?? 'DRAFT')) return;
    setError(null);
    try {
      await api(`/projects/${p.id}/status`, { method: 'PUT', body: { status } });
      await load();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <div className="nx-projects">
      <section className="panel nx-card">
        <div className="nx-card-head">
          {heading ? (
            <h2>
              <FolderKanban size={17} aria-hidden="true" /> {heading}
            </h2>
          ) : (
            <h2 className="sr-only">Project list</h2>
          )}
          {limit && projects && projects.length > limit ? (
            <Link href="/surveys" className="small">
              View all ({projects.length})
            </Link>
          ) : null}
        </div>
        {projects && projects.length > 0 ? (
          <div className="nx-project-filters">
            <div className="tabs nx-tabs nx-status-tabs" role="tablist" aria-label="Project status">
              {PROJECT_STATUS_TABS.map(([k, label]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
                  {label}
                  <span className="nx-tab-count">{counts[k] ?? 0}</span>
                </button>
              ))}
            </div>
            <label className="field nx-sort">
              Sort
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort projects">
                <option value="newest">Newest on top</option>
                <option value="oldest">Oldest on top</option>
                <option value="updated">Recently updated</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </label>
          </div>
        ) : null}
        {projects === null ? (
          <p className="muted">Loading…</p>
        ) : projects.length === 0 ? (
          <p className="muted">No projects yet. Create your first one.</p>
        ) : shown!.length === 0 ? (
          <p className="muted">No {projectStatusLabel(tab).toLowerCase()} projects.</p>
        ) : (
          <div className="scroll-x">
            <table className="data">
              <thead>
                <tr>
                  <th>Project</th>
                  <th>Client</th>
                  <th>Status</th>
                  <th className="num">Surveys</th>
                  <th className="num">Vendors</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {shown!.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="row nx-project-name" style={{ gap: 6, flexWrap: 'nowrap' }}>
                        <Link
                          href={projectOpenHref(p)}
                          title={
                            !p.openSurvey
                              ? 'Open the project to add its first survey'
                              : p.openSurvey.published
                                ? 'Live: opens the survey link page (questions are view only)'
                                : 'Draft: opens the question list'
                          }
                          data-testid="project-open-link"
                        >
                          {p.name}
                        </Link>
                        {p.openSurvey ? (
                          <Link
                            href={`/projects/${p.id}`}
                            className="icon-link muted"
                            aria-label={`Project page of ${p.name}`}
                            title="Project page: surveys, vendors, redirects and status"
                          >
                            <FolderOpen size={14} aria-hidden="true" />
                          </Link>
                        ) : null}
                      </span>
                    </td>
                    <td>{p.client ?? '—'}</td>
                    <td>
                      {canCreate && quickStatusChoices(p.status ?? 'DRAFT', p.published).length ? (
                        <select
                          className={`nx-quick-status project-${(p.status ?? 'DRAFT').toLowerCase()}`}
                          value={p.status ?? 'DRAFT'}
                          aria-label={`Status of ${p.name}`}
                          title="Draft projects can go Live; live projects can go on Hold and back. Open the project for other changes."
                          data-testid="project-quick-status"
                          onChange={(e) => void quickStatus(p, e.target.value as ProjectStatus)}
                        >
                          {quickStatusChoices(p.status ?? 'DRAFT', p.published).map(([k, label]) => (
                            <option key={k} value={k}>
                              {label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span
                          className={`badge project-${(p.status ?? 'DRAFT').toLowerCase()}`}
                          title={
                            !canCreate
                              ? undefined
                              : (p.status ?? 'DRAFT') === 'DRAFT' && !p.published
                                ? 'The project goes Live when one of its surveys is published'
                                : 'Open the project to change this status'
                          }
                        >
                          {projectStatusLabel(p.status ?? 'DRAFT')}
                        </span>
                      )}
                    </td>
                    <td className="num">{p._count.surveys}</td>
                    <td className="num">{p._count.vendors}</td>
                    <td className="muted small">{new Date(p.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {canCreate ? (
        <NewProjectForm
          onCreated={() => {
            void load();
            onCreated?.();
          }}
        />
      ) : null}
      <ErrorNote error={error} />
    </div>
  );
}

export const PROJECT_CATEGORIES = [
  ['B2B', 'B2B'],
  ['B2C', 'B2C'],
  ['HEALTHCARE', 'Healthcare'],
] as const;
export const projectCategoryLabel = (c: string | null | undefined) => PROJECT_CATEGORIES.find(([k]) => k === c)?.[1] ?? null;

/**
 * The "New project" form: name, client from the company list, category (issue #133) and optional
 * default redirect links. Used on the dashboard and on the All surveys page.
 */
export function NewProjectForm({ onCreated }: { onCreated?: () => void }) {
  const [name, setName] = useState('');
  const [client, setClient] = useState('');
  const [category, setCategory] = useState('');
  const [clients, setClients] = useState<Array<{ id: string; name: string }> | null>(null);
  const [redirects, setRedirects] = useState<Record<string, string>>({});
  const [showRedirects, setShowRedirects] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => {
    // Clients come from the organization's company list (Companies page) only.
    void api<Array<{ id: string; name: string }>>('/companies?kind=CLIENT').then(setClients, () => setClients([]));
  }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const p = await api<{ id: string; name?: string }>('/projects', {
        body: { name, clientId: client || undefined, category: category || undefined },
      });
      const urls = Object.fromEntries(Object.entries(redirects).filter(([, v]) => v.trim()));
      if (Object.keys(urls).length)
        await api(`/projects/${p.id}/redirect-defaults`, { method: 'PUT', body: { urls, words: {}, countries: {} } });
      setCreated({ id: p.id, name: p.name ?? name });
      setName('');
      setClient('');
      setCategory('');
      setRedirects({});
      onCreated?.();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <>
      <form className="panel stack nx-card" onSubmit={create} data-testid="new-project-form">
        <h2>
          <FolderPlus size={17} aria-hidden="true" /> New project
          <InfoTip k="section.newProject" />
        </h2>
        <label className="field">
          Name
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Cardiologist brand tracker W1" />
        </label>
        <div className="sc-two">
          <label className="field">
            Client (optional)
            <select value={client} onChange={(e) => setClient(e.target.value)} data-testid="new-project-client">
              <option value="">No client</option>
              {(clients ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <span className="muted small">
              {clients && clients.length === 0 ? 'No clients yet. ' : 'Pick from your list. '}
              <Link href="/companies?kind=CLIENT&new=1">Add a client on the Companies page</Link>
            </span>
          </label>
          <label className="field">
            Category (optional)
            <select value={category} onChange={(e) => setCategory(e.target.value)} data-testid="new-project-category">
              <option value="">No category</option>
              {PROJECT_CATEGORIES.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button type="button" className="link small" aria-expanded={showRedirects} onClick={() => setShowRedirects(!showRedirects)}>
          {showRedirects ? 'Hide default redirect links' : '+ Default redirect links (optional)'}
        </button>
        {showRedirects ? (
          <div className="stack" data-testid="new-project-redirects">
            <span className="muted small">
              Where respondents go at the end, for every vendor that does not set its own. Use [UID] for the respondent id.
            </span>
            {NEW_PROJECT_REDIRECTS.map(([k, label]) => (
              <label key={k} className="field">
                {label} redirect URL
                <input
                  type="url"
                  value={redirects[k] ?? ''}
                  placeholder="https://panel.example.com/end?status=complete&uid=[UID]"
                  onChange={(e) => setRedirects({ ...redirects, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
        ) : null}
        <ErrorNote error={error} />
        <button className="primary">Create project</button>
      </form>
      {created ? <ProjectCreatedDialog project={created} onStay={() => setCreated(null)} /> : null}
    </>
  );
}

/** Seconds before the "Project created" dialog opens the new project on its own. */
const SETUP_REDIRECT_SECONDS = 3;

/**
 * Centred acknowledgement shown after "Create project". It counts down and then opens the new
 * project's setup page (`/projects/<id>?setup=1`), where the first survey and its questions are added.
 * "Set up project now" goes straight away; "Stay here" (or Escape) closes it and keeps the list.
 */
function ProjectCreatedDialog({ project, onStay }: { project: { id: string; name: string }; onStay: () => void }) {
  const router = useRouter();
  const titleId = useId();
  const bodyId = useId();
  const goBtn = useRef<HTMLButtonElement>(null);
  const [left, setLeft] = useState(SETUP_REDIRECT_SECONDS);
  const href = `/projects/${project.id}?setup=1`;

  useEffect(() => {
    goBtn.current?.focus();
  }, []);
  useEffect(() => {
    if (left <= 0) {
      router.push(href);
      return;
    }
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [left, href, router]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onStay();
    }
    // Two buttons only: keep Tab inside the dialog.
    if (e.key === 'Tab') {
      const btns = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button'));
      const i = btns.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length]?.focus();
    }
  };

  return (
    <div className="nx-modal-backdrop nx-confirm-backdrop">
      <div
        className="nx-modal nx-confirm nx-project-created panel stack"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        data-testid="project-created-dialog"
        onKeyDown={onKeyDown}
      >
        <div className="nx-confirm-head">
          <span className="nx-confirm-icon nx-success-icon" aria-hidden="true">
            <CheckCircle2 size={22} />
          </span>
          <h2 id={titleId}>Project created</h2>
        </div>
        <div id={bodyId} className="nx-confirm-body">
          <p style={{ margin: 0 }}>
            <strong>{project.name}</strong> is ready. Next, add a survey and its questions.
          </p>
          <p className="muted small" style={{ margin: '8px 0 0' }} aria-live="polite">
            Opening project setup in {Math.max(left, 0)}s…
          </p>
        </div>
        <div className="nx-confirm-actions">
          <button type="button" onClick={onStay}>
            Stay here
          </button>
          <button ref={goBtn} type="button" className="primary" onClick={() => router.push(href)}>
            Set up project now
          </button>
        </div>
      </div>
    </div>
  );
}
