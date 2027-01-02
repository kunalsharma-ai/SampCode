'use client';
/**
 * Super admin > Website & SEO (Kunal 2027-01-02, docs/seo/README.md): the search details of the public website
 * (/ for visitors, /why-sampcode) and the sign-in page, without touching code. Saved with PUT /api/super/website-seo;
 * the website reads them within five minutes. Empty fields use the built-in text (lib/showcase/content.ts), shown
 * as placeholders. Each field says what search engines do with it and the length they show.
 */
import { useEffect, useState } from 'react';
import { adminApi as api, Allowed } from '@/lib/console';
import { ErrorNote } from '@/components/Shell';
import { SuperAdminFrame } from '@/components/super-admin/SuperAdminFrame';
import { SEO_DEFAULTS } from '@/lib/showcase/content';

interface PageSeo {
  title?: string;
  description?: string;
  keywords?: string[];
  indexable?: boolean;
}
interface Seo {
  siteUrl?: string;
  indexable?: boolean;
  ogImage?: string;
  twitterHandle?: string;
  googleVerification?: string;
  bingVerification?: string;
  ga4Id?: string;
  gtmId?: string;
  pages?: { whySampcode?: PageSeo; login?: PageSeo };
}

function Count({ value, max, ideal }: { value: string; max: number; ideal: [number, number] }) {
  const n = value.length;
  const tone = n === 0 ? '' : n < ideal[0] || n > ideal[1] ? ' warn' : ' good';
  return (
    <span className={`badge${tone}`} aria-live="polite">
      {n}/{max}
    </span>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="stack" style={{ gap: 6 }}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      {children}
      {hint ? <span className="muted small">{hint}</span> : null}
    </label>
  );
}

