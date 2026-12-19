'use client';
/**
 * Companies (2026-12-16): the organization's own list of clients (with their details) and vendors
 * (with their redirect end links). Projects choose their client from this list, and vendors are
 * added to projects from it, so details and links are typed once.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2 } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { ErrorNote, Shell } from '@/components/Shell';
import { PageHeader } from '@/components/neon/PageHeader';
import { InfoTip } from '@/components/neon/InfoTip';
import { useConfirm } from '@/components/neon/ConfirmDialog';
import { STATUSES, StatusTable, cleanMap } from '@/components/RedirectRules';
import type { Company, CompanyKind } from '@/lib/companies';
import {
  CLIENT_REQUIRED_FIELDS,
  CONTACT_LIMITS,
  VENDOR_REQUIRED_FIELDS,
  checkCompanyContact,
  checkPhone,
  countryOptions,
  findCountry,
  type ContactField,
} from '@zapx/survey-schema';

type Draft = Omit<Company, 'id'> & { id?: string };

const empty = (kind: CompanyKind): Draft => ({
  kind,
  name: '',
  code: kind === 'VENDOR' ? '' : null,
  contactName: '',
  email: '',
  phone: '',
  website: '',
  address: '',
  country: '',
  notes: '',
  staticUrls: {},
  statusWords: {},
  uidParam: kind === 'VENDOR' ? 'uid' : null,
});

const KIND_LABEL: Record<CompanyKind, { one: string; many: string }> = {
  CLIENT: { one: 'client', many: 'Clients' },
  VENDOR: { one: 'vendor', many: 'Vendors' },
};

export default function CompaniesPage() {
  const me = useMe();
  const canEdit = !!me && me.role !== 'VIEWER';
  const confirm = useConfirm();
  const [kind, setKind] = useState<CompanyKind>('CLIENT');
  const [list, setList] = useState<Company[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
    // Deep link from the project page: /companies?kind=VENDOR&new=1
    const q = new URLSearchParams(window.location.search);
    const k = q.get('kind');
    if (k === 'VENDOR' || k === 'CLIENT') setKind(k);
    if (q.get('new') === '1' && (k === 'VENDOR' || k === 'CLIENT')) setEditing(empty(k));
  }, []);

  const shown = (list ?? []).filter((c) => c.kind === kind);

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

  return (
    <Shell>
      <PageHeader icon={Building2} eyebrow="Workspace" title="Companies" help="page.companies">
        Your clients and sample vendors. Projects pick their client here, and vendors are added to projects from this list with their
        redirect end links.
      </PageHeader>
      <ErrorNote error={error} />
      {notice ? (
        <p className="ok-text" role="status">
          {notice}
        </p>
      ) : null}
      <div className="row">
        <div className="segmented" role="radiogroup" aria-label="Company type">
          {(['CLIENT', 'VENDOR'] as const).map((k) => (
            <button
              key={k}
              role="radio"
              aria-checked={kind === k}
              onClick={() => {
                setKind(k);
                setEditing(null);
              }}
            >
              {KIND_LABEL[k].many}
              {list ? ` (${list.filter((c) => c.kind === k).length})` : ''}
            </button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        {canEdit ? (
          <button className="primary" onClick={() => setEditing(empty(kind))}>
            + Add {KIND_LABEL[kind].one}
          </button>
        ) : null}
      </div>

      {editing ? (
        <CompanyEditor
          key={editing.id ?? `new-${editing.kind}`}
          initial={editing}
          onCancel={() => setEditing(null)}
          onSaved={async (c) => {
            setEditing(null);
            setNotice(`Saved ${c.name}.`);
            await load();
          }}
        />
      ) : null}

      <section className="panel stack" aria-label={KIND_LABEL[kind].many} data-testid={`companies-${kind.toLowerCase()}`}>
        {list === null ? (
          <p className="muted">Loading…</p>
        ) : shown.length === 0 ? (
          <p className="muted">
            No {KIND_LABEL[kind].many.toLowerCase()} yet.
            {canEdit ? ` Press “+ Add ${KIND_LABEL[kind].one}” to add the first one.` : ''}
          </p>
        ) : (
          <div className="sc-table-scroll">
            <table className="data">
              <thead>
                <tr>
                  <th>Name</th>
                  {kind === 'VENDOR' ? <th>Vendor ID</th> : null}
                  <th>Contact</th>
                  <th>Email</th>
                  <th>Phone</th>
                  {kind === 'VENDOR' ? <th>Redirect end links</th> : <th>Country</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.name}</strong>
                    </td>
                    {kind === 'VENDOR' ? <td className="mono">{c.code}</td> : null}
                    <td>{c.contactName ?? '—'}</td>
                    <td>{c.email ?? '—'}</td>
                    <td>{c.phone ?? '—'}</td>
                    {kind === 'VENDOR' ? (
                      <td className="small">
                        {Object.keys(c.staticUrls ?? {}).length} of {STATUSES.length} set
                      </td>
                    ) : (
                      <td>{c.country ?? '—'}</td>
                    )}
                    <td>
                      {canEdit ? (
                        <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                          <button className="link" onClick={() => setEditing(c)} aria-label={`Edit ${c.name}`}>
                            Edit
                          </button>
                          <button className="link danger" onClick={() => void remove(c)} aria-label={`Remove ${c.name}`}>
                            Remove
                          </button>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Shell>
  );
}

function CompanyEditor({ initial, onCancel, onSaved }: { initial: Draft; onCancel: () => void; onSaved: (c: Company) => void }) {
  const [d, setD] = useState<Draft>(() => ({ ...initial, country: findCountry(initial.country)?.name ?? initial.country }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Errors show for a field once it was left, and for every field after a save attempt.
  const [touched, setTouched] = useState<Partial<Record<ContactField, boolean>>>({});
  const [tried, setTried] = useState(false);
  const vendor = d.kind === 'VENDOR';
  const required = vendor ? VENDOR_REQUIRED_FIELDS : CLIENT_REQUIRED_FIELDS;
  const errors = useMemo(() => checkCompanyContact(d, required), [d, required]);
  const country = findCountry(d.country);
  const countries = useMemo(() => countryOptions(), []);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const shownError = (key: ContactField) => ((tried || touched[key]) && errors[key]) || null;
  const leave = (key: ContactField) => setTouched((t) => ({ ...t, [key]: true }));
  const label = (text: string, key: ContactField) => (
    <span>
      {text}
      {required.includes(key) ? (
        <span className="sc-required" aria-hidden="true">
          {' '}
          *
        </span>
      ) : null}
    </span>
  );
  const fieldError = (key: ContactField) => {
    const msg = shownError(key);
    return msg ? (
      <span className="sc-field-error" id={`company-${key}-error`} role="alert">
        {msg}
      </span>
    ) : null;
  };
  const inputProps = (key: ContactField) => ({
    'aria-required': required.includes(key) || undefined,
    'aria-invalid': shownError(key) ? true : undefined,
    'aria-describedby': shownError(key) ? `company-${key}-error` : undefined,
    onBlur: () => leave(key),
  });
  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0 || (vendor && !d.code)) {
      // Take the person to the first field that needs fixing.
      const first = (['name', 'contactName', 'email', 'country', 'phone'] as const).find((k) => errors[k]);
      if (first) document.getElementById(`company-${first}-input`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { id, ...rest } = d;
      const phone = d.phone?.trim() ? checkPhone(d.phone, d.country) : null;
      const body = {
        ...rest,
        phone: phone?.ok ? phone.value : d.phone,
        staticUrls: cleanMap(d.staticUrls),
        statusWords: cleanMap(d.statusWords),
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
    <section className="panel stack" aria-label={`${d.id ? 'Edit' : 'New'} ${KIND_LABEL[d.kind].one}`} data-testid="company-editor">
      <h2>
        {d.id ? `Edit ${d.name || KIND_LABEL[d.kind].one}` : `New ${KIND_LABEL[d.kind].one}`}
        <InfoTip k={vendor ? 'section.companyVendor' : 'section.companyClient'} />
      </h2>
      <div className="sc-company-grid">
        {/* ids on the inputs let a failed save focus the first wrong field */}
        <label className="field">
          {label(vendor ? 'Vendor name' : 'Client name', 'name')}
          <input
            id="company-name-input"
            value={d.name}
            maxLength={CONTACT_LIMITS.nameMax}
            autoComplete="organization"
            onChange={(e) => set({ name: e.target.value })}
            {...inputProps('name')}
          />
          {fieldError('name')}
        </label>
        {vendor ? (
          <label className="field">
            Vendor ID (on links as vid=…)
            <input
              className="mono"
              value={d.code ?? ''}
              maxLength={40}
              aria-required="true"
              aria-invalid={tried && !d.code ? true : undefined}
              onChange={(e) => set({ code: e.target.value.replace(/[^A-Za-z0-9_-]/g, '') })}
            />
            {tried && !d.code ? (
              <span className="sc-field-error" role="alert">
                A vendor needs a vendor ID.
              </span>
            ) : null}
          </label>
        ) : null}
        <label className="field">
          {label('Contact person', 'contactName')}
          <input
            id="company-contactName-input"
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
            id="company-email-input"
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
            id="company-country-input"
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
              id="company-phone-input"
              type="tel"
              inputMode="tel"
              value={d.phone ?? ''}
              maxLength={24}
              autoComplete="off"
              placeholder={country ? 'Digits only' : 'Choose the country first'}
              onChange={(e) => set({ phone: e.target.value })}
              {...inputProps('phone')}
            />
          </span>
          {fieldError('phone')}
        </label>
        <label className="field">
          Website
          <input value={d.website ?? ''} maxLength={300} onChange={(e) => set({ website: e.target.value })} />
        </label>
        {vendor ? (
          <label className="field">
            Respondent ID variable (last on links)
            <input
              className="mono"
              value={d.uidParam ?? ''}
              maxLength={40}
              placeholder="uid"
              onChange={(e) => set({ uidParam: e.target.value })}
            />
          </label>
        ) : null}
      </div>
      <label className="field">
        Address
        <textarea rows={2} value={d.address ?? ''} onChange={(e) => set({ address: e.target.value })} />
      </label>
      <label className="field">
        Notes
        <textarea rows={2} value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
      </label>
      {vendor ? (
        <>
          <h3>Redirect end links</h3>
          <p className="muted small">
            Where respondents go back to the vendor for each outcome. Use [UID] for the respondent id and [STATUS] for the status word, e.g.
            https://vendor.example/end?status=[STATUS]&amp;uid=[UID]. They are copied to a project when you add this vendor there.
          </p>
          <StatusTable
            rules={{ urls: d.staticUrls, words: d.statusWords }}
            onChange={(r) => set({ staticUrls: r.urls, statusWords: r.words })}
          />
        </>
      ) : null}
      {!vendor ? <p className="muted small">Fields marked * are required.</p> : null}
      <ErrorNote error={error} />
      <div className="row">
        {/* No focus change on mouse down: leaving a field there would show its error, push this button
            down before the click lands and lose the click. Keyboard and the click still work. */}
        <button className="primary" disabled={busy} onMouseDown={(e) => e.preventDefault()} onClick={() => void save()}>
          {busy ? 'Saving…' : `Save ${KIND_LABEL[d.kind].one}`}
        </button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
