'use client';
import Link from 'next/link';
/**
 * Companies (2026-12-16): the organization's own list of clients (with their details) and vendors
 * (with their redirect end links). Projects choose their client from this list, and vendors are
 * added to projects from it, so details and links are typed once.
 * Issue #134: one list instead of two tabs. Each company is ticked as client, vendor or both and shows
 * its type as tags; ticking Vendor asks for the redirect end links. Every field is checked before saving.
 * Issue #135: clients carry the default survey title and footer of their new surveys.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Briefcase, Building2, Check, LayoutList, Mail, MapPin, Phone, Search, Table2, UserRound, Users } from 'lucide-react';
import { useViewChoice } from '@/lib/viewChoice';
import { useTable } from '@/lib/useTable';
import { NoMatchRow, SortTh, TableToolbar } from '@/components/table/TableTools';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { canDo } from '@/lib/permissions';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { InfoTip } from '@/components/neon/InfoTip';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { STATUSES, StatusTable, cleanMap } from '@/components/RedirectRules';
import { isClientKind, isVendorKind, type Company, type CompanyKind, type CompanyPeople } from '@/lib/companies';
import { CompanySecurity } from '@/components/CompanySecurity';
import {
  COMPANY_FORM_REQUIRED_FIELDS,
  CONTACT_LIMITS,
  checkCompanyContact,
  LOGO_MAX_BYTES,
  checkPhone,
  checkRedirectUrl,
  checkUidParam,
  checkVendorCode,
  countryOptions,
  findCountry,
  VENDOR_REQUIRED_LINKS,
  vendorCompanyGaps,
  type ContactField,
} from '@zapx/survey-schema';

type Draft = Omit<Company, 'id'> & { id?: string };
type Filter = 'ALL' | 'CLIENT' | 'VENDOR';

const empty = (kind: CompanyKind): Draft => ({
  kind,
  name: '',
  code: '',
  contactName: '',
  projectManager: '',
  salesPersonId: null,
  email: '',
  phone: '',
  website: '',
  address: '',
  country: '',
  notes: '',
  logo: null,
  staticUrls: {},
  statusWords: {},
  uidParam: 'uid',
});

const kindOf = (client: boolean, vendor: boolean): CompanyKind | null =>
  client && vendor ? 'BOTH' : client ? 'CLIENT' : vendor ? 'VENDOR' : null;

/** The type tags at the end of each row. */
function KindTags({ kind }: { kind: CompanyKind }) {
  return (
    <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }} data-testid="company-kind">
      {isClientKind(kind) ? <span className="badge sc-tag-client">Client</span> : null}
      {isVendorKind(kind) ? <span className="badge sc-tag-vendor">Vendor</span> : null}
    </span>
  );
}

/** Concept A (Kunal 2026-12-31): a numbered, plain-words heading for each part of the company form. */
function FormStep({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="au-fstep">
      <span className="au-fstep-n" aria-hidden="true">
        {n}
      </span>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
    </div>
  );
}

