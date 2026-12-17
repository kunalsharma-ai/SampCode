import type { StatusMap } from '@/components/RedirectRules';

/** A client or vendor of the organization's company list (Companies page, GET /api/companies). */
export type CompanyKind = 'CLIENT' | 'VENDOR';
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
}
