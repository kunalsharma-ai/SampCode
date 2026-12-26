/** Survey category (issue #133), kept on the record behind each survey. */
export const PROJECT_CATEGORIES = [
  ['B2B', 'B2B'],
  ['B2C', 'B2C'],
  ['HEALTHCARE', 'Healthcare'],
] as const;
export const projectCategoryLabel = (c: string | null | undefined) => PROJECT_CATEGORIES.find(([k]) => k === c)?.[1] ?? null;