export default function CompaniesPage() {
  const me = useMe();
  // ADR 0072: Edit and Delete of the Companies option on Users & permissions.
  const canEdit = canDo(me, 'companies', 'edit');
  const canDelete = canDo(me, 'companies', 'delete');
  const confirm = useConfirm();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [list, setList] = useState<Company[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Kunal 2027-01-01 ("build all three"): roster on the left + big profile on the right; the old table stays as a view.
  const [view, setView] = useViewChoice('companies', me?.id, ['profiles', 'table'] as const, 'profiles');
  const [pick, setPick] = useState<string | null>(null);
  const [find, setFind] = useState('');

  const load = useCallback(async () => {
    try {
      setList(await api<Company[]>('/companies'));
    } catch (e) {
      setError(e);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    // Deep link from the project page: /companies?kind=VENDOR&new=1 opens a new company ticked as vendor.
    const q = new URLSearchParams(window.location.search);
    const k = q.get('kind');
    if (q.get('new') === '1') setEditing(empty(k === 'VENDOR' ? 'VENDOR' : 'CLIENT'));
  }, []);
  // Deep link from a survey's vendor list: /companies?edit=<id> opens that company to complete its details.
  const [editId, setEditId] = useState<string | null>(null);
  useEffect(() => setEditId(new URLSearchParams(window.location.search).get('edit')), []);
  useEffect(() => {
    if (!editId || !list) return;
    const c = list.find((x) => x.id === editId);
    if (c) setEditing(c);
    setEditId(null);
  }, [editId, list]);

  const count = (f: Filter) =>
    (list ?? []).filter((c) => f === 'ALL' || (f === 'CLIENT' ? isClientKind(c.kind) : isVendorKind(c.kind))).length;
  const shown = (list ?? []).filter((c) => filter === 'ALL' || (filter === 'CLIENT' ? isClientKind(c.kind) : isVendorKind(c.kind)));
  const needle = find.trim().toLowerCase();
  const roster = needle
    ? shown.filter((c) => [c.name, c.contactName, c.email, c.country, c.code].some((v) => v?.toLowerCase().includes(needle)))
    : shown;
  const selected = roster.find((c) => c.id === pick) ?? roster[0] ?? null;
  // Kunal 2027-01-01: the table view sorts by any column, searches and filters (rows already loaded, no server work).
  const table = useTable(shown, {
    columns: [
      { key: 'name', sort: (c) => c.name },
      { key: 'contact', sort: (c) => c.contactName },
      { key: 'email', sort: (c) => c.email },
      { key: 'phone', sort: (c) => c.phone },
      { key: 'country', sort: (c) => c.country },
      { key: 'code', sort: (c) => (isVendorKind(c.kind) ? c.code : null) },
      { key: 'links', sort: (c) => (isVendorKind(c.kind) ? Object.keys(c.staticUrls ?? {}).length : null) },
      { key: 'type', sort: (c) => c.kind },
    ],
    search: (c) => [c.name, c.contactName, c.email, c.phone, c.country, c.code],
    filters: [
      { key: 'country', label: 'Countries', value: (c) => c.country },
      {
        key: 'complete',
        label: 'Vendor details',
        value: (c) => (isVendorKind(c.kind) ? (vendorCompanyGaps(c).length ? 'incomplete' : 'complete') : null),
        options: [
          ['complete', 'Complete vendors'],
          ['incomplete', 'Incomplete vendors'],
        ],
      },
    ],
    initialSort: { key: 'name', dir: 'asc' },
  });

  const remove = async (c: Company) => {
    if (
      !(await confirm({
        title: `Remove ${c.name} from the list?`,
        message: 'Projects and vendors already made from it keep their details.',
        confirmLabel: 'Remove',
        tone: 'danger',
      }))
    )
      return;
    try {
      await api(`/companies/${c.id}`, { method: 'DELETE' });
      setNotice(`Removed ${c.name}.`);
      await load();
    } catch (e) {
      setError(e);
    }
  };

  const FILTERS: Array<[Filter, string]> = [
    ['ALL', 'All'],
    ['CLIENT', 'Clients'],
    ['VENDOR', 'Vendors'],
  ];

  return (
    <Shell>
      {/* Kunal 2026-12-30: slim one-row header with "+ Add company" on its right. Kunal 2026-12-28: the button is
          hidden while the editor is open, so nobody leaves unsaved changes by starting a new company. */}
      <PageHeader
        icon={Building2}
        title="Companies"
        help="page.companies"
        actions={
          canEdit && !editing ? (
            <button className="primary" onClick={() => setEditing(empty(filter === 'VENDOR' ? 'VENDOR' : 'CLIENT'))}>
              + Add company
            </button>
          ) : null
        }
      >
        Your clients and sample vendors in one list. Projects pick their client here, and vendors are added to projects from this list with
        their redirect end links.
      </PageHeader>
      <ErrorNote error={error} />
      {notice ? (
        <p className="ok-text" role="status">
          {notice}
        </p>
      ) : null}
      <div className="row sc-co-bar">
        <div className="segmented" role="radiogroup" aria-label="Show">
          {FILTERS.map(([f, label]) => (
            <button key={f} role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>
              {label}
              {list ? ` (${count(f)})` : ''}
            </button>
          ))}
        </div>
        {view === 'profiles' ? (
          <label className="sc-co-find">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Find a company"
              aria-label="Find a company"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
          </label>
        ) : null}
        <div className="segmented sc-co-view" role="radiogroup" aria-label="Layout">
          <button
            role="radio"
            aria-checked={view === 'profiles'}
            onClick={() => setView('profiles')}
            title="Company list with a big profile"
          >
            <LayoutList size={15} aria-hidden="true" /> Profiles
          </button>
          <button role="radio" aria-checked={view === 'table'} onClick={() => setView('table')} title="Every company in one table">
            <Table2 size={15} aria-hidden="true" /> Table
          </button>
        </div>
      </div>

      {view === 'table' ? (
        <>
          {editing ? (
            <CompanyEditor
              key={editing.id ?? `new-${editing.kind}`}
              initial={editing}
              onCancel={() => setEditing(null)}
              onSaved={async (c) => {
                setEditing(null);
                setPick(c.id);
                setNotice(`Saved ${c.name}.`);
                await load();
              }}
            />
          ) : null}
          {/* ADR 0075: a saved vendor company's own security checks, saved on their own. */}
          {editing?.id && isVendorKind(editing.kind) ? (
            <CompanySecurity companyId={editing.id} name={editing.name || 'this vendor'} />
          ) : null}

          <section className="panel stack" aria-label="Companies" data-testid="companies-list">
            {list === null ? (
              <p className="muted">Loading…</p>
            ) : shown.length === 0 ? (
              <p className="muted">
                No {filter === 'ALL' ? 'companies' : filter === 'CLIENT' ? 'clients' : 'vendors'} yet.
                {canEdit ? ' Press “+ Add company” to add the first one.' : ''}
              </p>
            ) : (
              <>
                <TableToolbar t={table} label="companies" placeholder="Search name, contact, email, vendor ID" />
                <div className="sc-table-scroll">
                  <table className="data">
                    <thead>
                      <tr>
                        <SortTh t={table} k="name">
                          Name
                        </SortTh>
                        <SortTh t={table} k="contact">
                          Contact
                        </SortTh>
                        <SortTh t={table} k="email">
                          Email
                        </SortTh>
                        <SortTh t={table} k="phone">
                          Phone
                        </SortTh>
                        <SortTh t={table} k="country">
                          Country
                        </SortTh>
                        <SortTh t={table} k="code">
                          Vendor ID
                        </SortTh>
                        <SortTh t={table} k="links">
                          Redirect end links
                        </SortTh>
                        <SortTh t={table} k="type">
                          Type
                        </SortTh>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      <NoMatchRow t={table} colSpan={9} />
                      {table.shown.map((c) => (
                        <tr key={c.id} data-testid={`company-${c.name}`}>
                          <td>
                            <span className="au-company-name">
                              {c.logo ? <img className="au-company-logo-sm" src={c.logo} alt="" /> : null}
                              <Link
                                href={`/companies/${c.id}`}
                                className="au-company-link"
                                data-testid={`company-open-${c.name}`}
                                title={`Open ${c.name}'s dashboard`}
                              >
                                <strong>{c.name}</strong>
                              </Link>
                            </span>
                          </td>
                          <td>{c.contactName ?? '—'}</td>
                          <td>{c.email ?? '—'}</td>
                          <td>{c.phone ?? '—'}</td>
                          <td>{c.country ?? '—'}</td>
                          <td className="mono">{isVendorKind(c.kind) ? c.code : '—'}</td>
                          <td className="small">
                            {isVendorKind(c.kind) ? `${Object.keys(c.staticUrls ?? {}).length} of ${STATUSES.length} set` : '—'}
                            {isVendorKind(c.kind) ? <VendorCompleteness company={c} /> : null}
                          </td>
                          <td>
                            <KindTags kind={c.kind} />
                          </td>
                          <td>
                            {canEdit || canDelete ? (
                              <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                                {canEdit ? (
                                  <button className="link" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                                    Edit
                                  </button>
                                ) : null}
                                {canDelete ? (
                                  <button className="link danger" onClick={() => void remove(c)} aria-label={`Remove ${c.name}`}>
                                    Remove
                                  </button>
                                ) : null}
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      ) : (
        <section className="sc-co" aria-label="Companies" data-testid="companies-list">
          <nav className="sc-co-roster" aria-label="Company list">
            {list === null ? (
              <p className="muted">Loading…</p>
            ) : roster.length === 0 ? (
              needle ? (
                <p className="muted">No company matches “{find.trim()}”.</p>
              ) : (
                <p className="muted">
                  No {filter === 'ALL' ? 'companies' : filter === 'CLIENT' ? 'clients' : 'vendors'} yet.
                  {canEdit ? ' Press “+ Add company” to add the first one.' : ''}
                </p>
              )
            ) : (
              roster.map((c) => {
                const on = !editing && selected?.id === c.id;
                return (
                  <div key={c.id} className={`sc-co-item${on ? ' is-on' : ''}`} data-testid={`company-${c.name}`}>
                    <button
                      type="button"
                      className="sc-co-pick"
                      aria-pressed={on}
                      disabled={!!editing}
                      title={editing ? 'Save or cancel the company form first' : `Show ${c.name}`}
                      onClick={() => setPick(c.id)}
                    >
                      {c.logo ? (
                        <img className="au-company-logo-sm" src={c.logo} alt="" />
                      ) : (
                        <span className="sc-co-initial" aria-hidden="true">
                          {c.name.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="sc-co-who">
                        <strong>{c.name}</strong>
                        <small>{[c.contactName, c.country].filter(Boolean).join(' · ') || '—'}</small>
                      </span>
                    </button>
                    <KindTags kind={c.kind} />
                  </div>
                );
              })
            )}
          </nav>
          <div className="sc-co-stage">
            {editing ? (
              <CompanyEditor
                key={editing.id ?? `new-${editing.kind}`}
                initial={editing}
                onCancel={() => setEditing(null)}
                onSaved={async (c) => {
                  setEditing(null);
                  setPick(c.id);
                  setNotice(`Saved ${c.name}.`);
                  await load();
                }}
              />
            ) : null}
            {/* ADR 0075: a saved vendor company's own security checks, saved on their own. */}
            {editing?.id && isVendorKind(editing.kind) ? (
              <CompanySecurity companyId={editing.id} name={editing.name || 'this vendor'} />
            ) : null}

            {!editing && selected ? (
              <CompanyProfile
                key={selected.id}
                company={selected}
                canEdit={canEdit}
                canDelete={canDelete}
                onEdit={() => setEditing(selected)}
                onRemove={() => void remove(selected)}
              />
            ) : null}
          </div>
        </section>
      )}
    </Shell>
  );
}

interface ProfileLine {
  id: string;
  name: string;
  status: 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
  archived: boolean;
  target: number | null;
  responses: number;
  completes: number;
}
interface ProfileNumbers {
  asClient: ProfileLine[];
  asVendor: ProfileLine[];
}

/**
 * Kunal 2027-01-01 ("build all three"): the big profile on the right of the company list. Details come from the
 * list itself; survey numbers and the survey list come from the company dashboard endpoint and are left out when
 * it cannot be read (no made-up values).
 */
function CompanyProfile({
  company: c,
  canEdit,
  canDelete,
  onEdit,
  onRemove,
}: {
  company: Company;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const [nums, setNums] = useState<ProfileNumbers | null>(null);
  useEffect(() => {
    let live = true;
    api<ProfileNumbers>(`/dashboard/companies/${c.id}`).then(
      (d) => live && setNums(d),
      () => live && setNums(null),
    );
    return () => {
      live = false;
    };
  }, [c.id]);
  const lines = nums ? [...nums.asClient, ...nums.asVendor.filter((v) => !nums.asClient.some((x) => x.id === v.id))] : [];
  const sum = (k: 'responses' | 'completes') => lines.reduce((n, l) => n + l[k], 0);
  const vendor = isVendorKind(c.kind);
  const facts: Array<[React.ReactNode, string, React.ReactNode]> = [
    [<UserRound key="i" size={15} />, 'Contact', c.contactName || '—'],
    [<Mail key="i" size={15} />, 'Email', c.email || '—'],
    [<Phone key="i" size={15} />, 'Phone', c.phone || '—'],
    [<MapPin key="i" size={15} />, 'Country', c.country || '—'],
  ];
  if (vendor) {
    facts.push([<Briefcase key="i" size={15} />, 'Vendor ID', <span className="mono">{c.code || '—'}</span>]);
    facts.push([
      <Check key="i" size={15} />,
      'Redirect end links',
      <>
        {Object.keys(c.staticUrls ?? {}).length} of {STATUSES.length} set
        <VendorCompleteness company={c} />
      </>,
    ]);
  }
  return (
    <article className={`sc-co-profile kind-${c.kind.toLowerCase()}`} data-testid="company-profile" aria-label={c.name}>
      <header className="sc-co-hero">
        {c.logo ? (
          <img className="sc-co-logo" src={c.logo} alt="" />
        ) : (
          <span className="sc-co-logo sc-co-initial" aria-hidden="true">
            {c.name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="sc-co-title">
          <KindTags kind={c.kind} />
          <h2>{c.name}</h2>
        </div>
        <div className="sc-co-acts">
          <Link href={`/companies/${c.id}`} className="button" data-testid={`company-open-${c.name}`} title={`Open ${c.name}'s dashboard`}>
            Dashboard <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          {canEdit ? (
            <button className="primary" onClick={onEdit} aria-label={`Edit ${c.name}`}>
              Edit
            </button>
          ) : null}
          {canDelete ? (
            <button className="danger" onClick={onRemove} aria-label={`Remove ${c.name}`}>
              Remove
            </button>
          ) : null}
        </div>
      </header>
      {nums ? (
        <dl className="sc-co-nums" data-testid="company-profile-numbers">
          <div>
            <dt>Surveys</dt>
            <dd>{lines.length.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Live now</dt>
            <dd>{lines.filter((l) => l.status === 'LIVE').length.toLocaleString()}</dd>
          </div>
          <div>
            <dt>Responses</dt>
            <dd>{sum('responses').toLocaleString()}</dd>
          </div>
          <div>
            <dt>Completes</dt>
            <dd>{sum('completes').toLocaleString()}</dd>
          </div>
        </dl>
      ) : null}
      <dl className="sc-co-facts">
        {facts.map(([icon, label, value]) => (
          <div key={label}>
            <dt>
              <span aria-hidden="true">{icon}</span>
              {label}
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {lines.length ? (
        <div className="sc-co-surveys">
          <h3>Their surveys</h3>
          {lines.slice(0, 6).map((l) => {
            const p = l.target ? Math.min(100, Math.round((l.completes / l.target) * 100)) : null;
            return (
              <Link key={l.id} href={`/surveys/${l.id}`} className="sc-co-survey">
                <span className={`badge ${l.status.toLowerCase()}`}>{surveyStatusLabel(l.status)}</span>
                <strong>{l.name}</strong>
                <small>
                  {l.completes.toLocaleString()}
                  {l.target ? ` of ${l.target.toLocaleString()}` : ''} completes
                </small>
                {p != null ? (
                  <span className="sc-co-bar-line" aria-hidden="true">
                    <span style={{ width: `${p}%` }} />
                  </span>
                ) : null}
              </Link>
            );
          })}
          {lines.length > 6 ? (
            <Link href={`/companies/${c.id}`} className="sc-co-more">
              All {lines.length} surveys on the dashboard
            </Link>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/**
 * Kunal 2026-12-30: only vendors with complete details can be added to surveys. Vendors saved before the
 * rule (or through the API) show what they still lack.
 */
function VendorCompleteness({ company }: { company: Company }) {
  const gaps = vendorCompanyGaps(company);
  if (!gaps.length) return null;
  return (
    <>
      {' '}
      <span
        className="badge warn"
        title={`Not shown when adding vendors to surveys until completed. Missing: ${gaps.join(', ')}.`}
        data-testid="vendor-incomplete"
      >
        Incomplete
      </span>
    </>
  );
}

type ExtraField = 'kind' | 'code' | 'uidParam' | 'links';

function CompanyEditor({ initial, onCancel, onSaved }: { initial: Draft; onCancel: () => void; onSaved: (c: Company) => void }) {
  const [d, setD] = useState<Draft>(() => ({
    ...initial,
    code: initial.code ?? '',
    uidParam: initial.uidParam ?? 'uid',
    country: findCountry(initial.country)?.name ?? initial.country,
  }));
  const [client, setClient] = useState(isClientKind(initial.kind));
  const [vendor, setVendor] = useState(isVendorKind(initial.kind));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Errors show for a field once it was left, and for every field after a save attempt.
  const [touched, setTouched] = useState<Partial<Record<ContactField | ExtraField, boolean>>>({});
  const [tried, setTried] = useState(false);
  // ADR 0089: sales people (members marked on Users & permissions) and team names suggested for Project manager.
  const [people, setPeople] = useState<CompanyPeople | null>(null);
  useEffect(() => {
    if (!client || people) return;
    api<CompanyPeople>('/companies/people').then(setPeople, () => setPeople({ salesPeople: [], members: [] }));
  }, [client, people]);
  const required = COMPANY_FORM_REQUIRED_FIELDS;
  const kind = kindOf(client, vendor);
  const errors = useMemo(() => {
    const e: Partial<Record<ContactField | ExtraField, string>> = { ...checkCompanyContact(d, required) };
    if (!kind) e.kind = 'Tick Client, Vendor or both.';
    if (vendor) {
      const code = checkVendorCode(d.code);
      if (code) e.code = code;
      const uid = checkUidParam(d.uidParam);
      if (uid) e.uidParam = uid;
      const bad = STATUSES.filter(([s]) => checkRedirectUrl(d.staticUrls?.[s]));
      // Kunal 2026-12-30: a vendor is added to surveys with the details typed here, so the main end links are required.
      const missing = VENDOR_REQUIRED_LINKS.filter(([s]) => !d.staticUrls?.[s]?.trim());
      if (bad.length) e.links = `Fix these links (they must start with http:// or https://): ${bad.map(([, l]) => l).join(', ')}.`;
      else if (missing.length) e.links = `Enter the end links for: ${missing.map(([, l]) => l).join(', ')}.`;
    }
    return e;
  }, [d, required, kind, vendor]);
  const country = findCountry(d.country);
  const countries = useMemo(() => countryOptions(), []);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const shownError = (key: ContactField | ExtraField) => ((tried || touched[key]) && errors[key]) || null;
  const leave = (key: ContactField | ExtraField) => setTouched((t) => ({ ...t, [key]: true }));
  const label = (text: string, key?: ContactField) => (
    <span>
      {text}
      {!key || required.includes(key) ? (
        <span className="sc-required" aria-hidden="true">
          {' '}
          *
        </span>
      ) : null}
    </span>
  );
  const fieldError = (key: ContactField | ExtraField) => {
    const msg = shownError(key);
    return msg ? (
      <span className="sc-field-error" id={`company-${key}-error`} role="alert">
        {msg}
      </span>
    ) : null;
  };
  const inputProps = (key: ContactField | ExtraField, req = (required as readonly string[]).includes(key)) => ({
    id: `company-${key}-input`,
    'aria-required': req || undefined,
    'aria-invalid': shownError(key) ? true : undefined,
    'aria-describedby': shownError(key) ? `company-${key}-error` : undefined,
    onBlur: () => leave(key),
  });
  const ORDER: Array<ContactField | ExtraField> = [
    'kind',
    'name',
    'contactName',
    'email',
    'country',
    'phone',
    'website',
    'code',
    'uidParam',
    'links',
  ];
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0 || !kind) {
      // Take the person to the first field that needs fixing.
      const first = ORDER.find((k) => errors[k]);
      if (first === 'links') document.querySelector<HTMLInputElement>('[data-testid="company-links"] input')?.focus();
      else if (first) document.getElementById(`company-${first}-input`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { id, ...rest } = d;
      const phone = d.phone?.trim() ? checkPhone(d.phone, d.country) : null;
      const body = {
        ...rest,
        kind,
        phone: phone?.ok ? phone.value : d.phone,
        code: vendor ? d.code : null,
        projectManager: client ? d.projectManager : null,
        salesPersonId: client ? d.salesPersonId || null : null,
        uidParam: vendor ? d.uidParam : null,
        staticUrls: vendor ? cleanMap(d.staticUrls) : {},
        statusWords: vendor ? cleanMap(d.statusWords) : {},
      };
      const c = id ? await api<Company>(`/companies/${id}`, { method: 'PUT', body }) : await api<Company>('/companies', { body });
      onSaved(c);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel stack" aria-label={`${d.id ? 'Edit' : 'New'} company`} data-testid="company-editor">
      <h2>
        {d.id ? `Edit ${d.name || 'company'}` : 'New company'}
        <InfoTip k={vendor && !client ? 'section.companyVendor' : 'section.companyClient'} />
      </h2>
      <div className="au-company-layout">
        <div className="stack au-company-main">
          <FormStep n={1} title="What kind of company is this?">
            A <strong>client</strong> is a company you run surveys for. A <strong>vendor</strong> is a panel company that sends you
            respondents. Tick both if it is both.
          </FormStep>
          <fieldset className="sc-company-kind" aria-describedby={shownError('kind') ? 'company-kind-error' : undefined}>
            <legend>{label('This company is a')}</legend>
            <label className={`check au-kind-card${client ? ' is-on' : ''}`}>
              <input
                id="company-kind-input"
                type="checkbox"
                checked={client}
                onChange={(e) => {
                  setClient(e.target.checked);
                  leave('kind');
                }}
              />
              <span className="au-kind-icon tone-client" aria-hidden="true">
                <Briefcase size={20} />
              </span>
              <span className="au-kind-text">
                <strong>Client</strong>
                <span>You run surveys for them</span>
              </span>
            </label>
            <label className={`check au-kind-card${vendor ? ' is-on' : ''}`}>
              <input
                type="checkbox"
                checked={vendor}
                onChange={(e) => {
                  setVendor(e.target.checked);
                  leave('kind');
                }}
              />
              <span className="au-kind-icon tone-vendor" aria-hidden="true">
                <Users size={20} />
              </span>
              <span className="au-kind-text">
                <strong>Vendor</strong>
                <span>They send you respondents (needs end links)</span>
              </span>
            </label>
            {fieldError('kind')}
          </fieldset>
          <FormStep n={2} title="Name and who to talk to">
            The company&apos;s name and logo, and the person you deal with there. Pick the country first, then the phone code fills in by
            itself.
          </FormStep>
          <CompanyLogo logo={d.logo ?? null} name={d.name} onChange={(logo) => set({ logo })} />
          <div className="sc-company-grid">
            {/* ids on the inputs let a failed save focus the first wrong field */}
            <label className="field">
              {label('Company name', 'name')}
              <input
                value={d.name}
                maxLength={CONTACT_LIMITS.nameMax}
                autoComplete="organization"
                onChange={(e) => set({ name: e.target.value })}
                {...inputProps('name')}
              />
              {fieldError('name')}
            </label>
            <label className="field">
              {label('Contact person', 'contactName')}
              <input
                value={d.contactName ?? ''}
                maxLength={CONTACT_LIMITS.contactMax}
                autoComplete="off"
                placeholder="First and last name"
                onChange={(e) => set({ contactName: e.target.value })}
                {...inputProps('contactName')}
              />
              {fieldError('contactName')}
            </label>
            <label className="field">
              {label('Email', 'email')}
              <input
                type="email"
                value={d.email ?? ''}
                maxLength={CONTACT_LIMITS.emailMax}
                autoComplete="off"
                placeholder="name@company.com"
                onChange={(e) => set({ email: e.target.value })}
                {...inputProps('email')}
              />
              {fieldError('email')}
            </label>
            <label className="field">
              {label('Country', 'country')}
              <select
                value={country?.name ?? ''}
                onChange={(e) => {
                  set({ country: e.target.value });
                  leave('country');
                }}
                {...inputProps('country')}
              >
                <option value="">Choose a country…</option>
                {d.country && !country ? <option value={d.country}>{d.country} (not in the list)</option> : null}
                {countries.map((c) => (
                  <option key={c.code} value={c.name}>
                    {c.name} (+{c.dial})
                  </option>
                ))}
              </select>
              {fieldError('country')}
            </label>
            <label className="field">
              {label('Phone', 'phone')}
              <span className="sc-phone">
                <span className="sc-phone-code" aria-hidden="true">
                  {country ? `+${country.dial}` : '+…'}
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={d.phone ?? ''}
                  maxLength={24}
                  autoComplete="off"
                  placeholder={country ? 'Digits only' : 'Choose the country first'}
                  onChange={(e) => set({ phone: e.target.value.replace(/[^\d\s()+.-]/g, '') })}
                  {...inputProps('phone')}
                />
              </span>
              {fieldError('phone')}
            </label>
            <label className="field">
              Website
              <input
                value={d.website ?? ''}
                maxLength={CONTACT_LIMITS.websiteMax}
                placeholder="www.company.com"
                onChange={(e) => set({ website: e.target.value })}
                {...inputProps('website')}
              />
              {fieldError('website')}
            </label>
          </div>
          {client ? (
            <FormStep n={3} title="Your team for this client">
              Optional. Who runs this client&apos;s projects and who looks after them in sales. Reports can be filtered by both.
            </FormStep>
          ) : null}
          {client ? (
            <section className="stack" aria-label="Project manager and sales person" data-testid="company-client-team">
              <h3>
                Project manager and sales person
                <InfoTip
                  size={13}
                  entry={{
                    title: 'Project manager and sales person',
                    what: 'Who runs this client’s projects and which sales person looks after the client.',
                    how: [
                      'Type the project manager’s name (team members are suggested).',
                      'Pick the sales person from the members marked as sales person on Users & permissions.',
                    ],
                    where: 'Both become filters and columns in the Overall, Client, Conversion and Clicks reports.',
                  }}
                />
              </h3>
              <div className="sc-company-grid">
                <label className="field">
                  Project manager
                  <input
                    value={d.projectManager ?? ''}
                    maxLength={120}
                    autoComplete="off"
                    list="company-pm-names"
                    placeholder="First and last name"
                    onChange={(e) => set({ projectManager: e.target.value })}
                    data-testid="company-project-manager"
                  />
                  <datalist id="company-pm-names">
                    {(people?.members ?? []).map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </label>
                <label className="field">
                  Sales person
                  <select
                    value={d.salesPersonId ?? ''}
                    onChange={(e) => set({ salesPersonId: e.target.value || null })}
                    data-testid="company-sales-person"
                  >
                    <option value="">No sales person</option>
                    {d.salesPersonId && people && !people.salesPeople.some((p) => p.id === d.salesPersonId) ? (
                      <option value={d.salesPersonId}>Current sales person (no longer marked)</option>
                    ) : null}
                    {(people?.salesPeople ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  {people && people.salesPeople.length === 0 ? (
                    <span className="muted small">
                      No sales people yet. An admin marks members as sales person on Users &amp; permissions.
                    </span>
                  ) : null}
                </label>
              </div>
            </section>
          ) : null}
          <FormStep n={client ? 4 : 3} title="Anything else (optional)">
            An address and your own notes. Only your team sees them.
          </FormStep>
          <label className="field">
            Address
            <textarea
              rows={2}
              value={d.address ?? ''}
              maxLength={CONTACT_LIMITS.addressMax}
              onChange={(e) => set({ address: e.target.value })}
            />
            <span className="muted small">
              {(d.address ?? '').length}/{CONTACT_LIMITS.addressMax}
            </span>
          </label>
          <label className="field">
            Notes
            <textarea rows={2} value={d.notes ?? ''} maxLength={CONTACT_LIMITS.notesMax} onChange={(e) => set({ notes: e.target.value })} />
            <span className="muted small">
              {(d.notes ?? '').length}/{CONTACT_LIMITS.notesMax}
            </span>
          </label>
          {vendor ? (
            <FormStep n={client ? 5 : 4} title="Where respondents go back to the vendor">
              The vendor gives you these links. When someone finishes, is screened out or the quota is full, SampCode sends them back to the
              vendor with the right link, so the vendor knows what happened and can pay them. You fill this in once here, and it is copied
              to every survey you add the vendor to.
            </FormStep>
          ) : null}
          {vendor ? (
            <section className="stack" aria-label="Vendor redirects" data-testid="company-vendor">
              <h3>Vendor ID and redirect end links</h3>
              <div className="sc-company-grid">
                <label className="field">
                  {label('Vendor ID (on links as vid=…)')}
                  <input
                    className="mono"
                    value={d.code ?? ''}
                    maxLength={40}
                    onChange={(e) => set({ code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '') })}
                    {...inputProps('code', true)}
                  />
                  {fieldError('code')}
                </label>
                <label className="field">
                  Respondent ID variable (last on links)
                  <input
                    className="mono"
                    value={d.uidParam ?? ''}
                    maxLength={40}
                    placeholder="uid"
                    onChange={(e) => set({ uidParam: e.target.value })}
                    {...inputProps('uidParam')}
                  />
                  {fieldError('uidParam')}
                </label>
              </div>
              <p className="muted small">
                Where respondents go back to the vendor for each outcome. Use [UID] for the respondent id and [STATUS] for the status word,
                e.g. https://vendor.example/end?status=[STATUS]&amp;uid=[UID]. They are copied to a survey when you add this vendor there.{' '}
                <strong>
                  Required: {VENDOR_REQUIRED_LINKS.map(([, l]) => l).join(', ')}
                  <span className="sc-required" aria-hidden="true">
                    {' '}
                    *
                  </span>
                </strong>
                . A vendor with any required detail missing is not offered when adding vendors to a survey.
              </p>
              <div data-testid="company-links" onBlur={() => leave('links')}>
                <StatusTable
                  rules={{ urls: d.staticUrls, words: d.statusWords }}
                  onChange={(r) => set({ staticUrls: r.urls, statusWords: r.words })}
                />
              </div>
              {fieldError('links')}
            </section>
          ) : null}
          <p className="muted small">Fields marked * are required.</p>
          <ErrorNote error={error} />
          <div className="row">
            {/* No focus change on mouse down: leaving a field there would show its error, push this button
            down before the click lands and lose the click. Keyboard and the click still work. */}
            <button className="primary" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save company'}
            </button>
            <button onClick={onCancel}>Cancel</button>
          </div>
        </div>
        <CompanyProgress
          steps={[
            { label: 'Kind of company', done: client || vendor },
            {
              label: 'Name and contact',
              done: !!(d.name.trim() && d.contactName?.trim() && d.email?.trim() && d.country && d.phone?.trim()),
            },
            ...(client ? [{ label: 'Your team (optional)', done: !!(d.projectManager?.trim() || d.salesPersonId), optional: true }] : []),
            { label: 'Anything else (optional)', done: !!(d.address?.trim() || d.notes?.trim()), optional: true },
            ...(vendor
              ? [{ label: 'Vendor links', done: !!d.code?.trim() && VENDOR_REQUIRED_LINKS.every(([k]) => !!d.staticUrls?.[k]?.trim()) }]
              : []),
          ]}
        />
      </div>
    </section>
  );
}

/** Company logo (Kunal 2026-12-31): PNG, JPEG or WebP up to 200 KB, the same rule as survey logos. */
function CompanyLogo({ logo, name, onChange }: { logo: string | null; name: string; onChange: (logo: string | null) => void }) {
  const [problem, setProblem] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    setProblem(null);
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return setProblem('Use a PNG, JPEG or WebP picture.');
    if (file.size > LOGO_MAX_BYTES) return setProblem(`The logo must be ${Math.round(LOGO_MAX_BYTES / 1000)} KB or smaller.`);
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result));
    reader.onerror = () => setProblem('That file could not be read. Try another picture.');
    reader.readAsDataURL(file);
  };
  return (
    <div className="au-company-logo" data-testid="company-logo">
      <span className="au-company-logo-box">
        {logo ? <img src={logo} alt={`${name || 'Company'} logo`} /> : <Building2 size={26} aria-hidden="true" />}
      </span>
      <div className="stack" style={{ gap: 6 }}>
        <strong>Company logo</strong>
        <span className="muted small">Optional. PNG, JPEG or WebP, up to 200 KB. It shows next to the name in the list.</span>
        <span className="row" style={{ gap: 8 }}>
          <label className="btn au-company-logo-pick">
            {logo ? 'Change logo' : 'Upload logo'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              aria-label="Company logo"
              onChange={(e) => {
                pick(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </label>
          {logo ? (
            <button type="button" className="link" onClick={() => onChange(null)}>
              Remove logo
            </button>
          ) : null}
        </span>
        {problem ? (
          <span className="error-text small" role="alert">
            {problem}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** Right-hand progress card on the company form: what is filled in so far. Read only, it changes nothing. */
function CompanyProgress({ steps }: { steps: Array<{ label: string; done: boolean; optional?: boolean }> }) {
  const needed = steps.filter((s) => !s.optional);
  const done = needed.filter((s) => s.done).length;
  return (
    <aside className="au-company-aside" aria-label="Your progress" data-testid="company-progress">
      <strong>Your progress</strong>
      <div className="au-company-meter" aria-hidden="true">
        <span style={{ width: `${Math.round((done / needed.length) * 100)}%` }} />
      </div>
      <p className="muted small">
        {done === needed.length ? 'Everything needed is filled in. Press Save company.' : `${done} of ${needed.length} needed parts done`}
      </p>
      <ol>
        {steps.map((s, i) => (
          <li key={s.label} className={s.done ? 'done' : ''}>
            <span aria-hidden="true">{s.done ? <Check size={13} /> : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
      <p className="au-company-tip small">
        <strong>Tip:</strong> a red box shows what is still missing. Nothing is saved until you press Save company.
      </p>
    </aside>
  );
}