export default function WebsiteSeoPage() {
  const [seo, setSeo] = useState<Seo | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ settings: Seo; updatedAt: string | null }>('/super/website-seo').then((r) => setSeo(r.settings ?? {}), setError);
  }, []);

  const set = (patch: Partial<Seo>) => setSeo((s) => ({ ...(s ?? {}), ...patch }));
  const setPage = (key: 'whySampcode' | 'login', patch: PageSeo) =>
    setSeo((s) => ({ ...(s ?? {}), pages: { ...(s?.pages ?? {}), [key]: { ...(s?.pages?.[key] ?? {}), ...patch } } }));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seo) return;
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const r = await api<{ settings: Seo }>('/super/website-seo', { method: 'PUT', body: seo });
      setSeo(r.settings);
      setSaved('Saved. The website shows the change within five minutes.');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const home = seo?.pages?.whySampcode ?? {};
  const login = seo?.pages?.login ?? {};
  return (
    <SuperAdminFrame
      help="sa.website"
      title="Website & SEO"
      intro="Search details of the public SampCode website and the sign-in page."
      actions={
        <a className="btn" href="/why-sampcode" target="_blank" rel="noopener">
          Open the website
        </a>
      }
    >
      <ErrorNote error={error} />
      {!seo ? (
        <p className="muted">Loading…</p>
      ) : (
        <Allowed to="settings.manage">
          <form className="stack" onSubmit={save} data-testid="website-seo-form">
            <section className="panel nx-card stack">
              <h2>Site</h2>
              <Field label="Site address" hint="Used in canonical links, the sitemap and sharing cards. https://host only, no path.">
                <input
                  value={seo.siteUrl ?? ''}
                  placeholder="https://studio.sampledge.com"
                  onChange={(e) => set({ siteUrl: e.target.value })}
                />
              </Field>
              <label className="row" style={{ gap: 8 }}>
                <input type="checkbox" checked={seo.indexable !== false} onChange={(e) => set({ indexable: e.target.checked })} />
                <span>
                  Search engines may index the website and sign-in page{' '}
                  <span className="muted small">(off: every public page says noindex and robots.txt disallows everything)</span>
                </span>
              </label>
              <Field
                label="Sharing picture"
                hint="1200 × 630 picture shown when the link is shared. https:// address or a path such as /showcase/og-sampcode.png."
              >
                <input value={seo.ogImage ?? ''} placeholder={SEO_DEFAULTS.ogImage} onChange={(e) => set({ ogImage: e.target.value })} />
              </Field>
              <Field label="X (Twitter) account" hint="Shown on X cards, e.g. @sampledge.">
                <input value={seo.twitterHandle ?? ''} placeholder="@handle" onChange={(e) => set({ twitterHandle: e.target.value })} />
              </Field>
            </section>

            {(
              [
                ['whySampcode', 'Website (home page)', home, SEO_DEFAULTS.title, SEO_DEFAULTS.description],
                ['login', 'Sign-in page', login, SEO_DEFAULTS.loginTitle, SEO_DEFAULTS.loginDescription],
              ] as const
            ).map(([key, name, page, dTitle, dDesc]) => (
              <section key={key} className="panel nx-card stack" data-testid={`seo-page-${key}`}>
                <h2>{name}</h2>
                <Field label="Title" hint="Shown as the blue link in search results. Aim for 30 to 60 characters, main words first.">
                  <span className="row" style={{ gap: 8 }}>
                    <input
                      style={{ flex: 1 }}
                      maxLength={70}
                      value={page.title ?? ''}
                      placeholder={dTitle}
                      onChange={(e) => setPage(key, { title: e.target.value })}
                    />
                    <Count value={page.title ?? ''} max={70} ideal={[30, 60]} />
                  </span>
                </Field>
                <Field label="Description" hint="The text under the link. Aim for 120 to 160 characters that say what the page offers.">
                  <span className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
                    <textarea
                      style={{ flex: 1 }}
                      rows={3}
                      maxLength={170}
                      value={page.description ?? ''}
                      placeholder={dDesc}
                      onChange={(e) => setPage(key, { description: e.target.value })}
                    />
                    <Count value={page.description ?? ''} max={170} ideal={[120, 160]} />
                  </span>
                </Field>
                {key === 'whySampcode' ? (
                  <Field label="Focus keywords" hint="One per line, up to 30. Use them naturally in the copy too; never a hidden list.">
                    <textarea
                      rows={5}
                      value={(page.keywords ?? []).join('\n')}
                      placeholder={SEO_DEFAULTS.keywords.join('\n')}
                      onChange={(e) =>
                        setPage(key, {
                          keywords: e.target.value
                            .split('\n')
                            .map((k) => k.trimStart())
                            .slice(0, 30),
                        })
                      }
                    />
                  </Field>
                ) : null}
                <label className="row" style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={page.indexable !== false}
                    onChange={(e) => setPage(key, { indexable: e.target.checked })}
                  />
                  <span>Show this page in search results</span>
                </label>
              </section>
            ))}

            <section className="panel nx-card stack">
              <h2>Search Console and analytics</h2>
              <Field label="Google Search Console code" hint="Only the content value of the HTML tag method (google-site-verification).">
                <input value={seo.googleVerification ?? ''} onChange={(e) => set({ googleVerification: e.target.value })} />
              </Field>
              <Field label="Bing Webmaster Tools code" hint="Only the content value of the msvalidate.01 tag.">
                <input value={seo.bingVerification ?? ''} onChange={(e) => set({ bingVerification: e.target.value })} />
              </Field>
              <Field label="Google Analytics 4 id" hint="G-XXXXXXX. Loads only after a visitor allows analytics cookies on the website.">
                <input value={seo.ga4Id ?? ''} placeholder="G-" onChange={(e) => set({ ga4Id: e.target.value.trim().toUpperCase() })} />
              </Field>
              <Field label="Google Tag Manager id" hint="GTM-XXXXXXX. Same consent rule as Analytics.">
                <input value={seo.gtmId ?? ''} placeholder="GTM-" onChange={(e) => set({ gtmId: e.target.value.trim().toUpperCase() })} />
              </Field>
              <p className="muted small">
                Sitemap: <code>/sitemap.xml</code> · robots: <code>/robots.txt</code>. Submit the sitemap in Search Console and Bing
                Webmaster Tools after entering the codes.
              </p>
            </section>

            <div className="row" style={{ gap: 12, alignItems: 'center' }}>
              <button className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Save'}
              </button>
              {saved ? (
                <span className="badge good" role="status">
                  {saved}
                </span>
              ) : null}
            </div>
          </form>
        </Allowed>
      )}
    </SuperAdminFrame>
  );
}
