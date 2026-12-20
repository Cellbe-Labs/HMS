import { describe, expect, it } from 'vitest';
import { correctResultBody, createLabOrderBody, createLabTestBody, enterResultsBody, labTestParameterInputSchema, updateLabTestBody } from './lab.schemas.ts';

const id = '00000000-0000-4000-8000-000000000001';
const many = <T>(n: number, item: T) => Array.from({ length: n }, () => item);
const parameter = { name: 'Haemoglobin' };

describe('lab schemas: bounds', () => {
  it('caps the parameters of a test, and the ranges of a parameter, at 200', () => {
    expect(createLabTestBody.safeParse({ serviceId: id, sampleType: 'BLOOD', parameters: many(200, parameter) }).success).toBe(true);
    expect(createLabTestBody.safeParse({ serviceId: id, sampleType: 'BLOOD', parameters: many(201, parameter) }).success).toBe(false);
    expect(updateLabTestBody.safeParse({ version: 1, parameters: many(201, parameter) }).success).toBe(false);
    expect(labTestParameterInputSchema.safeParse({ ...parameter, ranges: many(201, {}) }).success).toBe(false);
  });

  it('caps the tests and packages on an order at 200', () => {
    expect(createLabOrderBody.safeParse({ patientId: id, testIds: many(201, id) }).success).toBe(false);
    expect(createLabOrderBody.safeParse({ patientId: id, packageIds: many(201, id) }).success).toBe(false);
  });

  it('caps results at 200 per entry and a result value at 200 characters', () => {
    const result = { orderItemId: id, parameterId: id, value: '12.5' };
    expect(enterResultsBody.safeParse({ version: 1, results: many(201, result) }).success).toBe(false);
    expect(enterResultsBody.safeParse({ version: 1, results: [{ ...result, value: 'x'.repeat(201) }] }).success).toBe(false);
    expect(correctResultBody.safeParse({ version: 1, resultId: id, reason: 'Typo', value: 'x'.repeat(201) }).success).toBe(false);
  });
});
