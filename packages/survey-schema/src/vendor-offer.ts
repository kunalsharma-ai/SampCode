/**
 * What a sample vendor is offered on a survey (ADR 0086), asked when the vendor is added: one row per survey
 * country with the target group, length of interview, incidence rate, cost per complete and completes wanted
 * from that vendor, plus the vendor's contact person and free notes. Shared by the API (validation, invoice
 * proposals) and the studio (add form, vendor cards), so both count targets and costs the same way.
 */
import { z } from 'zod';

const money = z
  .number()
  .min(0)
  .max(100_000)
  .transform((v) => Math.round(v * 100) / 100);

export const vendorOfferRowSchema = z.object({
  /** ISO country code of the survey country ('' = all countries, for a survey without a country list). */
  country: z
    .string()
    .trim()
    .max(10)
    .transform((v) => v.toUpperCase()),
  /** Language the vendor's sample answers in (BCP 47 tag, e.g. de, en-GB). */
  language: z
    .string()
    .trim()
    .max(20)
    .nullish()
    .transform((v) => v || null),
  /** Who the vendor should send, e.g. "Gen pop 18-65", "IT decision makers". */
  targetGroup: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  /** Length of interview offered, in minutes. */
  loi: z
    .number()
    .int()
    .min(1)
    .max(600)
    .nullish()
    .transform((v) => v ?? null),
  /** Incidence rate offered, in percent. */
  ir: z
    .number()
    .min(0.1)
    .max(100)
    .nullish()
    .transform((v) => (v == null ? null : Math.round(v * 10) / 10)),
  /** Cost per complete offered to the vendor (organization currency). */
  cpi: money.nullish().transform((v) => v ?? null),
  /** Completes wanted from this vendor in this country. */
  completes: z
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .nullish()
    .transform((v) => v ?? null),
});
export type VendorOfferRow = z.infer<typeof vendorOfferRowSchema>;

export const vendorOfferSchema = z
  .object({
    /** The person at the vendor who handles this survey. */
    contactPerson: z
      .string()
      .trim()
      .max(120)
      .nullish()
      .transform((v) => v || null),
    offers: z.array(vendorOfferRowSchema).max(100).default([]),
    offerNotes: z
      .string()
      .trim()
      .max(2000)
      .nullish()
      .transform((v) => v || null),
  })
  .superRefine((v, ctx) => {
    const seen = new Set<string>();
    v.offers.forEach((o, i) => {
      if (seen.has(o.country))
        ctx.addIssue({ code: 'custom', path: ['offers', i, 'country'], message: `${o.country || 'All countries'} is listed twice` });
      seen.add(o.country);
    });
  });
export type VendorOffer = z.infer<typeof vendorOfferSchema>;

/** What the add form insists on before a vendor joins a survey: a contact person, and a CPI and completes target per country. */
export function vendorOfferGaps(offer: { contactPerson?: string | null; offers?: VendorOfferRow[] | null }): string[] {
  const gaps: string[] = [];
  if (!offer.contactPerson?.trim()) gaps.push("vendor's contact person");
  const rows = offer.offers ?? [];
  if (!rows.length) gaps.push('at least one country row');
  for (const r of rows) {
    const where = r.country || 'all countries';
    if (r.cpi == null) gaps.push(`CPI for ${where}`);
    if (r.completes == null || r.completes < 1) gaps.push(`completes for ${where}`);
  }
  return gaps;
}

/** Completes wanted from the vendor over all its countries (null when no row has a target). */
export function offerTarget(rows: readonly VendorOfferRow[] | null | undefined): number | null {
  const withTarget = (rows ?? []).filter((r) => r.completes != null);
  return withTarget.length ? withTarget.reduce((t, r) => t + (r.completes ?? 0), 0) : null;
}

/** The offer row that applies to a respondent's country: the country's own row, else the all-countries row. */
export function offerRowFor(rows: readonly VendorOfferRow[] | null | undefined, country: string | null | undefined): VendorOfferRow | null {
  const list = rows ?? [];
  const cc = (country ?? '').toUpperCase();
  return list.find((r) => r.country === cc) ?? list.find((r) => r.country === '') ?? (list.length === 1 ? list[0]! : null);
}

/**
 * What the vendor is owed for its completes at the offered CPIs, with completes counted per country.
 * Completes in a country without an offer row (and no all-countries row) are counted in `unpriced`.
 * `cpi` is the average CPI per complete (cost / priced completes), for one-line invoice payouts.
 */
export function offerCost(
  rows: readonly VendorOfferRow[] | null | undefined,
  completesByCountry: Readonly<Record<string, number>>,
): { cost: number; priced: number; unpriced: number; cpi: number | null } {
  let cost = 0;
  let priced = 0;
  let unpriced = 0;
  for (const [country, n] of Object.entries(completesByCountry)) {
    const row = offerRowFor(rows, country);
    if (row?.cpi == null) unpriced += n;
    else {
      cost += Math.round(n * row.cpi * 100) / 100;
      priced += n;
    }
  }
  cost = Math.round(cost * 100) / 100;
  const single = (rows ?? []).filter((r) => r.cpi != null);
  const cpi = priced ? Math.round((cost / priced) * 100) / 100 : single.length === 1 ? single[0]!.cpi : null;
  return { cost, priced, unpriced, cpi };
}

/** Parse a stored offers JSON value leniently (rows that no longer validate are dropped, never thrown). */
export function readOffers(value: unknown): VendorOfferRow[] {
  if (!Array.isArray(value)) return [];
  const out: VendorOfferRow[] = [];
  for (const v of value) {
    const r = vendorOfferRowSchema.safeParse(v);
    if (r.success) out.push(r.data);
  }
  return out;
}
