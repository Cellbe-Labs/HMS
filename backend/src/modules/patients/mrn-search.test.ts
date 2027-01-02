import { describe, expect, it } from 'vitest';
import { looksLikeMrn } from './mrn-search.ts';

describe('looksLikeMrn', () => {
  it('accepts a full MRN', () => {
    expect(looksLikeMrn('MRN-2026-000042')).toBe(true);
    expect(looksLikeMrn('uhid-000042')).toBe(true);
  });
  it('rejects names, phone numbers and partial text', () => {
    expect(looksLikeMrn('Anita Sharma')).toBe(false);
    expect(looksLikeMrn('9000000000')).toBe(false);
    expect(looksLikeMrn('MRN')).toBe(false);
    expect(looksLikeMrn('Mary-Ann')).toBe(false);
  });
});
