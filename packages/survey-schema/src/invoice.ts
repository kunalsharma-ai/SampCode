/**
 * Invoice totals (ADR 0070). Shared by the API and the studio (pure functions), so the studio preview, the PDF and the Excel file show the same
 * numbers. Every amount is rounded to cents at each line, the way an accountant writes it down.
 */
export interface InvoiceLine {
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface VendorPayout {
  vendorId: string | null;
  name: string;
  completes: number;
  /** Cost per complete owed to the vendor. */
  cpi: number;
  paid: boolean;
}

export interface InvoiceAmounts {
  billing: 'PER_COMPLETE' | 'FIXED';
  completes: number;
  ratePerComplete: number;
  fixedFee: number;
  extraLines: InvoiceLine[];
  discountPercent: number;
  taxPercent: number;
  vendorPayouts: VendorPayout[];
}

export interface InvoiceTotals {
  /** The lines as they print: the main fieldwork line first, then the extra lines. */
  lines: Array<InvoiceLine & { amount: number }>;
  subtotal: number;
  discount: number;
  taxable: number;
  tax: number;
  total: number;
  /** What the vendors are owed, and the margin left after paying them (before tax). */
  vendorCost: number;
  vendorUnpaid: number;
  margin: number;
  /** Margin as a share of the taxable amount, 0-100 (null when nothing is billed). */
  marginPercent: number | null;
}

/** Round to cents (half away from zero, without float surprises such as 1.005). */
export const cents = (n: number): number => {
  if (!Number.isFinite(n)) return 0;
  const sign = n < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(n) * 100 + 1e-7)) / 100;
};

export function invoiceTotals(a: InvoiceAmounts, mainDescription = 'Fieldwork'): InvoiceTotals {
  const main: InvoiceLine =
    a.billing === 'FIXED'
      ? { description: `${mainDescription} (fixed fee)`, quantity: 1, unitPrice: a.fixedFee }
      : { description: `${mainDescription}: completes`, quantity: a.completes, unitPrice: a.ratePerComplete };
  const lines = [main, ...a.extraLines].map((l) => ({ ...l, amount: cents(l.quantity * l.unitPrice) }));
  const subtotal = cents(lines.reduce((s, l) => s + l.amount, 0));
  const discount = cents((subtotal * a.discountPercent) / 100);
  const taxable = cents(subtotal - discount);
  const tax = cents((taxable * a.taxPercent) / 100);
  const total = cents(taxable + tax);
  const vendorCost = cents(a.vendorPayouts.reduce((s, v) => s + cents(v.completes * v.cpi), 0));
  const vendorUnpaid = cents(a.vendorPayouts.filter((v) => !v.paid).reduce((s, v) => s + cents(v.completes * v.cpi), 0));
  const margin = cents(taxable - vendorCost);
  return {
    lines,
    subtotal,
    discount,
    taxable,
    tax,
    total,
    vendorCost,
    vendorUnpaid,
    margin,
    marginPercent: taxable > 0 ? Math.round((margin / taxable) * 1000) / 10 : null,
  };
}

export const PAYMENT_TERMS = ['DUE_ON_RECEIPT', 'NET_15', 'NET_30', 'NET_45', 'NET_60', 'CUSTOM'] as const;
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];
export const PAYMENT_TERMS_LABEL: Record<PaymentTerms, string> = {
  DUE_ON_RECEIPT: 'Due on receipt',
  NET_15: 'Net 15',
  NET_30: 'Net 30',
  NET_45: 'Net 45',
  NET_60: 'Net 60',
  CUSTOM: 'Custom date',
};

/** The due date the terms give from the issue date (CUSTOM keeps the typed date). */
export function dueDateFor(terms: PaymentTerms, issue: Date | null, typed: Date | null): Date | null {
  if (terms === 'CUSTOM') return typed;
  if (!issue) return null;
  const days = terms === 'DUE_ON_RECEIPT' ? 0 : Number(terms.slice(4));
  return new Date(issue.getTime() + days * 86_400_000);
}

/** "USD 1,234.50" style, with the currency code first so any currency prints the same way. */
export const money = (n: number, currency: string): string =>
  `${currency} ${cents(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Next invoice number after the organization's highest INV-<year>-<n>. */
export function nextInvoiceNumber(existing: string[], year: number): string {
  const prefix = `INV-${year}-`;
  let max = 0;
  for (const n of existing) {
    if (!n.startsWith(prefix)) continue;
    const v = Number(n.slice(prefix.length));
    if (Number.isInteger(v) && v > max) max = v;
  }
  return `${prefix}${String(max + 1).padStart(4, '0')}`;
}
