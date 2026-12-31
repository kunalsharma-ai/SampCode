/**
 * 2026-12-31 UI redesign: every area of the studio has its own colour pair (aurora.css
 * `[data-section]`). This maps an address to its area. Visual only.
 */
export type SectionId =
  | 'dashboard'
  | 'surveys'
  | 'companies'
  | 'library'
  | 'calls'
  | 'automation'
  | 'reports'
  | 'users'
  | 'settings'
  | 'support'
  | 'super-admin'
  | 'account';

const PREFIXES: Array<[string, SectionId]> = [
  ['/super-admin', 'super-admin'],
  ['/surveys', 'surveys'],
  ['/projects', 'surveys'],
  ['/companies', 'companies'],
  ['/library', 'library'],
  ['/calls', 'calls'],
  ['/automation', 'automation'],
  ['/reports', 'reports'],
  ['/settings/users', 'users'],
  ['/settings', 'settings'],
  ['/appearance', 'settings'],
  ['/support', 'support'],
  ['/account', 'account'],
];

export function sectionFor(path: string): SectionId {
  if (path === '/' || path === '') return 'dashboard';
  for (const [prefix, id] of PREFIXES) if (path === prefix || path.startsWith(`${prefix}/`)) return id;
  return 'dashboard';
}

