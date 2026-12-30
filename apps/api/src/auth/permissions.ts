/**
 * Issue #145: members with permissions picked as checkboxes. A programmer may be limited to some of these;
 * administrators always have all of them and viewers none (they stay read only). `null` stored on the member
 * means "everything the role allows" (every member before this change).
 */
export const PERMISSIONS = [
  ['survey.create', 'Add new surveys'],
  ['survey.edit', 'Edit surveys (questions, design, settings, vendors)'],
  ['survey.publish', 'Publish surveys and change their status'],
  ['survey.delete', 'Delete and archive surveys'],
  ['data.export', 'Download data and exports'],
  ['reportal.manage', 'Share reportal links'],
] as const;

export type Permission = (typeof PERMISSIONS)[number][0];
export const PERMISSION_KEYS = PERMISSIONS.map(([k]) => k) as [Permission, ...Permission[]];

/** The permissions a member really has: all for admins, none for viewers and interviewers, else the ticked ones. */
export function effectivePermissions(role: string, stored: unknown): Permission[] {
  if (role === 'ADMIN') return [...PERMISSION_KEYS];
  if (role !== 'PROGRAMMER') return [];
  if (!Array.isArray(stored)) return [...PERMISSION_KEYS];
  return PERMISSION_KEYS.filter((k) => stored.includes(k));
}

/** Stored form: null when every box is ticked (the role's default), else the ticked keys. */
export function storedPermissions(role: string, picked: readonly string[] | null | undefined): Permission[] | null {
  if (role !== 'PROGRAMMER' || !picked) return null;
  const keys = PERMISSION_KEYS.filter((k) => picked.includes(k));
  return keys.length === PERMISSION_KEYS.length ? null : keys;
}

const CREATE = new Set(['surveys', 'projects', 'projects/:projectId/surveys', 'surveys/:id/duplicate']);
const DELETE = new Set(['surveys/:id/archive', 'surveys/:id/restore', 'surveys/:id/permanent']);
const PUBLISH = new Set(['surveys/:id/publish', 'surveys/:id/status', 'projects/:id/status']);
/** POST routes under a survey that only read (analysis tables, logic check). */
const READ_ONLY_POSTS = [/^surveys\/:id\/analysis(\/|$)/, /^surveys\/:id\/check$/];

/**
 * The permission a request needs, from its method and route pattern (e.g. `surveys/:id/publish`), or null when
 * no checkbox governs it. Reads need none (survey access decides what a member sees), except response downloads.
 */
export function permissionForRoute(method: string, routePath: string): Permission | null {
  const path = routePath.replace(/^\/?api\//, '').replace(/\/$/, '');
  const m = method.toUpperCase();
  // Downloading responses is the one read that a checkbox governs.
  if (path === 'surveys/:id/export') return 'data.export';
  // Reports section downloads (ADR 0073) are data downloads too.
  if (/^business-reports\/:kind\/export\.(csv|xlsx)$/.test(path)) return 'data.export';
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  if (m === 'POST' && CREATE.has(path)) return 'survey.create';
  if ((m === 'DELETE' && (path === 'surveys/:id' || path === 'projects/:id')) || DELETE.has(path)) return 'survey.delete';
  if (PUBLISH.has(path)) return 'survey.publish';
  if (path === 'surveys/:id/jobs/export' || path === 'surveys/:id/reports' || path.startsWith('exports')) return 'data.export';
  if (path === 'surveys/:id/reportal') return 'reportal.manage';
  if (READ_ONLY_POSTS.some((r) => r.test(path))) return null;
  if (/^(surveys\/:id|projects\/:id|projects\/:projectId|vendors\/:id)(\/|$)/.test(path)) return 'survey.edit';
  return null;
}
