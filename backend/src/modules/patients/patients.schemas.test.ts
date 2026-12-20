import { describe, expect, it } from 'vitest';
import { mergePatientsBody, openFileQuery } from './patients.schemas.ts';

describe('patients schemas: bounds', () => {
  it('caps the typed MRN on a merge at 200', () => {
    const merge = { keepPatientId: '00000000-0000-4000-8000-000000000001', mergePatientId: '00000000-0000-4000-8000-000000000002', reason: 'Same person', keepVersion: 1, mergeVersion: 1 };
    expect(mergePatientsBody.safeParse({ ...merge, confirmMrn: 'MRN-1' }).success).toBe(true);
    expect(mergePatientsBody.safeParse({ ...merge, confirmMrn: 'x'.repeat(201) }).success).toBe(false);
  });

  it('accepts only true or false for download', () => {
    expect(openFileQuery.safeParse({ download: 'true' }).success).toBe(true);
    expect(openFileQuery.safeParse({}).success).toBe(true);
    expect(openFileQuery.safeParse({ download: 'yes' }).success).toBe(false);
  });
});
