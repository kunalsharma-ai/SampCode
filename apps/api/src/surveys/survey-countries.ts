/**
 * Multi-country surveys (Kunal, 2026-12-26, ADR 0061). Stored in `Survey.countries`.
 *
 * A survey can run in several countries. Adding a country needs no redirect links of its own: every
 * vendor's end links work in every country, and a vendor can get its own end links for one country
 * when that country needs them (the vendor's `countryRedirects`, which already win over its common links).
 *
 * - `linkMode`: `COMMON` gives one link for all countries (the country comes from the link's `cc=` when
 *   the vendor adds it, else from the respondent's location when the edge network reports it).
 *   `PER_COUNTRY` gives each country its own links, which carry `cc=<country>`.
 * - `list`: the survey's countries, each with the vendors that may send respondents there and an
 *   optional target of completes (shown against the real completes, not enforced as a quota).
 *
 * With countries set, a live respondent from a country that is not in the list, or sent by a vendor
 * that is not in that country's list, is screened out (terminate), so the vendor gets its terminate
 * redirect. Test links are never turned away. A survey without countries works as before.
 */
import { z } from 'zod';
import type { Prisma } from '@zapx/db';
import { findCountry } from '@zapx/survey-schema';
import type { PrismaService } from '../common/prisma.service';

export type CountryLinkMode = 'COMMON' | 'PER_COUNTRY';

export interface SurveyCountry {
  /** ISO 3166-1 alpha-2 code, upper case (DE). */
  code: string;
  /** Completes wanted in this country, or null. */
  target: number | null;
  /** Vendors (ids) that may send respondents to this country. */
  vendorIds: string[];
}

export interface SurveyCountries {
  linkMode: CountryLinkMode;
  list: SurveyCountry[];
}

export const MAX_SURVEY_COUNTRIES = 100;

export const countriesUpdateSchema = z.object({
  linkMode: z.enum(['COMMON', 'PER_COUNTRY']),
  list: z
    .array(
      z.object({
        code: z
          .string()
          .trim()
          .transform((v) => v.toUpperCase())
          .refine((v) => /^[A-Z]{2}$/.test(v) && !!findCountry(v), 'Choose a country from the list'),
        target: z.number().int().min(1).max(10_000_000).nullable().default(null),
        vendorIds: z.array(z.string().min(1).max(64)).max(200).default([]),
      }),
    )
    .max(MAX_SURVEY_COUNTRIES, `Up to ${MAX_SURVEY_COUNTRIES} countries`)
    .refine((l) => new Set(l.map((c) => c.code)).size === l.length, 'Each country can be added once'),
});

/** Lenient reader for the stored JSON: unknown shapes mean "no countries". */
export function readCountries(raw: unknown): SurveyCountries {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { linkMode?: unknown; list?: unknown };
  const list: SurveyCountry[] = [];
  if (Array.isArray(o.list)) {
    for (const c of o.list as Array<Record<string, unknown>>) {
      const code = typeof c?.code === 'string' ? c.code.toUpperCase() : '';
      if (!/^[A-Z]{2}$/.test(code) || list.some((x) => x.code === code)) continue;
      list.push({
        code,
        target: typeof c.target === 'number' && c.target > 0 ? Math.floor(c.target) : null,
        vendorIds: Array.isArray(c.vendorIds) ? c.vendorIds.filter((v): v is string => typeof v === 'string') : [],
      });
    }
  }
  return { linkMode: o.linkMode === 'PER_COUNTRY' ? 'PER_COUNTRY' : 'COMMON', list };
}

/** English name of a country code (DE -> Germany). */
export function countryName(code: string): string {
  return findCountry(code)?.name ?? code;
}

export type CountryEntry =
  { ok: true; country: string | null } | { ok: false; country: string; reason: 'country_not_in_survey' | 'vendor_not_in_country' };

/**
 * Which country a new respondent belongs to and whether they may enter. `cc` is the link's country,
 * `geo` the country the edge network reported (used when the link has none).
 */
export function countryEntry(
  cfg: SurveyCountries,
  cc: string | undefined,
  geo: string | null | undefined,
  vendorId: string | null,
): CountryEntry {
  const fromLink = cc?.trim().toUpperCase();
  const country = (fromLink && /^[A-Z]{2,3}$/.test(fromLink) ? fromLink : null) ?? (geo ? geo.toUpperCase() : null);
  if (!cfg.list.length || !country) return { ok: true, country };
  const entry = cfg.list.find((c) => c.code === country);
  if (!entry) return { ok: false, country, reason: 'country_not_in_survey' };
  if (vendorId && !entry.vendorIds.includes(vendorId)) return { ok: false, country, reason: 'vendor_not_in_country' };
  return { ok: true, country };
}

/**
 * Every survey is launched in at least one country (ADR 0064), so a vendor added to a project afterwards
 * would be screened out in every country it is not listed in. A new vendor therefore joins every country
 * of the project's surveys, the same way a new country starts with all of the survey's vendors. It can be
 * taken out of a country in Vendors & redirects › Countries.
 */
export async function addVendorToSurveyCountries(store: PrismaService, tenantId: string, projectId: string, vendorId: string) {
  const surveys = await store.survey.findMany({ where: { tenantId, projectId, deletedAt: null }, select: { id: true, countries: true } });
  for (const s of surveys) {
    const cfg = readCountries(s.countries);
    if (!cfg.list.length) continue;
    const list = cfg.list.map((c) => (c.vendorIds.includes(vendorId) ? c : { ...c, vendorIds: [...c.vendorIds, vendorId] }));
    await store.survey.update({ where: { id: s.id }, data: { countries: { ...cfg, list } as unknown as Prisma.InputJsonValue } });
  }
}
