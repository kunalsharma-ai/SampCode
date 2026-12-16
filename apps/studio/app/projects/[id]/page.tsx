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
import { PROJECT_STATUS_TABS, projectStatusLabel } from '@/components/neon/ProjectsSection';

interface Project {
  id: string;
  name: string;
  client: string | null;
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
  }, [load]);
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
            {project.client ? `Client: ${project.client}` : 'No client set'} ·{' '}
            <span className={`badge project-${project.status.toLowerCase()}`}>{projectStatusLabel(project.status)}</span>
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
                <button onClick={() => setEditing({ ...emptyVendor(), name: 'Sampledge', code: 'SE', ...presetSampledge() })}>
                  + Sampledge preset
                </button>
                <button onClick={() => setEditing(emptyVendor())}>+ Custom vendor</button>
                <button onClick={() => setEditing({ ...emptyVendor(), name: 'SampTrek', code: 'PX', integration: 'PROJEXA' })}>
                  + SampTrek
                </button>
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
