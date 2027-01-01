import { describe, expect, it } from 'vitest';

import { assertValueFits } from './lab-helpers.ts';

describe('assertValueFits', () => {
  const measured = { name: 'Haemoglobin', defaultNormalLow: 12, defaultNormalHigh: 16, ranges: [] } as never;
  const text = { name: 'Remarks', defaultNormalLow: null, defaultNormalHigh: null, ranges: [] } as never;
  it('refuses text and negative numbers for a measured parameter', () => {
    expect(() => assertValueFits(measured, 'abc')).toThrow(/Enter a number/);
    expect(() => assertValueFits(measured, '-5')).toThrow(/cannot be negative/);
    expect(() => assertValueFits(measured, '13.5')).not.toThrow();
  });
  it('lets a text parameter take any text', () => {
    expect(() => assertValueFits(text, 'Clear')).not.toThrow();
  });
});
