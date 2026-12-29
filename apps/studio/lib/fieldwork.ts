/**
 * Shapes and number formatting for GET /surveys/:id/fieldwork, shared by the full Fieldwork
 * panel (Quality & fieldwork tab) and the pinned fieldwork strip under the survey top bar.
 */
export interface FieldworkSummary {
  starts: number;
  counts: Record<string, number>;
  incidence: number | null;
  completionRate: number | null;
  medianLoiSeconds: number | null;
  averageQualityScore: number | null;
  pendingReview: number;
  rejectedInReview: number;
}
export interface Fieldwork {
  total: FieldworkSummary;
  vendors: Array<{ vendor: string; summary: FieldworkSummary }>;
  dropOff: Array<{ pageId: string; count: number }>;
  modes: { cawi: number; capi: number; cati?: number };
}

export const pct = (n: number | null) => (n === null ? '—' : `${n}%`);
export const loi = (s: number | null) => (s === null ? '—' : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);

/** Fired on window after the full Fieldwork panel reloads, so the pinned strip shows the same numbers. */
export const FIELDWORK_LOADED_EVENT = 'sampcode:fieldwork-loaded';
