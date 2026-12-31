import type { StatusMap } from '@/components/RedirectRules';

/**
 * A company of the organization's list (Companies page, GET /api/companies): a client, a sample vendor,
 * or both (issue #134).
 */
export type CompanyKind = 'CLIENT' | 'VENDOR' | 'BOTH';
export const isClientKind = (k: CompanyKind) => k === 'CLIENT' || k === 'BOTH';
export const isVendorKind = (k: CompanyKind) => k === 'VENDOR' || k === 'BOTH';
export interface Company {
  id: string;
  kind: CompanyKind;
  name: string;
  code: string | null;
  contactName: string | null;
  /** Clients (ADR 0089): who runs this client's projects; a Reports filter. */
  projectManager: string | null;
  /** Clients (ADR 0089): the member marked as sales person who looks after this client; a Reports filter. */
  salesPersonId: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  country: string | null;
  notes: string | null;
  /** Company logo (Kunal 2026-12-31): a PNG, JPEG or WebP data URL, 200 KB at most. */
  logo?: string | null;
  staticUrls: StatusMap;
  statusWords: StatusMap;
  uidParam: string | null;
}

/** ADR 0089: names for the client form (GET /api/companies/people). */
export interface CompanyPeople {
  salesPeople: Array<{ id: string; name: string }>;
  members: string[];
}
