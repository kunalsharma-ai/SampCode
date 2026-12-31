/**
 * Survey link previews (Kunal 2026-12-31). When a survey link is shared in WhatsApp, email, Slack, Teams or a
 * panel app, the app's link reader (a crawler that does not run JavaScript) reads Open Graph tags from the page.
 * The respondent runtime is a static single-page app, so the runtime's nginx sends those readers (recognised by
 * user agent) to this page instead: the welcome page heading (or survey title), the welcome text and the
 * welcome picture. People are sent on to the survey itself. Only what a respondent would see on the first
 * screen is shown; never the internal survey name, client or status.
 */
import type { Request, Response } from 'express';
import { introPageOf, type SurveyDefinition } from '@zapx/survey-schema';
import type { PrismaService } from '../common/prisma.service';
import { config } from '../config';

export interface LinkPreview {
  title: string;
  description: string;
  image: string | null;
  url: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Plain text from the welcome text (it may hold simple HTML or markdown-like marks), cut to a short line. */
const plain = (s: string, max: number) => {
  const t = s
    .replace(/<[^>]*>/g, ' ')
    .replace(/[*_#>`]+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

export async function linkPreviewOf(prisma: PrismaService, idOrSlug: string): Promise<LinkPreview> {
  const base = config().RUNTIME_BASE_URL.replace(/\/$/, '');
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(idOrSlug) ? idOrSlug : '';
  const fallback: LinkPreview = {
    title: 'Survey',
    description: 'You are invited to take part in a short survey.',
    image: null,
    url: `${base}/s/${safeId}`,
  };
  if (!safeId) return fallback;
  const survey =
    (await prisma.survey.findFirst({ where: { id: safeId, deletedAt: null }, select: { id: true, liveVersionId: true } })) ??
    (/^[a-z0-9-]{3,60}$/.test(safeId)
      ? await prisma.survey.findFirst({ where: { slug: safeId, deletedAt: null }, select: { id: true, liveVersionId: true } })
      : null);
  // Only a published survey is described; a draft's test link stays generic.
  if (!survey?.liveVersionId) return fallback;
  const version = await prisma.surveyVersion.findUnique({ where: { id: survey.liveVersionId }, select: { definition: true } });
  if (!version) return fallback;
  const def = version.definition as unknown as SurveyDefinition;
  const intro = introPageOf(def);
  const title = plain(intro?.title?.trim() || def.title || 'Survey', 120) || 'Survey';
  const description = plain(def.welcome ?? '', 200) || fallback.description;
  let image: string | null = null;
  if (def.welcomeImage?.id && /^[A-Za-z0-9_-]{10,64}$/.test(def.welcomeImage.id)) {
    const m = await prisma.mediaAsset.findFirst({
      where: { id: def.welcomeImage.id, surveyId: survey.id, deletedAt: null },
      select: { id: true, contentType: true },
    });
    if (m && /^image\/(png|jpeg|webp|gif)$/.test(m.contentType)) image = `${base}/api/public/media/${m.id}`;
  }
  return { title, description, image, url: `${base}/s/${safeId}` };
}

export function linkPreviewHtml(p: LinkPreview): string {
  const tags = [
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="Survey" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${esc(p.url)}" />`,
    `<meta name="description" content="${esc(p.description)}" />`,
    `<meta name="twitter:card" content="${p.image ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${esc(p.title)}" />`,
    `<meta name="twitter:description" content="${esc(p.description)}" />`,
    ...(p.image
      ? [`<meta property="og:image" content="${esc(p.image)}" />`, `<meta name="twitter:image" content="${esc(p.image)}" />`]
      : []),
  ];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="robots" content="noindex" />
<title>${esc(p.title)}</title>
${tags.join('\n')}
<meta http-equiv="refresh" content="0;url=${esc(p.url)}" />
</head>
<body><p><a href="${esc(p.url)}">${esc(p.title)}</a></p></body>
</html>`;
}

export async function serveLinkPreview(prisma: PrismaService, req: Request, res: Response) {
  const html = linkPreviewHtml(await linkPreviewOf(prisma, String(req.params.surveyId ?? '')));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src *; style-src 'none'");
  res.status(200).send(html);
}
