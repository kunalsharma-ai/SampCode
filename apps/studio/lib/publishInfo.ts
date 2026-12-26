/** Publish fields of a survey row from GET /api/surveys (issue #144). */
export interface PublishFields {
  published: boolean;
  publishedAt: string | null;
  liveVersion?: number | null;
  lastPublishedAt?: string | null;
}

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** "Version 3 · 24 Dec 2026 (first 2 Dec 2026)", or "Not published yet". */
export function publishInfo(s: PublishFields): string {
  if (!s.published) return 'Not published yet';
  const last = s.lastPublishedAt ?? s.publishedAt;
  const parts = [s.liveVersion ? `Version ${s.liveVersion}` : 'Published', last ? day(last) : null].filter(Boolean).join(' · ');
  const first = s.publishedAt && last && day(s.publishedAt) !== day(last) ? ` (first ${day(s.publishedAt)})` : '';
  return parts + first;
}
