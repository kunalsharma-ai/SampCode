import { describe, expect, it } from 'vitest';
import { offerCost, offerRowFor, offerTarget, readOffers, vendorOfferGaps, vendorOfferSchema } from './vendor-offer.js';

const de = { country: 'DE', language: 'de', targetGroup: 'Gen pop', loi: 20, ir: 10, cpi: 9, completes: 100 };
const fr = { country: 'FR', language: null, targetGroup: null, loi: 15, ir: 30, cpi: 4.5, completes: 50 };

describe('vendor offer', () => {
  it('validates and normalises rows', () => {
    const o = vendorOfferSchema.parse({ contactPerson: ' Anna ', offers: [{ country: 'de', cpi: 9.005, completes: 100 }] });
    expect(o.contactPerson).toBe('Anna');
    expect(o.offers[0]).toMatchObject({ country: 'DE', cpi: 9.01, completes: 100, loi: null, ir: null });
  });

  it('refuses the same country twice', () => {
    expect(vendorOfferSchema.safeParse({ offers: [{ country: 'DE' }, { country: 'de' }] }).success).toBe(false);
  });

  it('names what the add form still needs', () => {
    expect(vendorOfferGaps({ contactPerson: '', offers: [] })).toEqual(["vendor's contact person", 'at least one country row']);
    expect(vendorOfferGaps({ contactPerson: 'Anna', offers: [{ ...de, cpi: null, completes: 0 }] })).toEqual([
      'CPI for DE',
      'completes for DE',
    ]);
    expect(vendorOfferGaps({ contactPerson: 'Anna', offers: [de, fr] })).toEqual([]);
  });

  it('adds up targets and costs per country', () => {
    expect(offerTarget([de, fr])).toBe(150);
    expect(offerTarget([])).toBeNull();
    expect(offerRowFor([de, fr], 'fr')).toBe(fr);
    expect(offerRowFor([de, fr], 'IT')).toBeNull();
    expect(offerRowFor([{ ...de, country: '' }], 'IT')?.cpi).toBe(9);
    expect(offerCost([de, fr], { DE: 10, FR: 4, IT: 2 })).toEqual({ cost: 108, priced: 14, unpriced: 2, cpi: 7.71 });
    expect(offerCost([de], {})).toEqual({ cost: 0, priced: 0, unpriced: 0, cpi: 9 });
  });

  it('reads stored JSON leniently', () => {
    expect(readOffers([de, { country: 5 }, null])).toHaveLength(1);
    expect(readOffers('x')).toEqual([]);
  });
});
