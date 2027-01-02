/**
 * The public SampCode website (Kunal 2027-01-02 master brief): one common address for visitors and members. A
 * signed-out visitor at `/` sees this page (middleware.ts rewrites to /why-sampcode); Login leads to /login on
 * the same site, and after sign-in `/` is the member's dashboard as before. The working application keeps its
 * clean, productivity look: nothing here is loaded inside the app.
 *
 * A server component, so every word is in the HTML that search engines and link previews read; only small
 * islands run in the browser (SiteNav, ShowcaseMotion, ScreenTour, CodeDemo, Counter, FilmButton).
 *
 * Layout rule (Kunal: "zero overlapping"): every block is in normal flow (grid/flex, min-width 0); only
 * decorative backgrounds are positioned, behind the content, ignored by the pointer and screen readers.
 */
import Link from 'next/link';
import { ArrowRight, Check, Minus, Play } from 'lucide-react';
import { COUNTERS, SHOWCASE } from '@/lib/showcase/content';
import type { PublicPlans } from '@/lib/showcase/seo';
import { AnimatedMark } from '@/components/neon/AnimatedLogo';
import { BrandWordmark } from '@/components/neon/Brand';
import { Icon } from './icons';
import { ShowcaseMotion } from './ShowcaseMotion';
import { ScreenTour } from './ScreenTour';
import { FilmButton } from './FilmButton';
import { SiteNav } from './SiteNav';
import { CodeDemo } from './CodeDemo';
import { Counter } from './Counter';
import { Pricing } from './Pricing';
import { IntroGate } from './IntroGate';
import './showcase.css';

const S = SHOWCASE;

/** Real screens (e2e/showcase-shots makes them from the running app with demo data). */
export const SCREEN_SRC = (id: string) => `/showcase/screens/${id}.webp`;
export const SCREEN_SIZE = { width: 1440, height: 900 } as const;

export const SECTIONS = [
  { id: 'top', label: 'Home' },
  { id: 'about', label: 'About' },
  { id: 'features', label: 'Features' },
  { id: 'why', label: 'Why SampCode' },
  { id: 'security', label: 'Security' },
  { id: 'how', label: 'How it works' },
  { id: 'pricing', label: 'Pricing' },
  { id: 'faq', label: 'FAQs' },
] as const;

function SectionHead({ eyebrow, title, lead, id, dark }: { eyebrow?: string; title: string; lead?: string; id: string; dark?: boolean }) {
  return (
    <div className={`sx-head${dark ? ' sx-head-dark' : ''}`} data-reveal>
      {eyebrow ? <p className="sx-eyebrow">{eyebrow}</p> : null}
      <h2 id={`${id}-title`}>{title}</h2>
      {lead ? <p className="sx-lead">{lead}</p> : null}
    </div>
  );
}

