/**
 * Brand + Audience + Topic design engine on respondent screens (ADR 0102): panel logo, topic hero art, branded
 * welcome and thank-you pages, section bands, answer icons and the faint topic pattern.
 *
 * Everything is drawn with CSS and the built-in icon set (icon-data.ts): no outside requests, no icon font, and
 * the panel logos are served by the app itself (/survey-brands/). Animations are short, run once or float gently,
 * and stop for respondents who ask for reduced motion.
 */
import { createContext, useContext, type ReactNode } from 'react';
import {
  SURVEY_TOPICS,
  defaultPrivacyNote,
  experienceActive,
  panelAudience,
  panelBrand,
  welcomeLayoutOf,
  type Experience,
  type Theme,
  type TopicId,
} from '@zapx/survey-schema';
import { ICON_SHAPES } from './icon-data';

const ExperienceContext = createContext<Experience | null>(null);

/** The survey's brand design, or null when it has none (then every screen looks as before). */
export function useExperience(): Experience | null {
  return useContext(ExperienceContext);
}

/** Makes the brand design available to every screen below it and adds its styles. */
export function ExperienceProvider({
  experience,
  theme,
  children,
}: {
  experience?: Experience | null;
  theme?: Theme;
  children: ReactNode;
}) {
  const active = experience && experienceActive(experience) ? experience : null;
  return (
    <ExperienceContext.Provider value={active}>
      {active ? <style>{experienceCss(active, theme)}</style> : null}
      {children}
    </ExperienceContext.Provider>
  );
}

