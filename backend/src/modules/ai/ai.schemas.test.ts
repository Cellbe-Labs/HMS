import { describe, expect, it } from 'vitest';
import { consultDraft, dischargeDraft, labExplanation } from './ai.schemas.ts';

const text = (n: number) => 'x'.repeat(n);

describe('ai schemas: a draft longer than its form accepts is refused', () => {
  it('discharge sections at 8000', () => {
    const draft = { finalDiagnosis: '', treatmentGiven: '', conditionAtDischarge: '', followUpAdvice: '', medicinesAdvice: '' };
    expect(dischargeDraft.safeParse({ ...draft, treatmentGiven: text(8000) }).success).toBe(true);
    expect(dischargeDraft.safeParse({ ...draft, treatmentGiven: text(8001) }).success).toBe(false);
  });

  it('consult fields at the OPD note limits', () => {
    const draft = { complaints: '', examination: '', diagnosis: '', advice: '' };
    expect(consultDraft.safeParse({ ...draft, complaints: text(4001) }).success).toBe(false);
    expect(consultDraft.safeParse({ ...draft, diagnosis: text(1001) }).success).toBe(false);
    expect(consultDraft.safeParse({ ...draft, advice: text(2001) }).success).toBe(false);
  });

  it('a lab explanation at 8000', () => {
    expect(labExplanation.safeParse({ explanation: text(8001) }).success).toBe(false);
  });
});
