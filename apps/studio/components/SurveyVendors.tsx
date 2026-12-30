'use client';
/**
 * Issue #144: no survey folders. Every survey has its own vendors, redirect end links and tracking, so what
 * used to sit on the project page (client, category, sample vendors, redirect defaults, member access) is the
 * survey's "Vendors & redirects" tab. The project record behind the survey still holds them (ADR 0056).
 */
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ErrorNote } from '@/components/Shell';
import { VENDOR_STATUS, VendorEditor, emptyVendor, type Vendor, type VendorDraft, type VendorStatus } from '@/components/VendorEditor';
import { LayerEditor, emptyLayer, type Layer } from '@/components/RedirectRules';
import { ProjectAccess } from '@/components/ProjectAccess';
import { SurveyCountries } from '@/components/SurveyCountries';
import { useMe } from '@/lib/useMe';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { InfoTip } from '@/components/neon/InfoTip';
import { PROJECT_CATEGORIES } from '@/lib/categories';
import { isClientKind, isVendorKind, type Company } from '@/lib/companies';
import { VendorLinkPair, useSurveyLinks } from '@/components/SurveyShare';
import { cleanMap } from '@/components/RedirectRules';
import { VENDOR_REQUIRED_LINKS, vendorCompanyGaps } from '@zapx/survey-schema';

interface ProjectInfo {
  id: string;
  client: string | null;
  clientId?: string | null;
  category?: string | null;
  surveys: Array<{ id: string; name: string }>;
}

