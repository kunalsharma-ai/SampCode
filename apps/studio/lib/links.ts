/**
 * Studio feedback V2: checks the end variable of an exit (redirect) link. The same rule runs on the
 * server in @zapx/redirect-core (endsWithIdParam / exitLinkProblem): a link must carry the respondent
 * id, either as a [UID] placeholder or as an empty id parameter at the end (…?uid=), which SampCode
 * fills in.
 */
export function exitLinkProblem(template: string): string | null {
  const t = template.trim();
  if (!t) return null;
  try {
    const u = new URL(t.replace(/\[[^\]]*\]/g, 'x'));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return 'Not a full http(s) link.';
  } catch {
    return 'Not a full http(s) link.';
  }
  if (/\[UID\]/i.test(t) || /[?&][A-Za-z0-9_.-]*id=$/i.test(t)) return null;
  return 'The respondent id is missing: add [UID] (e.g. ?uid=[UID]) or end the link with uid=.';
}
