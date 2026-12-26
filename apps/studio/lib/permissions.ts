import type { Me } from './api';

/** Issue #145: the permission checkboxes (same keys as apps/api/src/auth/permissions.ts). */
export const PERMISSIONS = [
  ['survey.create', 'Add new surveys'],
  ['survey.edit', 'Edit surveys (questions, design, settings, vendors)'],
  ['survey.publish', 'Publish surveys and change their status'],
  ['survey.delete', 'Delete and archive surveys'],
  ['data.export', 'Download data and exports'],
  ['reportal.manage', 'Share reportal links'],
] as const;
export type Permission = (typeof PERMISSIONS)[number][0];
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map(([k]) => k);

/** Whether the signed-in member may do this. Viewers never change anything; admins may do everything. */
export function can(me: Me | null | undefined, p: Permission): boolean {
  if (!me) return false;
  if (me.role === 'ADMIN') return true;
  if (me.role !== 'PROGRAMMER') return false;
  return me.permissions ? me.permissions.includes(p) : true;
}
