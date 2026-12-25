/**
 * Project status and category labels, used on the project page (/projects/<id>) and in All surveys.
 * Issue #141: the studio has no project list or New project form any more (surveys are filed by client);
 * each survey's project still holds its vendors, redirects and member access.
 */
export const PROJECT_STATUS_TABS = [
  ['ALL', 'All'],
  ['DRAFT', 'Draft'],
  ['UNDER_APPROVAL', 'Under approval'],
  ['APPROVED', 'Approved'],
  ['RUNNING', 'Live'],
  ['PAUSED', 'Hold'],
  ['COMPLETED', 'Completed'],
] as const;
export const projectStatusLabel = (s: string) => PROJECT_STATUS_TABS.find(([k]) => k === s)?.[1] ?? s;

export const PROJECT_CATEGORIES = [
  ['B2B', 'B2B'],
  ['B2C', 'B2C'],
  ['HEALTHCARE', 'Healthcare'],
] as const;
export const projectCategoryLabel = (c: string | null | undefined) => PROJECT_CATEGORIES.find(([k]) => k === c)?.[1] ?? null;
