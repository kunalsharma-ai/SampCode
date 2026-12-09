/** URL templates and return-URL safety checks. */

export interface TemplateValues {
  /** Respondent id from the vendor. */
  UID: string;
  /** Vendor code. */
  VID: string;
  /** Country code. */
  CC: string;
  /** Status word after mapping. */
  STATUS: string;
  /** SampCode response id. */
  RID: string;
}

/**
 * Fill [UID] [VID] [CC] [STATUS] [RID] and [param:name] (case-insensitive). Every value is
 * URL-encoded, so a respondent-controlled value can never change the URL's structure.
 */
export function fillTemplate(template: string, values: TemplateValues, params: Record<string, string> = {}): string {
  // Studio feedback V2: panels often give exit links that end with the respondent id parameter left
  // empty ("…/complete?uid=" or "…&rid="), expecting the id to be added at the end. Without a [UID]
  // placeholder such a link gets the respondent id appended.
  if (endsWithIdParam(template)) template = `${template}[UID]`;
  return template.replace(/\[(UID|VID|CC|STATUS|RID|param:[A-Za-z0-9_.-]{1,64})\]/gi, (_, key: string) => {
    if (key.toLowerCase().startsWith('param:')) return encodeURIComponent(params[key.slice(6)] ?? '');
    return encodeURIComponent(values[key.toUpperCase() as keyof TemplateValues] ?? '');
  });
}

/** Does the link end with an empty id parameter (uid=, id=, rid=, pid=, respondent_id=…) and have no [UID]? */
export function endsWithIdParam(template: string): boolean {
  return !/\[UID\]/i.test(template) && /[?&][A-Za-z0-9_.-]*id=$/i.test(template);
}

/**
 * Studio feedback V2: checks the end variable of an exit (redirect) link: it must carry the
 * respondent id, as a [UID] placeholder or as an empty id parameter at the end. Returns a problem or null.
 */
export function exitLinkProblem(template: string): string | null {
  if (!template.trim()) return null;
  if (!parseHttpUrl(template.replace(/\[[^\]]*\]/g, 'x'))) return 'Not a full http(s) link.';
  if (/\[UID\]/i.test(template) || endsWithIdParam(template)) return null;
  return 'The respondent id is missing: add [UID] (e.g. ?uid=[UID]) or end the link with uid= so the panel knows who finished.';
}

/** Parse an absolute http(s) URL without credentials, or return null. */
export function parseHttpUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  return url;
}

/** Is this an http(s) URL whose host is one of the allowed hosts (or a subdomain of one)? */
export function isAllowedReturnUrl(raw: string, allowedHosts: string[]): boolean {
  const url = parseHttpUrl(raw);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return allowedHosts.some((h) => {
    const allowed = h.trim().toLowerCase();
    return allowed !== '' && (host === allowed || host.endsWith(`.${allowed}`));
  });
}

export function appendQuery(url: string, key: string, value: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}
