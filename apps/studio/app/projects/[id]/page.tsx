'use client';
import Link from 'next/link';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { ErrorNote, Shell } from '@/components/Shell';
import { VendorEditor, emptyVendor, type Vendor, type VendorDraft } from '@/components/VendorEditor';
import { LayerEditor, emptyLayer, type Layer } from '@/components/RedirectRules';
import { ProjectAccess } from '@/components/ProjectAccess';
import { useMe } from '@/lib/useMe';
import { PageHeader } from '@/components/neon/PageHeader';
import { FolderOpen } from 'lucide-react';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';
import { SurveyLinks } from '@/components/SurveyLinks';
import { PROJECT_CATEGORIES, PROJECT_STATUS_TABS, projectStatusLabel } from '@/components/neon/ProjectsSection';
import { isClientKind, isVendorKind, type Company } from '@/lib/companies';

interface Project {
  id: string;
  name: string;
  client: string | null;
  clientId?: string | null;
  /** B2B, B2C or HEALTHCARE (issue #133). */
  category?: string | null;
  status: string;
  statusSet: string | null;
  /** One of its surveys has been published: only then can the project be Live or on Hold. */
  published?: boolean;
  surveys: Array<{ id: string; name: string; status: string; updatedAt: string }>;
}

export default function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const confirm = useConfirm();
  const { id } = use(params);
  const me = useMe();
  const [project, setProject] = useState<Project | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [surveyName, setSurveyName] = useState('');
  const [editing, setEditing] = useState<VendorDraft | null>(null);
  const [defaults, setDefaults] = useState<Layer | null>(null);
  const [showDefaults, setShowDefaults] = useState(false);
  const [error, setError] = useState<unknown>(null);
  /** The organization's company list (Companies page): clients and vendors are picked from it. */
  const [companies, setCompanies] = useState<Company[]>([]);
  const [vendorPick, setVendorPick] = useState('');
  // Arrived from "Project created" (?setup=1): point at the first step, adding a survey.
  const [setup, setSetup] = useState(false);
  const surveyInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setProject(await api<Project>(`/projects/${id}`));
      setVendors(await api<Vendor[]>(`/projects/${id}/vendors`));
      const d = { ...emptyLayer(), ...(await api<Layer>(`/projects/${id}/redirect-defaults`)) };
      setDefaults(d);
      // No default links yet: show the editor straight away so every project gets its own.
      if (!Object.keys(d.urls).length) setShowDefaults(true);
    } catch (e) {
      setError(e);
    }
  }, [id]);
  useEffect(() => {
    void load();
    void api<Company[]>('/companies').then(setCompanies, () => setCompanies([]));
  }, [load]);
  const clientList = companies.filter((c) => isClientKind(c.kind));
  const vendorList = companies.filter((c) => isVendorKind(c.kind));

  /** Opens the vendor editor filled from the chosen list entry (its links are copied and can be changed for this project). */
  const addVendor = () => {
    if (vendorPick === 'preset:sampledge') setEditing({ ...emptyVendor(), name: 'Sampledge', code: 'SE', ...presetSampledge() });
    else if (vendorPick === 'preset:samptrek') setEditing({ ...emptyVendor(), name: 'SampTrek', code: 'PX', integration: 'PROJEXA' });
    else {
      const c = vendorList.find((x) => x.id === vendorPick);
      if (!c) return;
      setEditing({
        ...emptyVendor(),
        name: c.name,
        code: c.code ?? '',
        staticUrls: c.staticUrls ?? {},
        statusWords: c.statusWords ?? {},
        uidParam: c.uidParam || 'uid',
        companyId: c.id,
      });
    }
    setVendorPick('');
  };
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('setup') === '1') setSetup(true);
  }, []);
  const hasProject = !!project;
  useEffect(() => {
    if (!setup || !hasProject) return;
    surveyInput.current?.scrollIntoView({ block: 'center' });
    surveyInput.current?.focus();
  }, [setup, hasProject]);

  const createSurvey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const s = await api<{ id: string }>(`/projects/${id}/surveys`, { body: { name: surveyName } });
      window.location.href = `/surveys/${s.id}`;
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Shell crumbs={<Link href="/">Dashboard</Link>}>
      {!project ? (
        <ErrorNote error={error} />
      ) : (
        <>
          <PageHeader
            icon={FolderOpen}
            eyebrow="Project"
            title={project.name}
            help="page.project"
            actions={
              <label className="field nx-project-status">
                Project status
                <select
                  value={project.statusSet ?? ''}
                  disabled={me?.role === 'VIEWER'}
                  onChange={async (e) => {
                    const next = e.target.value || null;
                    const nextLabel = next ? projectStatusLabel(next) : `Automatic (worked out from the surveys)`;
                    if (
                      !(await confirm({
                        title: `Change project status to ${nextLabel}?`,
                        message: `The project is ${projectStatusLabel(project.status)} now. Everyone in your team sees the new status on the dashboard and project list.`,
                        confirmLabel: 'Change status',
                      }))
                    )
                      return;
                    try {
                      setProject(await api<Project>(`/projects/${id}/status`, { method: 'PUT', body: { status: next } }));
                    } catch (err) {
                      setError(err);
                    }
                  }}
                >
                  <option value="">Automatic ({projectStatusLabel(project.status)})</option>
                  {PROJECT_STATUS_TABS.filter(([k]) => k !== 'ALL').map(([k, label]) => {
                    // Live and Hold only once a survey is published (Kunal, 2026-12-16).
                    const needsPublish = (k === 'RUNNING' || k === 'PAUSED') && !project.published;
                    return (
                      <option key={k} value={k} disabled={needsPublish}>
                        {needsPublish ? `${label} (after a survey is published)` : label}
                      </option>
                    );
                  })}
                </select>
              </label>
            }
          >
            <ClientPicker
              project={project}
              clients={clientList}
              readOnly={me?.role === 'VIEWER'}
              onChange={async (clientId) => {
                try {
                  const r = await api<{ client: string | null; clientId: string | null }>(`/projects/${id}/client`, {
                    method: 'PUT',
                    body: { clientId },
                  });
                  setProject((p) => (p ? { ...p, ...r } : p));
                } catch (err) {
                  setError(err);
                }
              }}
            />{' '}
            ·{' '}
            <label className="row" style={{ display: 'inline-flex', gap: 6 }}>
              Category:
              <select
                aria-label="Project category"
                value={project.category ?? ''}
                disabled={me?.role === 'VIEWER'}
                onChange={async (e) => {
                  try {
                    const r = await api<{ category: string | null }>(`/projects/${id}/category`, {
                      method: 'PUT',
                      body: { category: e.target.value || null },
                    });
                    setProject((p) => (p ? { ...p, category: r.category } : p));
                  } catch (err) {
                    setError(err);
                  }
                }}
              >
                <option value="">None</option>
                {PROJECT_CATEGORIES.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>{' '}
            · <span className={`badge project-${project.status.toLowerCase()}`}>{projectStatusLabel(project.status)}</span>
          </PageHeader>
          {setup && project.surveys.length === 0 ? (
            <section className="panel stack nx-setup-next" style={{ marginTop: 16 }} data-testid="project-setup-next" role="status">
              <h2 style={{ margin: 0 }}>Next step: add your first survey</h2>
              <p className="muted" style={{ margin: 0 }}>
                Type a survey name under <strong>Surveys</strong> and click <strong>Create survey</strong>. The survey builder opens so you
                can add questions. Vendors and redirect links can be added below at any time.
              </p>
            </section>
          ) : null}
          {project.surveys.length ? (
            <section className="panel stack" style={{ marginTop: 16 }} data-testid="project-links">
              <h2 style={{ margin: 0 }}>
                Survey links
                <InfoTip k="section.projectLinks" />
              </h2>
              {project.surveys.map((s) => (
                <details key={s.id} className="project-links-survey" open={project.surveys.length <= 3}>
                  <summary>
                    <strong>{s.name}</strong> <span className={`badge ${s.status.toLowerCase()}`}>{s.status.toLowerCase()}</span>
                  </summary>
                  <SurveyLinks surveyId={s.id} projectId={id} canEdit={!!me && me.role !== 'VIEWER'} />
                </details>
              ))}
            </section>
          ) : null}
          <div className="grid2" style={{ marginTop: 16 }}>
            <section className="panel stack">
              <h2>
                Surveys
                <InfoTip k="section.projectSurveys" />
              </h2>
              {project.surveys.length === 0 ? <p className="muted">No surveys yet.</p> : null}
              <table className="data">
                <tbody>
                  {project.surveys.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <Link href={`/surveys/${s.id}`}>{s.name}</Link>
                      </td>
                      <td>
                        <span className={`badge ${s.status.toLowerCase()}`}>{s.status.toLowerCase()}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <form className="row" onSubmit={createSurvey}>
                <input
                  ref={surveyInput}
                  required
                  placeholder="New survey name"
                  value={surveyName}
                  onChange={(e) => setSurveyName(e.target.value)}
                />
                <button className="primary">Create survey</button>
              </form>
            </section>

            <section className="panel stack">
              <div className="row">
                <h2 style={{ margin: 0 }}>
                  Sample vendors
                  <InfoTip k="section.vendors" />
                </h2>
                <div style={{ flex: 1 }} />
                {me?.role !== 'VIEWER' ? (
                  <span className="row" style={{ gap: 6 }} data-testid="add-vendor">
                    <select aria-label="Vendor to add" value={vendorPick} onChange={(e) => setVendorPick(e.target.value)}>
                      <option value="">Choose a vendor from your list…</option>
                      {vendorList.length ? (
                        <optgroup label="Your vendors (Companies page)">
                          {vendorList.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} (vid={c.code})
                            </option>
                          ))}
                        </optgroup>
                      ) : null}
                      <optgroup label="Built in">
                        <option value="preset:sampledge">Sampledge (preset links)</option>
                        <option value="preset:samptrek">SampTrek (integration)</option>
                      </optgroup>
                    </select>
                    <button onClick={addVendor} disabled={!vendorPick}>
                      + Add vendor
                    </button>
                    <Link className="small" href="/companies?kind=VENDOR&new=1">
                      New vendor on the Companies page
                    </Link>
                  </span>
                ) : null}
              </div>
              {vendors.length === 0 ? <p className="muted">Add a vendor to send live traffic. Each vendor has its own redirects.</p> : null}
              <table className="data">
                <tbody>
                  {vendors.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.name}</strong> <span className="mono muted">vid={v.code}</span>
                      </td>
                      <td>
                        {v.integration === 'PROJEXA' ? (
                          <span className="badge">SampTrek</span>
                        ) : v.integration === 'SAMPLEON' ? (
                          <span className="badge">SampAudience</span>
                        ) : (
                          <span className="badge">{v.redirectMode.toLowerCase()}</span>
                        )}
                        {v.requireSignedEntry ? <span className="badge good"> signed entry</span> : null}
                        {v.callbackUrl ? <span className="badge"> callbacks</span> : null}
                      </td>
                      <td>
                        <button className="link" onClick={() => setEditing(v)}>
                          Edit
                        </button>{' '}
                        <button
                          className="link"
                          onClick={async () => {
                            if (
                              !(await confirm({
                                title: `Delete vendor ${v.name}?`,
                                message: 'Its links stop working; its history is kept.',
                                confirmLabel: 'Delete',
                                tone: 'danger',
                              }))
                            )
                              return;
                            try {
                              await api(`/vendors/${v.id}`, { method: 'DELETE' });
                              if (editing?.id === v.id) setEditing(null);
                              await load();
                            } catch (e) {
                              setError(e);
                            }
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
          <section className="panel stack" style={{ marginTop: 16 }} data-testid="project-redirect-defaults">
            <div className="row">
              <h2 style={{ margin: 0 }}>
                Project redirect defaults
                <InfoTip k="section.redirectDefaults" />
              </h2>
              <span className="muted small">
                This project&apos;s own default redirect links: used by every vendor of the project for any status or word it leaves empty.
                {defaults && Object.keys(defaults.urls).length ? ` ${Object.keys(defaults.urls).length} link(s) set.` : ' None set yet.'}
              </span>
              <div style={{ flex: 1 }} />
              <button onClick={() => setShowDefaults(!showDefaults)} aria-expanded={showDefaults}>
                {showDefaults ? 'Hide' : 'Edit defaults'}
              </button>
            </div>
            {showDefaults && defaults ? (
              <LayerEditor
                scope="project"
                initial={defaults}
                onSave={async (l) => {
                  setDefaults(await api<Layer>(`/projects/${id}/redirect-defaults`, { method: 'PUT', body: l }));
                }}
              />
            ) : null}
          </section>
          <ProjectAccess projectId={id} isAdmin={me?.role === 'ADMIN'} />
          {editing ? (
            <VendorEditor
              projectId={id}
              key={editing.id ?? 'new'}
              vendor={editing}
              onClose={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await load();
              }}
            />
          ) : null}
          <ErrorNote error={error} />
        </>
      )}
    </Shell>
  );
}

