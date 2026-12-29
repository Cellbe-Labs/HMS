import { describe, expect, it } from 'vitest';
import { backOutGst, freeUnits, marginPercent, priceSale, unitPriceFor } from './pharmacy.pricing.ts';

const base = { medicinePriceMinor: 1000, taxPercent: 12, mrpMinor: 1120, markdownPercent: 0, source: 'MEDICINE_PRICE' as const, mrpIncludesGst: true, listOverrideMinor: null, listPercent: 0 };

describe('unitPriceFor', () => {
  it('keeps the medicine price by default', () => {
    expect(unitPriceFor(base)).toEqual({ unitMinor: 1000, source: 'MEDICINE_PRICE', inclusive: false });
  });
  it('backs GST out of the batch MRP', () => {
    expect(unitPriceFor({ ...base, source: 'BATCH_MRP' })).toEqual({ unitMinor: 1000, source: 'BATCH_MRP_INCL_GST', inclusive: true });
    expect(backOutGst(1120, 12)).toEqual({ taxableMinor: 1000, taxMinor: 120 });
  });
  it('uses the MRP as it is when it does not include GST, and falls back without an MRP', () => {
    expect(unitPriceFor({ ...base, source: 'BATCH_MRP', mrpIncludesGst: false }).unitMinor).toBe(1120);
    expect(unitPriceFor({ ...base, source: 'BATCH_MRP', mrpMinor: 0 }).source).toBe('MEDICINE_PRICE');
  });
  it('applies the price list and then the markdown, and stops being exact', () => {
    const r = unitPriceFor({ ...base, source: 'BATCH_MRP', listPercent: 10, markdownPercent: 20 });
    expect(r).toEqual({ unitMinor: 720, source: 'BATCH_MRP_INCL_GST', inclusive: false });
    expect(unitPriceFor({ ...base, listOverrideMinor: 500, listPercent: 10 }).unitMinor).toBe(500);
  });
});

describe('an MRP-inclusive line', () => {
  it('costs the customer exactly the MRP', () => {
    const unit = backOutGst(1999, 12).taxableMinor;
    const priced = priceSale([{ grossMinor: 3 * unit, lineDiscountMinor: 0, taxPercent: 12, inclusiveGrossMinor: 3 * 1999 }], {});
    expect(priced.totalMinor).toBe(3 * 1999);
  });
  it('goes back to normal GST once a discount is taken', () => {
    const priced = priceSale([{ grossMinor: 1000, lineDiscountMinor: 100, taxPercent: 12, inclusiveGrossMinor: 1120 }], {});
    expect(priced.taxMinor).toBe(108);
  });
});

describe('schemes and margin', () => {
  it('gives free units for every whole buy quantity', () => {
    expect(freeUnits(9, 10, 1)).toBe(0);
    expect(freeUnits(10, 10, 1)).toBe(1);
    expect(freeUnits(25, 10, 2)).toBe(4);
  });
  it('works margin on the selling price', () => {
    expect(marginPercent(1000, 800)).toBe(20);
    expect(marginPercent(1000, null)).toBeNull();
    expect(marginPercent(0, 100)).toBeNull();
  });
});