export function ShowcaseContent({ plans }: { plans: PublicPlans | null }) {
  return (
    <div className="sx" data-testid="showcase">
      <ShowcaseMotion />
      <IntroGate />
      <a className="sx-skip" href="#about">
        Skip to content
      </a>
      <SiteNav sections={SECTIONS.map((s) => ({ id: s.id, label: s.label }))} />

      <main>
        {/* 1. Hero */}
        <section id="top" className="sx-hero" aria-labelledby="sx-hero-title">
          <div className="sx-hero-bg" aria-hidden="true">
            <span className="sx-orb o1" />
            <span className="sx-orb o2" />
            <span className="sx-orb o3" />
            <span className="sx-grid-lines" />
          </div>
          <div className="sx-wrap sx-hero-grid">
            <div className="sx-hero-copy">
              <p className="sx-eyebrow sx-rise" style={{ ['--d' as string]: '0ms' }}>
                <span className="sx-live-dot" aria-hidden="true" /> {S.hero.eyebrow}
              </p>
              <h1 id="sx-hero-title" className="sx-rise" style={{ ['--d' as string]: '80ms' }}>
                {S.hero.titleLines.map((l, i) => (
                  <span key={l} className={`sx-h1-line l${i}`}>
                    {l}
                  </span>
                ))}
              </h1>
              <p className="sx-hero-lead sx-rise" style={{ ['--d' as string]: '160ms' }}>
                {S.hero.lead}
              </p>
              <div className="sx-hero-actions sx-rise" style={{ ['--d' as string]: '240ms' }}>
                <a href="#pricing" className="sx-btn sx-btn-primary">
                  Get started <ArrowRight size={17} aria-hidden="true" />
                </a>
                <Link href="/login" className="sx-btn sx-btn-ghost">
                  Login to SampCode
                </Link>
              </div>
              <p className="sx-hero-links sx-rise" style={{ ['--d' as string]: '300ms' }}>
                <a href="#about">Explore SampCode</a>
                <a href="#features">Explore features</a>
                <FilmButton className="sx-linkbtn">
                  <Play size={14} aria-hidden="true" /> {S.hero.film}
                </FilmButton>
              </p>
            </div>
            <figure className="sx-hero-shot sx-rise" style={{ ['--d' as string]: '200ms' }}>
              <div className="sx-frame">
                <div className="sx-frame-bar" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <span>SampCode · Dashboard</span>
                </div>
                <img
                  src={SCREEN_SRC('dashboard')}
                  width={SCREEN_SIZE.width}
                  height={SCREEN_SIZE.height}
                  alt={S.tour.screens[0].alt}
                  fetchPriority="high"
                  decoding="async"
                />
              </div>
              <figcaption className="sx-caption">The real SampCode dashboard, shown with demo data.</figcaption>
            </figure>
          </div>
          <div className="sx-wrap">
            <ul className="sx-chips sx-rise" style={{ ['--d' as string]: '360ms' }} aria-label="Highlights">
              {S.hero.chips.map((c) => (
                <li key={c}>
                  <Check size={14} aria-hidden="true" /> {c}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 2. Moving ribbon (the copy is hidden from readers) */}
        <div className="sx-ribbon" aria-label="Capabilities">
          <div className="sx-ribbon-track">
            {[0, 1].map((k) => (
              <ul key={k} aria-hidden={k === 1 ? 'true' : undefined}>
                {S.ribbon.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            ))}
          </div>
        </div>

        {/* 3. About: what SampCode is for */}
        <section id="about" className="sx-section" aria-labelledby="about-title">
          <div className="sx-wrap">
            <SectionHead id="about" eyebrow="About SampCode" title={S.purpose.title} lead={S.purpose.lead} />
            <ol className="sx-steps">
              {S.purpose.steps.map((st, i) => (
                <li key={st.word} className="sx-step" data-reveal style={{ ['--i' as string]: i }}>
                  <span className="sx-step-top">
                    <span className="sx-step-icon" aria-hidden="true">
                      <Icon name={st.icon} size={22} />
                    </span>
                    <span className="sx-step-num" aria-hidden="true">
                      0{i + 1}
                    </span>
                  </span>
                  <p className="sx-step-word">{st.word}.</p>
                  <h3>{st.title}</h3>
                  <p>{st.text}</p>
                </li>
              ))}
            </ol>
            <div className="sx-about-grid">
              <div className="sx-about-card" data-reveal>
                <h3>Who uses SampCode</h3>
                <ul className="sx-ticks">
                  {S.purpose.who.map((w) => (
                    <li key={w}>
                      <Check size={15} aria-hidden="true" /> {w}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="sx-about-card" data-reveal>
                <h3>Problems it solves</h3>
                <ul className="sx-ticks">
                  {S.purpose.problems.map((w) => (
                    <li key={w}>
                      <Check size={15} aria-hidden="true" /> {w}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <dl className="sx-counters" aria-label="SampCode in numbers">
              {COUNTERS.map((c, i) => (
                <div key={c.label} className="sx-counter" data-reveal style={{ ['--i' as string]: i }}>
                  <dt>{c.label}</dt>
                  <dd>
                    <Counter value={c.value} suffix={c.suffix} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* 4. Features: real screens */}
        <section id="features" className="sx-section sx-tint" aria-labelledby="features-title">
          <div className="sx-wrap">
            <SectionHead id="features" eyebrow="Features" title={S.tour.title} lead={S.tour.lead} />
            <ScreenTour
              screens={S.tour.screens.map((s) => ({ ...s, src: SCREEN_SRC(s.id) }))}
              width={SCREEN_SIZE.width}
              height={SCREEN_SIZE.height}
            />
          </div>
        </section>

        {/* 5. Why SampCode: USPs */}
        <section id="why" className="sx-section" aria-labelledby="why-title">
          <div className="sx-wrap">
            <SectionHead id="why" eyebrow="Our USPs" title={S.usps.title} lead={S.usps.lead} />
            <div className="sx-usps">
              {S.usps.items.map((u, i) => (
                <article key={u.id} className="sx-usp" data-reveal style={{ ['--i' as string]: i % 4 }}>
                  <span className="sx-usp-icon" aria-hidden="true">
                    <Icon name={u.icon} size={22} />
                  </span>
                  <h3>{u.title}</h3>
                  <p>{u.text}</p>
                  <ul>
                    {u.points.map((p) => (
                      <li key={p}>
                        <Check size={14} aria-hidden="true" /> {p}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Security (dark band) */}
        <section id="security" className="sx-section sx-dark" aria-labelledby="security-title">
          <div className="sx-dark-bg" aria-hidden="true">
            <span className="sx-orb o4" />
            <span className="sx-grid-lines" />
          </div>
          <div className="sx-wrap">
            <div className="sx-shield" aria-hidden="true">
              <svg viewBox="0 0 120 140" width="96" height="112">
                <path className="sx-shield-body" d="M60 6 L108 24 V66 C108 100 86 122 60 134 C34 122 12 100 12 66 V24 Z" />
                <path className="sx-shield-tick" d="M38 70 L54 86 L84 54" />
              </svg>
              <span className="sx-shield-ring" />
            </div>
            <SectionHead id="security" eyebrow="Security & data protection" title={S.security.title} lead={S.security.lead} dark />
            <div className="sx-sec-grid">
              {S.security.groups.map((g, i) => (
                <article key={g.title} className="sx-sec" data-reveal style={{ ['--i' as string]: i }}>
                  <span className="sx-sec-icon" aria-hidden="true">
                    <Icon name={g.icon} size={22} />
                  </span>
                  <h3>{g.title}</h3>
                  <p className="sx-sec-plain">{g.plain}</p>
                  <ul>
                    {g.items.map((it) => (
                      <li key={it}>
                        <Check size={14} aria-hidden="true" /> {it}
                      </li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 7. How it works: code demo + before/after */}
        <section id="how" className="sx-section" aria-labelledby="how-title">
          <div className="sx-wrap">
            <SectionHead id="how" eyebrow="How it works" title={S.how.title} lead={S.how.lead} />
            <CodeDemo />
            <h3 className="sx-subhead" id="easier-title" data-reveal>
              {S.easier.title}
            </h3>
            <div className="sx-compare" role="table" aria-labelledby="easier-title">
              <div className="sx-compare-row sx-compare-headrow" role="row">
                <span role="columnheader">Task</span>
                <span role="columnheader">Before SampCode</span>
                <span role="columnheader">With SampCode</span>
              </div>
              {S.easier.rows.map((r, i) => (
                <div key={r.task} className="sx-compare-row" role="row" data-reveal style={{ ['--i' as string]: i }}>
                  <span role="rowheader" className="sx-compare-task">
                    {r.task}
                  </span>
                  <span role="cell" className="sx-compare-before">
                    <Minus size={15} aria-hidden="true" />
                    <span>
                      <span className="sx-compare-label">Before: </span>
                      {r.before}
                    </span>
                  </span>
                  <span role="cell" className="sx-compare-after">
                    <Check size={15} aria-hidden="true" />
                    <span>
                      <span className="sx-compare-label">With SampCode: </span>
                      {r.after}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Fieldwork modes and roles */}
        <section id="fieldwork" className="sx-section sx-tint" aria-labelledby="fieldwork-title">
          <div className="sx-wrap">
            <SectionHead id="fieldwork" eyebrow="Fieldwork" title={S.modes.title} lead={S.modes.lead} />
            <div className="sx-modes">
              {S.modes.items.map((m, i) => (
                <article key={m.title} className="sx-mode" data-reveal style={{ ['--i' as string]: i }}>
                  <span className="sx-mode-icon" aria-hidden="true">
                    <Icon name={m.icon} size={24} />
                  </span>
                  <h3>{m.title}</h3>
                  <p>{m.text}</p>
                </article>
              ))}
            </div>
            <h3 className="sx-subhead" data-reveal>
              {S.roles.title}
            </h3>
            <ul className="sx-roles">
              {S.roles.items.map((r, i) => (
                <li key={r.title} data-reveal style={{ ['--i' as string]: i }}>
                  <strong>{r.title}</strong>
                  <span>{r.text}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 9. Pricing (from the plans the super admin keeps) */}
        <section id="pricing" className="sx-section" aria-labelledby="pricing-title">
          <div className="sx-wrap">
            <SectionHead id="pricing" eyebrow="Plans" title={S.pricing.title} lead={S.pricing.lead} />
            <Pricing data={plans} />
          </div>
        </section>

        {/* 10. Film */}
        <section id="film" className="sx-section sx-tint" aria-labelledby="film-title">
          <div className="sx-wrap sx-film-grid">
            <SectionHead id="film" eyebrow="The film" title={S.film.title} lead={S.film.lead} />
            <FilmButton className="sx-film-poster" label="Play the SampCode film">
              <span className="sx-film-poster-bg" aria-hidden="true">
                <span className="sx-orb o1" />
                <span className="sx-orb o2" />
              </span>
              <span className="sx-film-poster-inner">
                <AnimatedMark size={72} mode="loop" />
                <span className="sx-film-poster-title">Write. Run. Ship.</span>
                <span className="sx-film-play" aria-hidden="true">
                  <Play size={22} />
                </span>
                <span className="sx-film-poster-note">30 seconds · no sound · skip any time</span>
              </span>
            </FilmButton>
          </div>
        </section>

        {/* 11. FAQ */}
        <section id="faq" className="sx-section" aria-labelledby="faq-title">
          <div className="sx-wrap sx-faq-wrap">
            <SectionHead id="faq" eyebrow="FAQs" title={S.faq.title} />
            <div className="sx-faq">
              {S.faq.items.map((f, i) => (
                <details key={f.q} className="sx-faq-item" data-reveal open={i === 0}>
                  <summary>
                    <h3>{f.q}</h3>
                  </summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 12. Call to action */}
        <section className="sx-cta" aria-labelledby="sx-cta-title">
          <div className="sx-wrap sx-cta-box" data-reveal>
            <AnimatedMark size={56} mode="loop" />
            <h2 id="sx-cta-title">{S.cta.title}</h2>
            <p>{S.cta.lead}</p>
            <div className="sx-hero-actions sx-cta-actions">
              <Link href="/login" className="sx-btn sx-btn-primary">
                Login to SampCode <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <a href="#pricing" className="sx-btn sx-btn-ghost-light">
                Explore plans
              </a>
              <a href={S.cta.contactUrl} className="sx-btn sx-btn-ghost-light">
                Contact sales
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="sx-footer">
        <div className="sx-wrap sx-footer-row">
          <div className="sx-footer-brand">
            <AnimatedMark size={28} mode="still" ring={false} />
            <span>
              <BrandWordmark /> <span className="sx-muted">by Sampledge · {S.tagline}</span>
            </span>
          </div>
          <nav aria-label="Footer">
            <a href="#features">Features</a>
            <a href="#security">Security</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQs</a>
            <Link href="/login">Login</Link>
            <a href="mailto:support@sampledge.com">support@sampledge.com</a>
          </nav>
        </div>
        <p className="sx-wrap sx-footer-copy">© {new Date().getFullYear()} Sampledge. SampCode is survey software by Sampledge.</p>
      </footer>
    </div>
  );
}
