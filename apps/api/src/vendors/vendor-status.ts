/**
 * Sampling status of a vendor (ADR 0067). Hold and Closed turn new respondents from the vendor away at
 * entry; respondents already in the survey can finish.
 */
export const VENDOR_STATUSES = ['ACTIVE', 'HOLD', 'CLOSED'] as const;
export type VendorSamplingStatus = (typeof VENDOR_STATUSES)[number];

/** A vendor's sampling status; vendors made before the status existed are active. */
export function vendorStatus(v: { status?: string | null }): VendorSamplingStatus {
  return v.status === 'HOLD' || v.status === 'CLOSED' ? v.status : 'ACTIVE';
}
