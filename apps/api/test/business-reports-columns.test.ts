/**
 * Reports: the Columns row follows the filters (Kunal 2026-12-31). Pure rules, no database.
 */
import { describe, expect, it } from 'vitest';
import {
  DIRECT_VENDOR,
  FILTER_COLUMNS,
  KIND_COLUMNS,
  KIND_FILTERS,
  REPORT_KINDS,
  syncColumns,
} from '../src/business-reports/business-reports.service';

const defaults = (k: (typeof REPORT_KINDS)[number]) => KIND_COLUMNS[k].defaults;

describe('report columns follow the filters', () => {
  it('keeps the defaults when nothing is picked', () => {
    for (const k of REPORT_KINDS) expect(syncColumns(k, defaults(k), {})).toEqual(defaults(k));
  });

  it('only names columns and filters each report offers', () => {
    for (const k of REPORT_KINDS)
      for (const [key, rule] of Object.entries(FILTER_COLUMNS[k])) {
        const filter = key === 'vendors:direct' ? 'vendors' : key;
        expect(KIND_FILTERS[k], `${k}: ${key}`).toContain(filter);
        for (const c of [...(rule?.add ?? []), ...(rule?.drop ?? [])]) expect(KIND_COLUMNS[k].all, `${k}: ${key} ${c}`).toContain(c);
      }
  });

  it('project manager and sales person picks show their columns (ADR 0089)', () => {
    expect(syncColumns('overall', defaults('overall'), { projectManagers: ['Priya Nair'] })).toContain('projectManager');
    expect(syncColumns('client', defaults('client'), { salesPeople: ['u1'] })).toContain('salesPerson');
  });

  it('every report changes its columns for at least one filter', () => {
    for (const k of REPORT_KINDS) expect(Object.keys(FILTER_COLUMNS[k]).length).toBeGreaterThan(0);
  });

  it('overall: a vendor pick shows the vendor side, the survey link alone drops vendor ID and payout', () => {
    const v = syncColumns('overall', defaults('overall'), { vendors: ['some-vendor'] });
    expect(v).toEqual(expect.arrayContaining(['vendorCode', 'surveyName', 'terminate', 'quotaFull', 'payout', 'costPerClick']));
    expect(v).not.toContain('revenue');
    // New text columns sit with the other text columns, before the numbers.
    expect(v.indexOf('vendorCode')).toBeLessThan(v.indexOf('clicks'));

    const d = syncColumns('overall', defaults('overall'), { vendors: [DIRECT_VENDOR] });
    expect(d).not.toContain('vendorCode');
    expect(d).not.toContain('payout');
    expect(d).not.toContain('costPerClick');
    expect(d).toContain('revenue');
  });

  it('overall: survey link plus a sample option (the screenshot) shows the sample option column', () => {
    const c = syncColumns('overall', defaults('overall'), { vendors: [DIRECT_VENDOR], categories: ['B2C'] });
    expect(c).toContain('category');
    expect(c).not.toContain('payout');
  });

  it('an added column wins over a dropped one when two filters disagree', () => {
    // Client adds profit; survey link alone drops profit-per-click but not profit.
    const c = syncColumns('vendor', defaults('vendor'), { vendors: [DIRECT_VENDOR] });
    expect(c).not.toContain('profit');
    const overall = syncColumns('overall', defaults('overall'), { clients: ['x'], vendors: ['y'] });
    expect(overall).toContain('profit');
    expect(overall).not.toContain('revenue'); // dropped by vendor, not added by client
  });

  it('starts from the member’s own columns, never adds twice', () => {
    const base = ['clientName', 'complete', 'surveyName'];
    const c = syncColumns('overall', base, { projects: ['p'] });
    expect(c.filter((x) => x === 'surveyName')).toHaveLength(1);
    expect(c.slice(0, 4)).toEqual(['clientName', 'complete', 'surveyName', 'surveyStatus']);
  });

  it('per-respondent reports add the matching detail columns', () => {
    expect(syncColumns('conversion', defaults('conversion'), { countries: ['IN'] })).toContain('country');
    expect(syncColumns('conversion', defaults('conversion'), { conversionStatuses: ['CONVERTED'] })).toContain('conversionStatus');
    const clicks = syncColumns('clicks', defaults('clicks'), { vendors: [DIRECT_VENDOR] });
    expect(clicks).not.toContain('vid');
    expect(clicks).not.toContain('vendorCode');
  });
});
