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

/** Round 2 (Kunal 2026-12-31): one plain line under each section's page title, saying what the area is for. */
export const SECTION_TAGLINE: Partial<Record<SectionId, string>> = {
  surveys: 'Every survey in one place: find one, filter the list and open it.',
  companies: 'Your clients and sample vendors. Click a name to open its dashboard.',
  library: 'Questions and surveys you saved, ready to use again.',
  calls: 'Phone surveys and the calls your interviewers make.',
  automation: 'Rules that do routine work for you when something happens.',
  reports: 'Numbers across all your surveys, ready to download.',
  users: 'Who is on your team and what each person can do.',
  settings: 'How SampCode works for your organization.',
  support: 'Guides, answers and a chat with our team.',
  account: 'Your details, your plan and your password.',
  'super-admin': 'Every organization on this SampCode installation.',
};
