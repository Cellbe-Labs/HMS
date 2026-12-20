import { describe, expect, it } from 'vitest';
import {
  createIpdAdmissionSchema,
  createIpdDischargeSummarySchema,
  createIpdMedicationOrderSchema,
  createIpdNoteSchema,
  listAdmissionsQuery,
  markIpdDoseErrorSchema,
  markIpdNoteErrorSchema,
  recordIpdMedicationDoseSchema,
  stopIpdMedicationOrderSchema,
  transferIpdBedSchema,
} from './ipd.schemas.ts';

const id = '00000000-0000-4000-8000-000000000001';
const text = (n: number) => 'x'.repeat(n);

describe('ipd schemas: text bounds', () => {
  it('caps the admission search at 100', () => {
    expect(listAdmissionsQuery.safeParse({ search: text(101) }).success).toBe(false);
  });

  it('caps the admission reason at 4000 and its source at 200', () => {
    const admission = { patientId: id, admittingDoctorId: id, bedId: id, reason: 'Fever' };
    expect(createIpdAdmissionSchema.safeParse(admission).success).toBe(true);
    expect(createIpdAdmissionSchema.safeParse({ ...admission, reason: text(4001) }).success).toBe(false);
    expect(createIpdAdmissionSchema.safeParse({ ...admission, source: text(201) }).success).toBe(false);
    expect(createIpdAdmissionSchema.safeParse({ ...admission, depositMinor: 1_000_000_001 }).success).toBe(false);
  });

  it('caps notes and reasons at 4000', () => {
    expect(transferIpdBedSchema.safeParse({ toBedId: id, notes: text(4001) }).success).toBe(false);
    expect(createIpdNoteSchema.safeParse({ kind: 'ROUND', note: text(4001) }).success).toBe(false);
    expect(markIpdNoteErrorSchema.safeParse({ reason: text(4001) }).success).toBe(false);
    expect(stopIpdMedicationOrderSchema.safeParse({ reason: text(4001) }).success).toBe(false);
    expect(recordIpdMedicationDoseSchema.safeParse({ dueTime: '2026-12-20T09:00:00Z', status: 'HELD', notes: text(4001) }).success).toBe(false);
    expect(markIpdDoseErrorSchema.safeParse({ reason: text(4001) }).success).toBe(false);
  });

  it('caps medicine, dose, route and frequency at 200 and instructions at 4000', () => {
    const order = { medicine: 'Ceftriaxone', dose: '1 g', frequency: 'BD', startDate: '2026-12-20' };
    expect(createIpdMedicationOrderSchema.safeParse(order).success).toBe(true);
    for (const field of ['medicine', 'dose', 'route', 'frequency']) {
      expect(createIpdMedicationOrderSchema.safeParse({ ...order, [field]: text(201) }).success).toBe(false);
    }
    expect(createIpdMedicationOrderSchema.safeParse({ ...order, instructions: text(4001) }).success).toBe(false);
  });

  it('caps each discharge summary section at 8000', () => {
    const summary = { finalDiagnosis: 'Dengue', treatmentGiven: 'Fluids', conditionAtDischarge: 'Stable' };
    expect(createIpdDischargeSummarySchema.safeParse({ ...summary, finalDiagnosis: text(8000) }).success).toBe(true);
    for (const field of ['finalDiagnosis', 'treatmentGiven', 'conditionAtDischarge', 'followUpAdvice', 'medicinesAdvice']) {
      expect(createIpdDischargeSummarySchema.safeParse({ ...summary, [field]: text(8001) }).success).toBe(false);
    }
  });
});
