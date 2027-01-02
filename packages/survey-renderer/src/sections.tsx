/**
 * Section cover (ADR 0105): a page can open with a cover screen (icon, a short line, the page title and
 * description) before its questions. With a panel brand it uses the brand colours and the topic's section
 * icons; without one, the survey theme. Motion is off for people who prefer reduced motion.
 */
import { SURVEY_TOPICS } from '@zapx/survey-schema';
import { ICON_SHAPES } from './icon-data';
import { SurveyIcon, sectionIconFor, useExperience } from './experience';

export function SectionCover({
  title,
  description,
  image,
  icon,
  kicker,
  startLabel,
  onStart,
  disabled,
  mediaUrl = (id: string) => `/api/public/media/${encodeURIComponent(id)}`,
}: {
  title?: string;
  description?: string;
  image?: { id: string; alt?: string };
  icon?: string;
  kicker: string;
  startLabel: string;
  onStart: () => void;
  disabled?: boolean;
  mediaUrl?: (id: string) => string;
}) {
  const experience = useExperience();
  const chosen = icon && ICON_SHAPES[icon] ? icon : undefined;
  const iconId = experience ? sectionIconFor(experience, title ?? '', chosen) : (chosen ?? SURVEY_TOPICS.general.sections[0]!);
  return (
    <section className="zx-cover" data-testid="section-cover" aria-labelledby="zx-cover-title">
      <style>{COVER_CSS}</style>
      <div className="zx-cover-art" aria-hidden="true">
        <span className="zx-cover-ring" />
        <span className="zx-cover-ring zx-cover-ring-2" />
        <span className="zx-cover-disc">
          <SurveyIcon id={iconId} size={44} />
        </span>
      </div>
      <p className="zx-cover-kicker">{kicker}</p>
      <h1 className="zx-cover-title" id="zx-cover-title">
        {title}
      </h1>
      {description ? <p className="zx-cover-desc">{description}</p> : null}
      {image ? <img className="zx-cover-img" src={mediaUrl(image.id)} alt={image.alt ?? ''} /> : null}
      <button
        type="button"
        className="zx-button zx-cover-start"
        onClick={onStart}
        disabled={disabled}
        data-testid="section-cover-start"
        autoFocus
      >
        {startLabel}
        <span aria-hidden="true"> →</span>
      </button>
    </section>
  );
}

export const COVER_CSS = `
.zx-cover{display:flex;flex-direction:column;align-items:center;text-align:center;gap:10px;padding:28px 8px 12px;animation:zx-cover-in .45s ease-out both}
.zx-cover-art{position:relative;width:132px;height:132px;display:grid;place-items:center;margin-bottom:6px}
.zx-cover-ring{position:absolute;inset:0;border-radius:50%;border:2px solid color-mix(in srgb,var(--zx-accent) 28%,transparent);animation:zx-cover-pulse 2.8s ease-out infinite}
.zx-cover-ring-2{animation-delay:1.4s}
.zx-cover-disc{position:relative;width:96px;height:96px;border-radius:30px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,var(--zx-accent),var(--zx-accent2,var(--zx-accent)));box-shadow:0 14px 30px -12px color-mix(in srgb,var(--zx-accent) 60%,transparent);transform:rotate(-6deg)}
.zx-cover-disc .zx-icon{transform:rotate(6deg)}
.zx-cover-kicker{margin:0;font-size:.8rem;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:var(--zx-accent)}
.zx-cover-title{margin:0;font-size:clamp(1.5rem,4.5vw,2.1rem);line-height:1.2;color:var(--zx-ink,var(--zx-text));overflow-wrap:anywhere}
.zx-cover-desc{margin:0;max-width:34rem;color:var(--zx-muted);font-size:1.02rem;line-height:1.55;white-space:pre-line}
.zx-cover-img{max-width:min(100%,420px);max-height:220px;object-fit:contain;border-radius:calc(var(--zx-radius) * .8);margin-top:6px}
.zx-cover-start{margin-top:14px;min-width:180px}
@keyframes zx-cover-in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes zx-cover-pulse{0%{transform:scale(.72);opacity:.9}100%{transform:scale(1.18);opacity:0}}
@media (prefers-reduced-motion:reduce){.zx-cover,.zx-cover-ring{animation:none}.zx-cover-ring-2{display:none}}
`;