/** One icon of the survey icon set, drawn in the current text colour; nothing for an unknown id. */
export function SurveyIcon({ id, size = 20, className }: { id: string; size?: number; className?: string }) {
  const shape = ICON_SHAPES[id];
  if (!shape) return null;
  return (
    <svg
      className={`zx-icon${className ? ` ${className}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      // The shapes are the generated, built-in icon set (never survey text), looked up by a checked id.
      dangerouslySetInnerHTML={{ __html: shape }}
    />
  );
}

/** Ids of the survey icon set (for the studio's icon picker). */
export const SURVEY_ICON_SET = Object.keys(ICON_SHAPES);

/** The panel's own logo, from the app's /survey-brands/ folder. */
export function PanelLogo({ panel, className, base = '' }: { panel: string; className?: string; base?: string }) {
  const brand = panelBrand(panel);
  if (!brand) return null;
  return <img className={`zx-panel-logo${className ? ` ${className}` : ''}`} src={`${base}${brand.logo}`} alt={brand.logoAlt} />;
}

/** Positions of the pictures around the hero disc, in percent of the art box. */
const CHIP_SPOTS: Array<[number, number]> = [
  [10, 18],
  [80, 10],
  [88, 62],
  [14, 74],
  [52, 88],
];

/** The topic's hero art: a large disc with the topic picture and its motifs floating around it. */
export function TopicHero({ topic, compact }: { topic: TopicId; compact?: boolean }) {
  const t = SURVEY_TOPICS[topic] ?? SURVEY_TOPICS.general;
  return (
    <div className={`zx-hero-art${compact ? ' zx-hero-compact' : ''}`} data-topic={t.id} aria-hidden="true" data-testid="topic-hero">
      <span className="zx-hero-ring" />
      <span className="zx-hero-ring zx-hero-ring-2" />
      <span className="zx-hero-disc">
        <SurveyIcon id={t.icon} size={compact ? 40 : 64} />
      </span>
      {t.motifs.slice(0, compact ? 3 : 5).map((m, i) => (
        <span
          key={m}
          className="zx-hero-chip"
          style={{ left: `${CHIP_SPOTS[i]![0]}%`, top: `${CHIP_SPOTS[i]![1]}%`, ['--i' as string]: i }}
        >
          <SurveyIcon id={m} size={compact ? 16 : 22} />
        </span>
      ))}
    </div>
  );
}

/** Short facts under the welcome heading: time needed and confidentiality. */
function WelcomeFacts({ e, timeLabel, audience }: { e: Experience; timeLabel?: string; audience?: string }) {
  return (
    <ul className="zx-bw-facts" data-testid="welcome-facts">
      {e.minutes ? (
        <li>
          <SurveyIcon id="clock" size={16} />
          {timeLabel ?? `About ${e.minutes} minute${e.minutes === 1 ? '' : 's'}`}
        </li>
      ) : null}
      <li>
        <SurveyIcon id="lock" size={16} />
        Confidential
      </li>
      {audience ? (
        <li>
          <SurveyIcon id="users" size={16} />
          {audience}
        </li>
      ) : null}
    </ul>
  );
}

/**
 * The branded welcome page (used by SurveyIntroPage when the survey has a brand design). Seven layouts; the
 * author's own picture (welcome image) replaces the topic art.
 */
export function BrandedWelcome({
  e,
  title,
  text,
  image,
  lines,
  content,
  startLabel,
  onStart,
  disabled,
  style,
}: {
  e: Experience;
  title: string;
  text?: string;
  image?: ReactNode;
  lines: string[];
  content?: ReactNode;
  startLabel: string;
  onStart: () => void;
  disabled?: boolean;
  style?: React.CSSProperties;
}) {
  const layout = welcomeLayoutOf(e);
  const brand = panelBrand(e.panel);
  const audience = panelAudience(e.panel, e.audience);
  const art = layout === 'minimal' ? null : (image ?? (e.hero ? <TopicHero topic={e.topic} /> : null));
  return (
    <section
      className={`zx-intro zx-bw zx-bw-${layout}`}
      style={style}
      data-testid="survey-intro"
      data-layout={layout}
      data-panel={e.panel}
      data-audience={audience?.id}
      aria-labelledby="zx-intro-title"
    >
      {/* The panel logo and topic are in the survey header right above (SurveyHeader), so they are not repeated here. */}
      <div className="zx-bw-hero">
        <div className="zx-bw-copy">
          <h1 className="zx-intro-title" id="zx-intro-title">
            {title}
          </h1>
          {text ? <p className="zx-welcome">{text}</p> : null}
          <WelcomeFacts e={e} audience={audience && brand ? `${brand.name} ${audience.name.toLowerCase()}` : undefined} />
        </div>
        {art ? <div className="zx-bw-art">{art}</div> : null}
      </div>
      {content}
      {lines.length ? (
        <ol className="zx-bw-steps" data-testid="survey-instructions">
          {lines.map((l, i) => (
            <li key={i} style={{ ['--i' as string]: i }}>
              <span className="zx-bw-step-n">{i + 1}</span>
              <span>{l}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <div className="zx-bw-start">
        <button type="button" className="zx-button zx-intro-start" onClick={onStart} disabled={disabled}>
          {startLabel}
          <SurveyIcon id="arrow-right" size={18} />
        </button>
      </div>
      <p className="zx-bw-privacy" data-testid="welcome-privacy">
        <SurveyIcon id="shield-check" size={15} />
        <span>
          {e.privacyNote || defaultPrivacyNote(e)}
          {brand ? (
            <>
              {' '}
              Questions? <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
            </>
          ) : null}
        </span>
      </p>
    </section>
  );
}

/** Panel logo and floating topic motifs above the end page badge. */
export function BrandedEndTop({ e }: { e: Experience }) {
  const t = SURVEY_TOPICS[e.topic];
  return (
    <div className="zx-be-top" data-testid="branded-end">
      {e.panel !== 'none' ? <PanelLogo panel={e.panel} /> : null}
      <div className="zx-be-motifs" aria-hidden="true">
        {t.motifs.slice(0, 4).map((m, i) => (
          <span key={m} className="zx-hero-chip" style={{ ['--i' as string]: i }}>
            <SurveyIcon id={m} size={16} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** Support line at the bottom of branded end pages. */
export function BrandedEndFoot({ e }: { e: Experience }) {
  const brand = panelBrand(e.panel);
  return (
    <p className="zx-be-foot">
      <SurveyIcon id="shield-check" size={14} />
      <span>
        {e.privacyNote || defaultPrivacyNote(e)}
        {brand ? (
          <>
            {' '}
            <a href={brand.website} target="_blank" rel="noopener noreferrer">
              {brand.website.replace(/^https:\/\/(www\.)?/, '')}
            </a>
          </>
        ) : null}
      </span>
    </p>
  );
}

/** Section band on a page with a title: a picture in a tinted chip beside the title. */
export function sectionIconFor(e: Experience, title: string, chosen?: string): string {
  if (chosen && ICON_SHAPES[chosen]) return chosen;
  const list = SURVEY_TOPICS[e.topic].sections;
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return list[h % list.length]!;
}

function svgUri(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** The faint repeating topic pattern: three motif icons on a 160 px tile. */
function patternUri(topic: TopicId, color: string): string {
  const t = SURVEY_TOPICS[topic];
  const ids = [t.icon, ...t.motifs].slice(0, 3);
  const spots: Array<[number, number, number]> = [
    [18, 22, -12],
    [98, 60, 10],
    [40, 118, 4],
  ];
  const body = ids
    .map((id, i) => {
      const [x, y, rot] = spots[i]!;
      return `<g transform="translate(${x} ${y}) rotate(${rot} 12 12)">${ICON_SHAPES[id] ?? ''}</g>`;
    })
    .join('');
  return svgUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`,
  );
}

/** Styles of the brand design for one survey (added only when it has one). */
export function experienceCss(e: Experience, theme?: Theme): string {
  const audience = panelAudience(e.panel, e.audience);
  const accent = theme?.accent ?? audience?.accent ?? '#2f5bea';
  const accent2 = theme?.accent2 ?? audience?.accent2 ?? accent;
  const ink = theme?.text ?? audience?.ink ?? '#1b1f2a';
  const parts = [`.zx-root{--zx-accent2:${accent2};--zx-ink:${ink};position:relative;isolation:isolate}`, EXPERIENCE_CSS];
  if (e.topicPattern) {
    parts.push(
      `.zx-root::after{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;background-image:${patternUri(e.topic, accent)};background-size:160px 160px;opacity:.07}`,
    );
  }
  return parts.join('\n');
}

const EXPERIENCE_CSS = `
.zx-icon{display:inline-block;flex:none;vertical-align:middle}
.zx-panel-logo{display:block;height:40px;width:auto;max-width:200px;object-fit:contain}
.zx-brand-header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 14px}
.zx-brand-header .zx-panel-logo{height:32px}
.zx-brand-header .zx-topic-tag{display:inline-flex;align-items:center;gap:6px;font-size:.78rem;font-weight:600;color:var(--zx-accent);background:var(--zx-accent-soft);padding:5px 10px;border-radius:999px;white-space:nowrap}
/* hero art */
.zx-hero-art{position:relative;width:100%;max-width:300px;aspect-ratio:1;margin:0 auto}
.zx-hero-compact{max-width:180px}
.zx-hero-ring{position:absolute;inset:12%;border-radius:50%;border:1.5px dashed color-mix(in srgb,var(--zx-accent) 35%,transparent);animation:zx-spin 40s linear infinite}
.zx-hero-ring-2{inset:0;border-style:solid;border-color:color-mix(in srgb,var(--zx-accent2) 18%,transparent);animation-duration:70s;animation-direction:reverse}
.zx-hero-disc{position:absolute;inset:26%;border-radius:50%;display:grid;place-items:center;color:#fff;background:radial-gradient(circle at 30% 25%,color-mix(in srgb,#fff 28%,var(--zx-accent)),var(--zx-accent) 55%,color-mix(in srgb,var(--zx-accent) 70%,#000));box-shadow:0 18px 40px -12px color-mix(in srgb,var(--zx-accent) 60%,transparent),inset 0 -6px 14px color-mix(in srgb,#000 18%,transparent);animation:zx-pop-in .6s cubic-bezier(.2,.9,.3,1.3) both}
.zx-hero-chip{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:14px;display:grid;place-items:center;background:var(--zx-card,#fff);color:var(--zx-accent2);box-shadow:0 10px 24px -10px color-mix(in srgb,var(--zx-ink) 40%,transparent),0 0 0 1px color-mix(in srgb,var(--zx-ink) 8%,transparent);animation:zx-float 6s ease-in-out infinite,zx-fade-in .5s ease-out both;animation-delay:calc(var(--i) * -1.3s),calc(.15s + var(--i) * .08s)}
.zx-hero-compact .zx-hero-chip{width:32px;height:32px;margin:-16px 0 0 -16px;border-radius:10px}
@keyframes zx-spin{to{transform:rotate(360deg)}}
@keyframes zx-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-8px)}}
@keyframes zx-fade-in{from{opacity:0}to{opacity:1}}
@keyframes zx-pop-in{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:none}}
@keyframes zx-rise-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
/* branded welcome */
.zx-bw{gap:20px}
.zx-bw-top{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:40px}
.zx-bw-audience{font-size:.76rem;font-weight:600;letter-spacing:.02em;color:var(--zx-muted);border:1px solid var(--zx-border);padding:5px 11px;border-radius:999px;white-space:nowrap}
.zx-bw-hero{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr);gap:24px;align-items:center}
.zx-bw-copy{display:flex;flex-direction:column;gap:12px;min-width:0;animation:zx-rise-in .45s ease-out both}
.zx-bw-kicker{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;margin:0;font-size:.78rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--zx-accent)}
.zx-bw .zx-intro-title{font-size:clamp(1.6rem,3.6cqi,2.35rem);line-height:1.15;letter-spacing:-.015em;color:var(--zx-ink)}
.zx-bw .zx-welcome{font-size:1.02rem;line-height:1.55;margin:0}
.zx-bw-facts{list-style:none;margin:4px 0 0;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.zx-bw-facts li{display:inline-flex;align-items:center;gap:6px;font-size:.84rem;font-weight:600;color:var(--zx-ink);background:var(--zx-accent-soft);padding:7px 12px;border-radius:999px}
.zx-bw-facts .zx-icon{color:var(--zx-accent)}
.zx-bw-art{min-width:0;display:flex;justify-content:center}
.zx-bw-art .zx-welcome-figure{margin:0;width:100%}
.zx-bw-art .zx-welcome-img{max-height:300px;width:100%;object-fit:cover;border-radius:var(--zx-radius)}
.zx-bw-steps{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}
.zx-bw-steps li{display:flex;gap:12px;align-items:flex-start;padding:14px;border-radius:calc(var(--zx-radius) * .8);background:color-mix(in srgb,var(--zx-card) 86%,var(--zx-accent-soft));border:1px solid var(--zx-border);line-height:1.45;animation:zx-rise-in .4s ease-out both;animation-delay:calc(.2s + var(--i) * .07s)}
.zx-bw-step-n{flex:none;width:26px;height:26px;border-radius:50%;display:grid;place-items:center;font-size:.8rem;font-weight:700;color:var(--zx-on-accent,#fff);background:var(--zx-accent)}
.zx-bw-start{display:flex;justify-content:flex-start}
.zx-bw .zx-intro-start{display:inline-flex;align-items:center;justify-content:center;gap:10px;font-size:1.05rem;padding:14px 30px;min-width:220px;box-shadow:0 12px 26px -12px color-mix(in srgb,var(--zx-accent) 80%,transparent);transition:transform .15s ease,box-shadow .15s ease}
.zx-bw .zx-intro-start:hover{transform:translateY(-2px);box-shadow:0 16px 30px -12px color-mix(in srgb,var(--zx-accent) 85%,transparent)}
.zx-bw .zx-intro-start .zx-icon{transition:transform .2s ease}
.zx-bw .zx-intro-start:hover .zx-icon{transform:translateX(4px)}
.zx-bw-privacy{display:flex;align-items:flex-start;gap:8px;margin:0;font-size:.8rem;line-height:1.5;color:var(--zx-muted)}
.zx-bw-privacy .zx-icon{margin-top:2px;color:var(--zx-accent)}
.zx-bw-privacy a{color:var(--zx-accent)}
/* layouts */
.zx-bw-classic .zx-bw-hero{grid-template-columns:1fr;text-align:center}
.zx-bw-classic .zx-bw-art{order:-1}.zx-bw-classic .zx-hero-art{max-width:200px}
.zx-bw-classic .zx-bw-kicker{align-self:center}.zx-bw-classic .zx-bw-facts{justify-content:center}.zx-bw-classic .zx-bw-start{justify-content:center}
.zx-bw-friendly{background:radial-gradient(120% 80% at 100% 0%,color-mix(in srgb,var(--zx-accent2) 14%,transparent),transparent 60%),radial-gradient(90% 70% at 0% 100%,color-mix(in srgb,var(--zx-accent) 10%,transparent),transparent 60%);border-radius:var(--zx-radius);padding:clamp(16px,3cqi,28px);margin:-6px}
.zx-bw-friendly .zx-hero-disc{background:radial-gradient(circle at 30% 25%,color-mix(in srgb,#fff 30%,var(--zx-accent2)),var(--zx-accent2) 50%,var(--zx-accent))}
.zx-bw-corporate .zx-bw-hero{background:linear-gradient(120deg,var(--zx-ink),color-mix(in srgb,var(--zx-ink) 70%,var(--zx-accent)));color:#fff;border-radius:var(--zx-radius);padding:clamp(20px,4cqi,36px)}
.zx-bw-corporate .zx-intro-title,.zx-bw-corporate .zx-welcome{color:#fff}
.zx-bw-corporate .zx-welcome{opacity:.85}
.zx-bw-corporate .zx-bw-kicker{color:color-mix(in srgb,var(--zx-accent2) 60%,#fff)}
.zx-bw-corporate .zx-bw-facts li{background:rgba(255,255,255,.12);color:#fff}
.zx-bw-corporate .zx-bw-facts .zx-icon{color:#fff}
.zx-bw-corporate .zx-hero-ring{border-color:rgba(255,255,255,.3)}.zx-bw-corporate .zx-hero-ring-2{border-color:rgba(255,255,255,.14)}
.zx-bw-corporate .zx-hero-art{max-width:220px}
.zx-bw-minimal .zx-bw-hero{grid-template-columns:1fr}
.zx-bw-minimal .zx-intro-title{font-size:clamp(1.8rem,4.4cqi,2.8rem);font-weight:700}
.zx-bw-minimal .zx-bw-steps li{background:none;border:0;border-left:2px solid var(--zx-accent);border-radius:0;padding:4px 0 4px 14px}
.zx-bw-minimal .zx-bw-step-n{display:none}
.zx-bw-editorial .zx-bw-top{border-bottom:1px solid var(--zx-border);padding-bottom:14px}
.zx-bw-editorial .zx-bw-hero{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}
.zx-bw-editorial .zx-intro-title{font-family:Georgia,"Times New Roman",serif;font-weight:500;font-size:clamp(1.8rem,4.2cqi,2.7rem);letter-spacing:-.02em}
.zx-bw-editorial .zx-bw-kicker{letter-spacing:.16em}
.zx-bw-editorial .zx-bw-art{border-left:1px solid var(--zx-border);padding-left:20px}
.zx-bw-editorial .zx-bw-steps{grid-template-columns:1fr;gap:0}
.zx-bw-editorial .zx-bw-steps li{background:none;border:0;border-top:1px solid var(--zx-border);border-radius:0;padding:12px 0}
.zx-bw-interactive .zx-bw-hero{background:linear-gradient(135deg,var(--zx-accent),var(--zx-accent2));color:#fff;border-radius:calc(var(--zx-radius) * 1.2);padding:clamp(20px,4cqi,36px);position:relative;overflow:hidden}
.zx-bw-interactive .zx-bw-hero::before{content:"";position:absolute;width:320px;height:320px;right:-80px;top:-120px;border-radius:50%;background:rgba(255,255,255,.12)}
.zx-bw-interactive .zx-intro-title,.zx-bw-interactive .zx-welcome,.zx-bw-interactive .zx-bw-kicker{color:#fff;position:relative}
.zx-bw-interactive .zx-bw-facts li{background:rgba(255,255,255,.18);color:#fff}.zx-bw-interactive .zx-bw-facts .zx-icon{color:#fff}
.zx-bw-interactive .zx-hero-disc{background:rgba(255,255,255,.2);box-shadow:inset 0 0 0 2px rgba(255,255,255,.5)}
.zx-bw-interactive .zx-hero-ring{border-color:rgba(255,255,255,.45)}.zx-bw-interactive .zx-hero-ring-2{border-color:rgba(255,255,255,.2)}
.zx-bw-interactive .zx-intro-start{animation:zx-breathe 2.6s ease-in-out 1.2s 3}
@keyframes zx-breathe{0%,100%{transform:none}50%{transform:scale(1.04)}}
.zx-bw-industry .zx-bw-hero{background:color-mix(in srgb,var(--zx-accent-soft) 70%,var(--zx-card));border:1px solid color-mix(in srgb,var(--zx-accent) 18%,var(--zx-border));border-radius:var(--zx-radius);padding:clamp(18px,3.5cqi,32px)}
.zx-bw-industry .zx-bw-art{position:relative}
@container zx (max-width:620px){
  .zx-bw-hero,.zx-bw-editorial .zx-bw-hero{grid-template-columns:1fr}
  .zx-bw-art{order:-1}
  .zx-hero-art{max-width:190px}
  .zx-bw-editorial .zx-bw-art{border-left:0;padding-left:0}
  .zx-bw .zx-intro-start{width:100%;min-width:0}
  .zx-bw-top .zx-panel-logo{height:32px}
}
/* branded end page */
.zx-be-top{display:flex;flex-direction:column;align-items:center;gap:10px;margin-bottom:4px}
.zx-be-motifs{display:flex;gap:10px;justify-content:center}
.zx-be-motifs .zx-hero-chip{position:static;margin:0;width:34px;height:34px;border-radius:11px}
.zx-be-foot{display:flex;align-items:flex-start;justify-content:center;gap:6px;margin:18px 0 0;font-size:.78rem;color:var(--zx-muted);line-height:1.5;text-align:center}
.zx-be-foot a{color:var(--zx-accent)}
/* section band */
.zx-section-band{display:flex;gap:14px;align-items:center;padding:14px 16px;margin:0 0 18px;border-radius:calc(var(--zx-radius) * .9);background:linear-gradient(100deg,var(--zx-accent-soft),color-mix(in srgb,var(--zx-card) 70%,var(--zx-accent-soft)));border:1px solid color-mix(in srgb,var(--zx-accent) 14%,var(--zx-border));animation:zx-rise-in .35s ease-out both}
.zx-section-band .zx-section-chip{flex:none;width:46px;height:46px;border-radius:14px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,var(--zx-accent),var(--zx-accent2))}
.zx-section-band .zx-title{margin:0;color:var(--zx-ink);font-size:1.12rem;font-weight:700}
.zx-section-band .zx-page-desc{margin:2px 0 0}
/* answer icons */
.zx-opt-icon{flex:none;width:34px;height:34px;border-radius:10px;display:grid;place-items:center;color:var(--zx-accent);background:var(--zx-accent-soft);transition:background .15s,color .15s,transform .15s}
.zx-opt-letter{font-size:.82rem;font-weight:700}
.zx-option.zx-selected .zx-opt-icon{background:var(--zx-accent);color:var(--zx-on-accent,#fff);transform:scale(1.06)}
.zx-option:hover .zx-opt-icon{transform:scale(1.06)}
.zx-card-options .zx-opt-icon{width:48px;height:48px;border-radius:14px}
`;
