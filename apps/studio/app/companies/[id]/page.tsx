'use client';
/**
 * Company dashboard (round 2 redesign, Kunal 2026-12-31): one page per client or vendor company — profile with
 * logo and contacts, whether it is a client, a vendor or both, the surveys it is part of (as client and as sample
 * vendor) with their numbers, its participation over time, activity, and actions (edit, new survey for a client).
 * Everything comes from GET /api/dashboard/companies/:id; a value the company does not have shows as "—".
 */
import Link from 'next/link';
import { use, useEffect, useMemo, useState } from 'react';
import { Briefcase, Building2, Globe, Mail, MapPin, PencilLine, Phone, UserRound, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { useMe } from '@/lib/useMe';
import { canDo } from '@/lib/permissions';
import { surveyStatusLabel } from '@/lib/surveyStatus';
import { ErrorNote, Shell } from '@/components/Shell';
import { Ring } from '@/components/neon/DashGlance';

type SurveyStatus = 'DRAFT' | 'LIVE' | 'PAUSED' | 'CLOSED' | 'INVOICING';
interface Line {
  id: string;
  name: string;
  status: SurveyStatus;
  archived: boolean;
  target: number | null;
  createdAt: string;
  firstPublishedAt: string | null;
  responses: number;
  completes: number;
  terminates: number;
  vendorStatus?: string;
}
interface CompanyOverview {
  company: {
    id: string;
    kind: 'CLIENT' | 'VENDOR' | 'BOTH';
    name: string;
    code: string | null;
    contactName: string | null;
    projectManager: string | null;
    salesPerson: string | null;
    email: string | null;
    phone: string | null;
    website: string | null;
    address: string | null;
    country: string | null;
    notes: string | null;
    logo: string | null;
    endLinksSet: number;
    createdAt: string;
    updatedAt: string;
  };
  asClient: Line[];
  asVendor: Line[];
  activity: Array<{ at: string; action: string; who: string | null }>;
}

const fmt = (n: number) => n.toLocaleString();
const date = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const KIND: Record<CompanyOverview['company']['kind'], string> = {
  CLIENT: 'Client',
  VENDOR: 'Sample vendor',
  BOTH: 'Client and sample vendor',
};
const ACTION: Record<string, string> = {
  'company.create': 'added the company',
  'company.update': 'updated the details',
  'company.security': 'changed its security checks',
  'company.delete': 'removed the company',
};

function countryName(code: string | null) {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(undefined, { type: 'region' }).of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** Surveys per month (by creation), last 6 months: participation history as small bars. */
function History({ lines }: { lines: Line[] }) {
  const months = useMemo(() => {
    const out: Array<{ key: string; label: string; n: number; completes: number }> = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({
        key: `${d.getFullYear()}-${d.getMonth()}`,
        label: d.toLocaleDateString(undefined, { month: 'short' }),
        n: 0,
        completes: 0,
      });
    }
    const at = new Map(out.map((m) => [m.key, m]));
    for (const l of lines) {
      const d = new Date(l.createdAt);
      const m = at.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (m) {
        m.n++;
        m.completes += l.completes;
      }
    }
    return out;
  }, [lines]);
  const max = Math.max(1, ...months.map((m) => m.n));
  return (
    <div className="au-cd-history" role="img" aria-label={months.map((m) => `${m.label}: ${m.n} surveys`).join(', ')}>
      {months.map((m) => (
        <div key={m.key} className="au-cd-month">
          <span className="au-cd-col">
            <span style={{ height: `${(m.n / max) * 100}%` }} />
          </span>
          <b>{m.n}</b>
          <small>{m.label}</small>
        </div>
      ))}
    </div>
  );
}

function SurveyTable({ lines, vendor, testId }: { lines: Line[]; vendor?: boolean; testId: string }) {
  return (
    <div className="au-cd-list" data-testid={testId}>
      {lines.map((l) => {
        const p = l.target ? Math.min(100, Math.round((l.completes / l.target) * 100)) : null;
        return (
          <Link key={l.id} href={`/surveys/${l.id}`} className="au-cd-survey">
            <span className="au-cd-sname">
              <strong>{l.name}</strong>
              <small>
                Created {date(l.createdAt)}
                {vendor && l.vendorStatus && l.vendorStatus !== 'ACTIVE' ? ` · vendor ${l.vendorStatus.toLowerCase()}` : ''}
                {l.archived ? ' · archived' : ''}
              </small>
            </span>
            <span className={`badge ${l.status.toLowerCase()}`}>{surveyStatusLabel(l.status)}</span>
            <span className="au-cd-snum">
              <b>{fmt(l.completes)}</b> completes
              <small>{l.target ? ` of ${fmt(l.target)}` : ` · ${fmt(l.responses)} answers`}</small>
            </span>
            <span className="au-live-bar" aria-hidden="true">
              <span
                style={{ width: `${p ?? (l.responses ? (l.completes / l.responses) * 100 : 0)}%` }}
                className={p == null ? 'is-rate' : ''}
              />
            </span>
          </Link>
        );
      })}
    </div>
  );
}

export default function CompanyDashboard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const me = useMe();
  const [data, setData] = useState<CompanyOverview | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    void api<CompanyOverview>(`/dashboard/companies/${id}`).then(setData, setError);
  }, [id]);

  const c = data?.company;
  const all = data ? [...data.asClient, ...data.asVendor.filter((v) => !data.asClient.some((x) => x.id === v.id))] : [];
  const live = all.filter((l) => l.status === 'LIVE').length;
  const completes = data ? data.asClient.reduce((n, l) => n + l.completes, 0) + data.asVendor.reduce((n, l) => n + l.completes, 0) : 0;
  const responses = data ? data.asClient.reduce((n, l) => n + l.responses, 0) + data.asVendor.reduce((n, l) => n + l.responses, 0) : 0;
  const terminates = data ? data.asClient.reduce((n, l) => n + l.terminates, 0) + data.asVendor.reduce((n, l) => n + l.terminates, 0) : 0;
  const lastActive = all.reduce<string | null>((m, l) => (!m || l.createdAt > m ? l.createdAt : m), null);
  const relationship = !all.length
    ? 'New: no survey yet'
    : live
      ? 'Active: in a live survey now'
      : lastActive && Date.now() - new Date(lastActive).getTime() < 90 * 86_400_000
        ? 'Recent: a survey in the last 3 months'
        : 'Quiet: no survey in the last 3 months';
  const canEdit = canDo(me, 'companies', 'edit');
  const isClient = c ? c.kind !== 'VENDOR' : false;
  const isVendor = c ? c.kind !== 'CLIENT' : false;

  return (
    <Shell crumbs={[{ label: 'Companies', href: '/companies' }, { label: c?.name ?? 'Company' }]}>
      <ErrorNote error={error} />
      {!data && !error ? (
        <section className="au-cd-hero" aria-busy="true">
          <div className="au-skel" style={{ width: 84, height: 84, borderRadius: 24 }} />
          <div style={{ flex: 1, display: 'grid', gap: 10 }}>
            <div className="au-skel" style={{ height: 26, width: '40%' }} />
            <div className="au-skel" style={{ height: 16, width: '60%' }} />
          </div>
        </section>
      ) : null}
      {c && data ? (
        <div className={`au-cd kind-${c.kind.toLowerCase()}`} data-testid="company-dashboard">
          <section className={`au-cd-hero kind-${c.kind.toLowerCase()}`}>
            <div className="au-cd-logo">
              {c.logo ? <img src={c.logo} alt={`${c.name} logo`} /> : <span aria-hidden="true">{c.name.slice(0, 2).toUpperCase()}</span>}
            </div>
            <div className="au-cd-title">
              <span className="au-cd-kind">
                {isClient ? <Briefcase size={14} aria-hidden="true" /> : <Users size={14} aria-hidden="true" />} {KIND[c.kind]}
                {isVendor && c.code ? <span className="mono"> · vendor ID {c.code}</span> : null}
              </span>
              <h1>{c.name}</h1>
              <p className="au-cd-rel" data-testid="company-relationship">
                <i aria-hidden="true" className={live ? 'on' : all.length ? 'mid' : ''} /> {relationship}
              </p>
            </div>
            <div className="au-cd-actions">
              {canEdit ? (
                <Link className="btn" href={`/companies?edit=${c.id}`} data-testid="company-edit">
                  <PencilLine size={15} aria-hidden="true" /> Edit details
                </Link>
              ) : null}
              <Link className="btn" href="/companies">
                <Building2 size={15} aria-hidden="true" /> All companies
              </Link>
            </div>
          </section>

          <div className="au-cd-grid">
            <aside className="au-cd-profile" aria-label="Contact details">
              <h2>Contacts</h2>
              <ul>
                <li>
                  <UserRound size={15} aria-hidden="true" />
                  <span>
                    <small>Contact person</small>
                    {c.contactName ?? '—'}
                  </span>
                </li>
                <li>
                  <Mail size={15} aria-hidden="true" />
                  <span>
                    <small>Email</small>
                    {c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}
                  </span>
                </li>
                <li>
                  <Phone size={15} aria-hidden="true" />
                  <span>
                    <small>Phone</small>
                    {c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}
                  </span>
                </li>
                <li>
                  <Globe size={15} aria-hidden="true" />
                  <span>
                    <small>Website</small>
                    {c.website ? (
                      <a
                        href={/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {c.website}
                      </a>
                    ) : (
                      '—'
                    )}
                  </span>
                </li>
                <li>
                  <MapPin size={15} aria-hidden="true" />
                  <span>
                    <small>Address</small>
                    {[c.address, countryName(c.country)].filter(Boolean).join(', ') || '—'}
                  </span>
                </li>
              </ul>
              {isClient ? (
                <dl className="au-cd-team">
                  <div>
                    <dt>Project manager</dt>
                    <dd>{c.projectManager ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Sales person</dt>
                    <dd>{c.salesPerson ?? '—'}</dd>
                  </div>
                </dl>
              ) : null}
              {isVendor ? (
                <p className="au-cd-note">
                  Redirect end links set: <b>{c.endLinksSet}</b>
                </p>
              ) : null}
              {c.notes ? <p className="au-cd-note">{c.notes}</p> : null}
              <p className="au-cd-note small">
                Added {date(c.createdAt)} · updated {date(c.updatedAt)}
              </p>
            </aside>

            <div className="au-cd-main">
              <section className="au-cd-kpis" aria-label="Key numbers">
                <div className="au-cd-big">
                  <span className="au-sd-num">{fmt(all.length)}</span>
                  <span>survey{all.length === 1 ? '' : 's'}</span>
                  <small>{fmt(live)} live now</small>
                </div>
                <div className="au-cd-big">
                  <span className="au-sd-num">{fmt(completes)}</span>
                  <span>completes</span>
                  <small>{fmt(responses)} people started</small>
                </div>
                <Ring
                  value={responses ? (completes / responses) * 100 : null}
                  label="Completion rate"
                  sub="completes of those who started"
                  tone="b"
                  testId="company-rate"
                />
                <Ring
                  value={completes + terminates ? (completes / (completes + terminates)) * 100 : null}
                  label="Incidence"
                  sub="qualified of those screened"
                  tone="c"
                  testId="company-incidence"
                />
              </section>

              <section className="au-cd-section" aria-labelledby="cd-history">
                <h2 id="cd-history">Surveys over the last 6 months</h2>
                <History lines={all} />
              </section>

              {isClient ? (
                <section className="au-cd-section" aria-labelledby="cd-client">
                  <h2 id="cd-client">Surveys for this client</h2>
                  {data.asClient.length ? (
                    <SurveyTable lines={data.asClient} testId="company-client-surveys" />
                  ) : (
                    <p className="au-muted-line">
                      No survey is filed under this client yet. Pick it as the client when you create a survey.
                    </p>
                  )}
                </section>
              ) : null}
              {isVendor ? (
                <section className="au-cd-section" aria-labelledby="cd-vendor">
                  <h2 id="cd-vendor">Surveys it sends sample to</h2>
                  {data.asVendor.length ? (
                    <SurveyTable lines={data.asVendor} vendor testId="company-vendor-surveys" />
                  ) : (
                    <p className="au-muted-line">This vendor is not on any survey yet. Add it from a survey&apos;s Vendors tab.</p>
                  )}
                </section>
              ) : null}

              <section className="au-cd-section" aria-labelledby="cd-activity">
                <h2 id="cd-activity">Activity</h2>
                {data.activity.length ? (
                  <ol className="au-timeline">
                    {data.activity.map((e, i) => (
                      <li key={`${e.at}-${i}`}>
                        <span className="au-tl-dot" aria-hidden="true" />
                        <p>
                          <b>{e.who ?? 'Someone'}</b> {ACTION[e.action] ?? e.action}
                        </p>
                        <time dateTime={e.at}>{date(e.at)}</time>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="au-muted-line">Changes to this company show here.</p>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : null}
    </Shell>
  );
}
