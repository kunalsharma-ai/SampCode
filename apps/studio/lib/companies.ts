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
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  country: string | null;
  notes: string | null;
  staticUrls: StatusMap;
  statusWords: StatusMap;
  uidParam: string | null;
  /** Clients: default survey title and footer for their new surveys (issue #135). */
  surveyTitle?: string | null;
  surveyFooter?: string | null;
}
