import { describe, expect, it } from 'vitest';
import {
  admitFormSchema,
  dischargeFormSchema,
  dischargeSummaryFormSchema,
  reasonSchema,
} from './ipd-schemas';

describe('dischargeSummaryFormSchema', () => {
  const filled = {
    finalDiagnosis: 'Pneumonia',
    treatmentGiven: 'IV antibiotics',
    conditionAtDischarge: 'Stable',
    medicinesAdvice: '',
    followUpAdvice: ' ',
  };

  it('needs diagnosis, treatment and condition', () => {
    const result = dischargeSummaryFormSchema.safeParse({
      ...filled,
      finalDiagnosis: ' ',
      treatmentGiven: '',
      conditionAtDischarge: '',
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toEqual([
      'finalDiagnosis',
      'treatmentGiven',
      'conditionAtDischarge',
    ]);
  });

  it('sends empty advice as null', () => {
    expect(dischargeSummaryFormSchema.parse(filled)).toMatchObject({
      medicinesAdvice: null,
      followUpAdvice: null,
    });
  });
});

describe('dischargeFormSchema', () => {
  it('needs a reason when a balance is unpaid', () => {
    const result = dischargeFormSchema.safeParse({ balanceDueMinor: 150000, unpaidReason: '  ' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['unpaidReason']);
    expect(
      dischargeFormSchema.parse({
        balanceDueMinor: 150000,
        unpaidReason: ' Insurance claim pending ',
      }),
    ).toEqual({
      unpaidReason: 'Insurance claim pending',
      disposition: 'NORMAL',
      referralTo: null,
      dispositionNote: null,
    });
  });

  it('sends no reason when the bill is paid', () => {
    expect(dischargeFormSchema.parse({ balanceDueMinor: 0, unpaidReason: 'typed anyway' })).toEqual(
      {
        unpaidReason: null,
        disposition: 'NORMAL',
        referralTo: null,
        dispositionNote: null,
      },
    );
  });

  it('requires destination facility when disposition is REFERRED_OUT', () => {
    const missing = dischargeFormSchema.safeParse({
      balanceDueMinor: 0,
      unpaidReason: '',
      disposition: 'REFERRED_OUT',
      referralTo: '  ',
    });
    expect(missing.success).toBe(false);
    expect(missing.error?.issues[0]?.path).toEqual(['referralTo']);
    expect(
      dischargeFormSchema.parse({
        balanceDueMinor: 0,
        unpaidReason: '',
        disposition: 'REFERRED_OUT',
        referralTo: 'Apex Hospital',
        dispositionNote: 'ICU transfer',
      }),
    ).toEqual({
      unpaidReason: null,
      disposition: 'REFERRED_OUT',
      referralTo: 'Apex Hospital',
      dispositionNote: 'ICU transfer',
    });
  });
});

const localNow = (offsetMs = 0) => {
  const d = new Date(Date.now() + offsetMs);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};

describe('admitFormSchema', () => {
  const filled = {
    patientId: 'pat-1',
    admittingDoctorId: 'user-1',
    bedId: 'bed-1',
    reason: ' Pneumonia ',
    admittedAt: localNow(),
    source: 'DIRECT' as const,
    deposit: '',
    depositMode: 'CASH' as const,
  };

  it('sends the admission time as an instant, and refuses one in the future or over a week back', () => {
    expect(admitFormSchema.parse(filled).admittedAt).toMatch(/Z$/);
    expect(
      admitFormSchema.safeParse({ ...filled, admittedAt: localNow(2 * 3600_000) }).error?.issues[0]
        ?.message,
    ).toMatch(/future/);
    expect(
      admitFormSchema.safeParse({ ...filled, admittedAt: localNow(-8 * 24 * 3600_000) }).error
        ?.issues[0]?.message,
    ).toMatch(/7 days/);
    expect(admitFormSchema.safeParse({ ...filled, admittedAt: '' }).success).toBe(false);
  });

  it('sends no deposit when none is typed', () => {
    expect(admitFormSchema.parse(filled)).toMatchObject({
      reason: 'Pneumonia',
      depositMinor: undefined,
      depositMode: undefined,
    });
  });

  it('sends a deposit in paise with its mode', () => {
    expect(
      admitFormSchema.parse({ ...filled, deposit: '5000.50', depositMode: 'UPI' }),
    ).toMatchObject({ depositMinor: 500050, depositMode: 'UPI' });
  });

  it('refuses an amount that is not money', () => {
    const result = admitFormSchema.safeParse({ ...filled, deposit: '5k' });
    expect(result.error?.issues[0]?.path).toEqual(['deposit']);
  });
});

describe('reasonSchema', () => {
  it('needs a reason', () => {
    expect(reasonSchema.safeParse({ reason: '   ' }).success).toBe(false);
    expect(reasonSchema.parse({ reason: ' Wrong patient ' })).toEqual({ reason: 'Wrong patient' });
  });
});
