import { describe, expect, it } from 'vitest';
import { dailyUnits, evaluateSafety, pairOf } from './pharmacy.safety.rules.ts';

const med = (id: string, genericName: string, dailyUnitsValue: number | null = null) => ({ medicineId: id, name: id, genericName, dailyUnits: dailyUnitsValue });
const none = { interactions: [], limits: new Map(), patient: null, recent: [] };

describe('pairOf', () => {
  it('is the same either way round, lower-case', () => {
    expect(pairOf('Warfarin', 'aspirin')).toEqual(['aspirin', 'warfarin']);
  });
});

describe('dailyUnits', () => {
  it('reads 1-0-1, BD and times a day', () => {
    expect(dailyUnits('1 tab', '1-0-1')).toBe(2);
    expect(dailyUnits('2 tab', 'BD')).toBe(4);
    expect(dailyUnits('1', '3 times a day')).toBe(3);
    expect(dailyUnits('1', 'when needed')).toBeNull();
  });
});

describe('evaluateSafety', () => {
  it('blocks a major interaction and not a minor one', () => {
    const rules = [
      { genericA: 'aspirin', genericB: 'warfarin', severity: 'MAJOR' as const, message: 'bleeding' },
      { genericA: 'calcium', genericB: 'levothyroxine', severity: 'MINOR' as const, message: 'apart' },
    ];
    const major = evaluateSafety({ ...none, interactions: rules, basket: [med('a', 'Aspirin'), med('w', 'Warfarin')] });
    expect(major).toHaveLength(1);
    expect(major[0]).toMatchObject({ kind: 'INTERACTION', blocking: true });
    const minor = evaluateSafety({ ...none, interactions: rules, basket: [med('c', 'calcium'), med('l', 'levothyroxine')] });
    expect(minor[0]).toMatchObject({ blocking: false });
  });

  it('finds an interaction with a recent prescription', () => {
    const rules = [{ genericA: 'aspirin', genericB: 'warfarin', severity: 'MAJOR' as const, message: 'bleeding' }];
    const out = evaluateSafety({ ...none, interactions: rules, basket: [med('a', 'aspirin')], recent: [{ medicineId: 'w', name: 'Warf', genericName: 'warfarin', source: 'RECENT_PRESCRIPTION' }] });
    expect(out[0]).toMatchObject({ source: 'RECENT_PRESCRIPTION' });
  });

  it('flags the same generic twice once', () => {
    const out = evaluateSafety({ ...none, basket: [med('a', 'paracetamol'), med('b', 'Paracetamol')] });
    expect(out.filter((w) => w.kind === 'DUPLICATE_THERAPY')).toHaveLength(1);
  });

  it('flags daily dose, age and pregnancy', () => {
    const limits = new Map([['x', { maxDailyDose: 4, pregnancyCategory: 'X', minAgeYears: 12 }]]);
    const out = evaluateSafety({ ...none, limits, basket: [med('x', 'drug', 6)], patient: { ageYears: 10, gender: 'FEMALE' } });
    expect(out.map((w) => w.kind).sort()).toEqual(['AGE', 'MAX_DAILY_DOSE']);
    const adult = evaluateSafety({ ...none, limits, basket: [med('x', 'drug')], patient: { ageYears: 30, gender: 'FEMALE' } });
    expect(adult.map((w) => w.kind)).toEqual(['PREGNANCY']);
  });
});
