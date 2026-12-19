import { describe, expect, it } from 'vitest';
import { headOf, headTotals, payableSummary } from './bill-heads.ts';

const line = (category: string, quantity: number, unitPriceMinor: number, taxMinor = 0, discountMinor = 0) => ({
  category,
  quantity,
  unitPriceMinor,
  taxMinor,
  discountMinor,
  totalMinor: quantity * unitPriceMinor - discountMinor + taxMinor,
});

describe('bill heads', () => {
  it('maps categories to heads, unknown ones to Miscellaneous', () => {
    expect(headOf('CONSULTATION')).toBe('DOCTOR');
    expect(headOf('DOCTOR_VISIT')).toBe('DOCTOR');
    expect(headOf('LAB_TEST')).toBe('LAB');
    expect(headOf('OTHER')).toBe('MISC');
    expect(headOf('SOMETHING_NEW')).toBe('MISC');
  });

  it('groups lines by head in print order with subtotals that add up to the bill', () => {
    const lines = [
      line('PHARMACY', 10, 200, 100),
      line('ROOM', 3, 150_000),
      line('INJECTION_IV', 2, 5_000, 600),
      line('PHARMACY', 1, 1_000, 50, 100),
      line('DOCTOR_VISIT', 3, 80_000),
      line('CONSULTATION', 1, 50_000),
      line('IMPLANT', 1, 2_500_000),
      line('OTHER', 1, 500),
    ];
    const heads = headTotals(lines);
    expect(heads.map((h) => h.head)).toEqual(['ROOM', 'DOCTOR', 'PHARMACY', 'INJECTION_IV', 'IMPLANT', 'MISC']);
    expect(heads.find((h) => h.head === 'PHARMACY')).toMatchObject({
      label: 'Medicines',
      itemCount: 2,
      grossMinor: 3_000,
      discountMinor: 100,
      taxMinor: 150,
      totalMinor: 3_050,
    });
    expect(heads.find((h) => h.head === 'DOCTOR')).toMatchObject({ itemCount: 2, totalMinor: 290_000 });
    expect(heads.reduce((sum, h) => sum + h.totalMinor, 0)).toBe(lines.reduce((sum, l) => sum + l.totalMinor, 0));
  });

  it('splits the total into payer share, deposit, other payments and what the patient still pays', () => {
    expect(payableSummary({ totalMinor: 1_000_000, payerShareMinor: 700_000, creditedMinor: 0, depositAppliedMinor: 200_000, paidMinor: 250_000 })).toEqual({
      totalMinor: 1_000_000,
      payerShareMinor: 700_000,
      creditedMinor: 0,
      patientShareMinor: 300_000,
      depositAppliedMinor: 200_000,
      otherPaidMinor: 50_000,
      patientPayableMinor: 50_000,
    });
    expect(payableSummary({ totalMinor: 100, payerShareMinor: 0, creditedMinor: 0, depositAppliedMinor: 500, paidMinor: 500 }).patientPayableMinor).toBe(0);
  });
});