export function SurveyVendors({
  projectId,
  surveyId,
  published = false,
  readOnly: readOnlyProp,
}: {
  projectId: string;
  surveyId: string;
  published?: boolean;
  /** ADR 0072: without Edit of Vendors & distribution the tab is read only. */
  readOnly?: boolean;
}) {
  const confirm = useConfirm();
  const me = useMe();
  const readOnly = readOnlyProp ?? me?.role === 'VIEWER';
  const [project, setProject] = useState<ProjectInfo | null>(null);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [editing, setEditing] = useState<VendorDraft | null>(null);
  const [defaults, setDefaults] = useState<Layer | null>(null);
  const [showDefaults, setShowDefaults] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [vendorPick, setVendorPick] = useState('');
  const [adding, setAdding] = useState(false);
  /** The vendor whose unique survey link is shown (set right after adding one, or by its Link button). */
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const surveyLinks = useSurveyLinks(surveyId);

  const load = useCallback(async () => {
    try {
      setProject(await api<ProjectInfo>(`/projects/${projectId}`));
      setVendors(await api<Vendor[]>(`/projects/${projectId}/vendors`));
      const d = { ...emptyLayer(), ...(await api<Layer>(`/projects/${projectId}/redirect-defaults`)) };
      setDefaults(d);
      // No default links yet: show the editor straight away so every survey gets its own.
      if (!Object.keys(d.urls).length) setShowDefaults(true);
    } catch (e) {
      setError(e);
    }
  }, [projectId]);
  useEffect(() => {
    void load();
    void api<Company[]>('/companies').then(setCompanies, () => setCompanies([]));
  }, [load]);
  const clientList = companies.filter((c) => isClientKind(c.kind));
  const vendorList = companies.filter((c) => isVendorKind(c.kind));
  // Kunal 2026-12-30: vendor details are collected once, when the vendor is registered on the Companies
  // page. Only complete vendors that this survey does not have yet are offered; incomplete ones are named
  // below the picker with a link to finish them.
  const onSurvey = new Set(vendors.map((v) => v.companyId).filter(Boolean));
  const notAdded = vendorList.filter((c) => !onSurvey.has(c.id) && !vendors.some((v) => v.code === c.code));
  const addable = notAdded.filter((c) => vendorCompanyGaps(c).length === 0);
  const incomplete = notAdded.filter((c) => vendorCompanyGaps(c).length > 0);
  const picked = vendorList.find((x) => x.id === vendorPick) ?? null;
  // Surveys made before folders were removed can share their vendors with other surveys.
  const shared = (project?.surveys ?? []).filter((s) => s.id !== surveyId);

  /**
   * Built-in presets open the vendor editor. A vendor from the Companies page is added as registered there
   * (its details are shown, not typed again), and its unique survey link is shown straight away.
   */
  const addVendor = async () => {
    if (vendorPick === 'preset:sampledge') setEditing({ ...emptyVendor(), name: 'Sampledge', code: 'SE', ...presetSampledge() });
    else if (vendorPick === 'preset:samptrek') setEditing({ ...emptyVendor(), name: 'SampTrek', code: 'PX', integration: 'PROJEXA' });
    else {
      const c = picked;
      if (!c || vendorCompanyGaps(c).length) return;
      setAdding(true);
      try {
        const created = await api<Vendor>(`/projects/${projectId}/vendors`, {
          body: {
            name: c.name,
            code: c.code ?? '',
            staticUrls: cleanMap(c.staticUrls ?? {}),
            statusWords: cleanMap(c.statusWords ?? {}),
            uidParam: c.uidParam || 'uid',
            companyId: c.id,
          },
        });
        await load();
        await surveyLinks.reload();
        setLinkFor(created.id);
      } catch (e) {
        setError(e);
        return;
      } finally {
        setAdding(false);
      }
    }
    setVendorPick('');
  };

  /** Active / Hold / Closed (ADR 0067): Hold and Closed stop new sample from the vendor entering the survey. */
  const setStatus = async (v: Vendor, status: VendorStatus) => {
    if (status !== 'ACTIVE') {
      const ok = await confirm({
        title: `${VENDOR_STATUS[status].label} vendor ${v.name}?`,
        message: `${VENDOR_STATUS[status].hint} You can set it back to Active at any time.`,
        confirmLabel: `Set to ${VENDOR_STATUS[status].label}`,
        tone: status === 'CLOSED' ? 'danger' : 'default',
      });
      if (!ok) return;
    }
    try {
      const updated = await api<Vendor>(`/vendors/${v.id}/status`, { method: 'PUT', body: { status } });
      setVendors((list) => list.map((x) => (x.id === v.id ? { ...x, status: updated.status ?? status } : x)));
    } catch (e) {
      setError(e);
    }
  };

  const put = async <T,>(path: string, body: unknown) => {
    try {
      const r = await api<T>(`/projects/${projectId}/${path}`, { method: 'PUT', body });
      setProject((p) => (p ? { ...p, ...r } : p));
    } catch (err) {
      setError(err);
    }
  };

  if (!project) return <ErrorNote error={error} />;
  const typedOnly = project.client && !project.clientId;
  return (
    <div className="stack" data-testid="survey-vendors">
      <section className="panel row" style={{ gap: 16, flexWrap: 'wrap' }} aria-label="Client and category">
        {readOnly ? (
          <span>{project.client ? `Client: ${project.client}` : 'No client set'}</span>
        ) : (
          <label className="row" style={{ display: 'inline-flex', gap: 6 }}>
            Client:
            <select
              aria-label="Survey client"
              value={project.clientId ?? (typedOnly ? '__typed' : '')}
              onChange={(e) => e.target.value !== '__typed' && void put('client', { clientId: e.target.value || null })}
            >
              <option value="">No client</option>
              {typedOnly ? <option value="__typed">{project.client} (not in the list)</option> : null}
              {clientList.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Link className="small" href="/companies?kind=CLIENT&new=1">
              Add a client
            </Link>
          </label>
        )}
        <label className="row" style={{ display: 'inline-flex', gap: 6 }}>
          Category:
          <select
            aria-label="Survey category"
            value={project.category ?? ''}
            disabled={readOnly}
            onChange={(e) => void put('category', { category: e.target.value || null })}
          >
            <option value="">None</option>
            {PROJECT_CATEGORIES.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </section>
      {shared.length ? (
        <p className="muted small" data-testid="vendors-shared-note">
          This survey was made before survey folders were removed: its vendors and redirect links are shared with{' '}
          {shared.map((s, i) => (
            <span key={s.id}>
              {i ? ', ' : ''}
              <Link href={`/surveys/${s.id}?tab=vendors`}>{s.name}</Link>
            </span>
          ))}
          .
        </p>
      ) : null}

      <section className="panel stack">
        <div className="row">
          <h2 style={{ margin: 0 }}>
            Sample vendors
            <InfoTip k="section.vendors" />
          </h2>
          <div style={{ flex: 1 }} />
          {!readOnly ? (
            <span className="row" style={{ gap: 6 }} data-testid="add-vendor">
              <select aria-label="Vendor to add" value={vendorPick} onChange={(e) => setVendorPick(e.target.value)}>
                <option value="">Choose a vendor from your list…</option>
                {addable.length ? (
                  <optgroup label="Your vendors (Companies page)">
                    {addable.map((c) => (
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
              {picked ? null : (
                <button onClick={() => void addVendor()} disabled={!vendorPick}>
                  + Add vendor
                </button>
              )}
              <Link className="small" href="/companies?kind=VENDOR&new=1">
                New vendor on the Companies page
              </Link>
            </span>
          ) : null}
        </div>
        {picked && !readOnly ? (
          <VendorDetails company={picked} busy={adding} onAdd={() => void addVendor()} onCancel={() => setVendorPick('')} />
        ) : null}
        {incomplete.length && !readOnly ? (
          <p className="muted small" style={{ margin: 0 }} data-testid="vendors-incomplete">
            Not in the list until their details are complete on the Companies page:{' '}
            {incomplete.map((c, i) => (
              <span key={c.id}>
                {i ? ', ' : ''}
                <Link href={`/companies?edit=${c.id}`} title={`Missing: ${vendorCompanyGaps(c).join(', ')}`}>
                  {c.name}
                </Link>{' '}
                <span className="muted">(missing {vendorCompanyGaps(c).join(', ')})</span>
              </span>
            ))}
            .
          </p>
        ) : null}
        {vendors.length === 0 ? (
          <p className="muted">Add a vendor to send live traffic. Each vendor has its own redirects for this survey.</p>
        ) : null}
        {vendors.length ? (
          <p className="muted small" style={{ margin: 0 }}>
            Status: <strong>Active</strong> lets the vendor&apos;s sample in, <strong>Hold</strong> stops new respondents for now,{' '}
            <strong>Closed</strong> ends sampling from the vendor. On Hold or Closed, new respondents get the vendor&apos;s over quota end
            link (or a thank-you page); respondents already in the survey can finish.
          </p>
        ) : null}
        <table className="data">
          <tbody>
            {vendors.map((v) => (
              <tr key={v.id}>
                <td>
                  <strong>{v.name}</strong> <span className="mono muted">vid={v.code}</span>
                </td>
                <td data-testid={`vendor-status-${v.code}`}>
                  {readOnly ? (
                    <span className={`badge ${VENDOR_STATUS[v.status ?? 'ACTIVE'].tone}`}>{VENDOR_STATUS[v.status ?? 'ACTIVE'].label}</span>
                  ) : (
                    <span className="row" style={{ display: 'inline-flex', gap: 6 }}>
                      <span className={`badge ${VENDOR_STATUS[v.status ?? 'ACTIVE'].tone}`} aria-hidden="true">
                        ●
                      </span>
                      <select
                        aria-label={`Status of ${v.name}`}
                        title={VENDOR_STATUS[v.status ?? 'ACTIVE'].hint}
                        value={v.status ?? 'ACTIVE'}
                        onChange={(e) => void setStatus(v, e.target.value as VendorStatus)}
                      >
                        {(Object.keys(VENDOR_STATUS) as VendorStatus[]).map((k) => (
                          <option key={k} value={k}>
                            {VENDOR_STATUS[k].label}
                          </option>
                        ))}
                      </select>
                    </span>
                  )}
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
                  <button
                    className="link"
                    aria-expanded={linkFor === v.id}
                    aria-label={`Survey link for ${v.name}`}
                    onClick={() => {
                      setLinkFor(linkFor === v.id ? null : v.id);
                      void surveyLinks.reload();
                    }}
                  >
                    Survey link
                  </button>{' '}
                  <button className="link" onClick={() => setEditing(v)}>
                    Edit
                  </button>{' '}
                  {!readOnly ? (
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
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {linkFor ? (
          <VendorSurveyLink vendor={vendors.find((v) => v.id === linkFor)} links={surveyLinks.links} onClose={() => setLinkFor(null)} />
        ) : null}
      </section>

      <SurveyCountries
        surveyId={surveyId}
        projectId={projectId}
        vendors={vendors}
        vendorCompanies={vendorList}
        readOnly={readOnly}
        onEditVendor={setEditing}
        onVendorsChanged={load}
      />

      {/* Once the survey is published, end links come from each vendor's details entered on the Companies page
          (the vendor's own links, then its company's), so the survey's own redirect defaults are not shown. */}
      {published ? (
        <p className="muted small" data-testid="end-links-from-companies">
          End links for this published survey come from each vendor&apos;s details on the{' '}
          <Link href="/companies?kind=VENDOR">Companies page</Link>.
        </p>
      ) : (
        <section className="panel stack" data-testid="project-redirect-defaults">
          <div className="row">
            <h2 style={{ margin: 0 }}>
              Survey redirect defaults
              <InfoTip k="section.redirectDefaults" />
            </h2>
            <span className="muted small">
              This survey&apos;s own default end links: used for any status or word that neither the vendor nor its company (Companies page)
              sets.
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
                setDefaults(await api<Layer>(`/projects/${projectId}/redirect-defaults`, { method: 'PUT', body: l }));
              }}
            />
          ) : null}
        </section>
      )}
      <ProjectAccess projectId={projectId} isAdmin={me?.role === 'ADMIN'} />
      {editing ? (
        <VendorEditor
          projectId={projectId}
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
    </div>
  );
}

/** The chosen vendor's details as registered on the Companies page, read-only, with the Add button. */
function VendorDetails({
  company: c,
  busy,
  onAdd,
  onCancel,
}: {
  company: Company;
  busy: boolean;
  onAdd: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="panel stack" style={{ gap: 8 }} data-testid="vendor-details" aria-label={`Details of ${c.name}`}>
      <div className="row" style={{ gap: 8 }}>
        <strong>{c.name}</strong>
        <span className="mono muted">vid={c.code}</span>
        <div style={{ flex: 1 }} />
        <Link className="small" href={`/companies?edit=${c.id}`}>
          Change on the Companies page
        </Link>
      </div>
      <dl className="sc-vendor-details">
        <dt>Contact</dt>
        <dd>{c.contactName}</dd>
        <dt>Email</dt>
        <dd>{c.email}</dd>
        <dt>Phone</dt>
        <dd>{c.phone}</dd>
        <dt>Country</dt>
        <dd>{c.country}</dd>
        <dt>Respondent ID</dt>
        <dd className="mono">{c.uidParam || 'uid'}=</dd>
        {VENDOR_REQUIRED_LINKS.map(([s, label]) => (
          <span key={s} style={{ display: 'contents' }}>
            <dt>{label} end link</dt>
            <dd className="mono small" style={{ wordBreak: 'break-all' }}>
              {c.staticUrls?.[s]}
            </dd>
          </span>
        ))}
      </dl>
      <p className="muted small" style={{ margin: 0 }}>
        These details come from the vendor&apos;s registration. After adding, the vendor gets its own survey link.
      </p>
      <div className="row" style={{ gap: 6 }}>
        <button className="primary" onClick={onAdd} disabled={busy}>
          {busy ? 'Adding…' : `+ Add ${c.name} to this survey`}
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

/** A vendor's unique survey link (live + test), shown after adding it or from its row's Survey link button. */
function VendorSurveyLink({
  vendor,
  links,
  onClose,
}: {
  vendor: Vendor | undefined;
  links: ReturnType<typeof useSurveyLinks>['links'];
  onClose: () => void;
}) {
  if (!vendor) return null;
  const link = links?.live.find((l) => l.vendorId === vendor.id || l.code === vendor.code);
  return (
    <div className="panel stack" style={{ gap: 6 }} data-testid="vendor-survey-link" aria-label={`Unique survey link for ${vendor.name}`}>
      <div className="row">
        <strong>Unique survey link for {vendor.name}</strong>
        <div style={{ flex: 1 }} />
        <button className="link" onClick={onClose}>
          Close
        </button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Only this vendor gets this link: it carries the vendor&apos;s own ID (vid={vendor.code}), which no other vendor of the survey can
        use, and ends with the respondent ID the vendor fills in.
      </p>
      {link ? <VendorLinkPair link={link} /> : <p className="muted small">Loading the link…</p>}
    </div>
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