function presetSampledge(): Partial<VendorDraft> {
  const url = 'https://platform.sampledge.com/response/status?status=[STATUS]&uid=[UID]';
  return {
    redirectMode: 'STATIC',
    staticUrls: { complete: url, terminate: url, quota_full: url, security_reject: url },
    statusWords: {
      complete: 'complete',
      terminate: 'terminate',
      quota_full: 'overquota',
      security_reject: 'security',
      quality_fail: 'terminate',
      duplicate: 'security',
      partial: 'terminate',
      technical_error: 'terminate',
    },
  };
}

/** The project's client, chosen from the organization's client list (Companies page). */
function ClientPicker({
  project,
  clients,
  readOnly,
  onChange,
}: {
  project: Project;
  clients: Company[];
  readOnly: boolean;
  onChange: (clientId: string | null) => void;
}) {
  if (readOnly) return <span>{project.client ? `Client: ${project.client}` : 'No client set'}</span>;
  // An older project may have a typed client name that is not in the list: keep showing it.
  const typedOnly = project.client && !project.clientId;
  return (
    <label className="row" style={{ display: 'inline-flex', gap: 6 }}>
      Client:
      <select
        aria-label="Project client"
        value={project.clientId ?? (typedOnly ? '__typed' : '')}
        onChange={(e) => e.target.value !== '__typed' && onChange(e.target.value || null)}
      >
        <option value="">No client</option>
        {typedOnly ? <option value="__typed">{project.client} (not in the list)</option> : null}
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Link className="small" href="/companies?kind=CLIENT&new=1">
        Add a client
      </Link>
    </label>
  );
}
