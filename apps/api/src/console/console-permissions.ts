/**
 * Who may do what in the SampCode Console (ADR 0101). An area has a "view" and, where there is something to change,
 * a "manage" permission. Four fixed roles cover the usual cases; CUSTOM takes the permissions picked for the person.
 */
export const CONSOLE_PERMISSIONS = [
  'clients.view',
  'clients.manage',
  'users.view',
  'users.manage',
  'plans.view',
  'plans.manage',
  'support.view',
  'support.manage',
  'settings.view',
  'settings.manage',
  'audit.view',
] as const;
export type ConsolePermission = (typeof CONSOLE_PERMISSIONS)[number];
/** Console administrators and the Console's own security are for owners only, so no one can raise their own rights. */
export type ConsoleNeed = ConsolePermission | 'owner' | 'signed-in';

export const CONSOLE_ROLES = ['OWNER', 'ADMIN', 'SUPPORT', 'VIEWER', 'CUSTOM'] as const;
export type ConsoleRole = (typeof CONSOLE_ROLES)[number];

const FIXED: Record<Exclude<ConsoleRole, 'CUSTOM'>, ConsolePermission[]> = {
  OWNER: [...CONSOLE_PERMISSIONS],
  ADMIN: [...CONSOLE_PERMISSIONS],
  SUPPORT: ['clients.view', 'users.view', 'support.view', 'support.manage'],
  VIEWER: CONSOLE_PERMISSIONS.filter((p) => p.endsWith('.view')),
};

/** A "manage" permission always brings its "view", or the person could change what they cannot see. */
export const withViews = (list: readonly string[]): ConsolePermission[] =>
  CONSOLE_PERMISSIONS.filter((p) => list.includes(p) || (p.endsWith('.view') && list.includes(p.replace('.view', '.manage'))));

export function permissionsOf(a: { role: string; permissions: string[] }): ConsolePermission[] {
  if (a.role === 'CUSTOM') return withViews(a.permissions);
  return FIXED[a.role as keyof typeof FIXED] ?? [];
}
