// Clinical safety checks as plain functions, so they are easy to test: nothing here reads the database.
// The lists they use (interactions, limits) are edited by the pharmacist; this file only compares.

export const SEVERITIES = ['MINOR', 'MODERATE', 'MAJOR', 'CONTRAINDICATED'] as const;
export type Severity = (typeof SEVERITIES)[number];
export type WarningKind = 'INTERACTION' | 'DUPLICATE_THERAPY' | 'MAX_DAILY_DOSE' | 'PREGNANCY' | 'AGE';
export type WarningSource = 'BASKET' | 'RECENT_PRESCRIPTION' | 'RECENT_SALE';

export interface SafetyWarning {
  kind: WarningKind;
  severity: Severity;
  blocking: boolean;
  medicineId: string;
  medicine: string;
  otherMedicine: string | null;
  source: WarningSource;
  message: string;
}

export interface BasketMedicine {
  medicineId: string;
  name: string;
  genericName: string | null;
  // Units (tablets, ml) one patient takes in a day, from the prescription line; null when not known.
  dailyUnits: number | null;
}

export interface RecentMedicine {
  medicineId: string;
  name: string;
  genericName: string | null;
  source: Exclude<WarningSource, 'BASKET'>;
}

export interface InteractionRule {
  genericA: string;
  genericB: string;
  severity: Severity;
  message: string;
}

export interface MedicineLimits {
  maxDailyDose: number | null;
  pregnancyCategory: string | null;
  minAgeYears: number | null;
}

export interface PatientFacts {
  ageYears: number | null;
  gender: string | null;
}

export const generic = (name: string | null | undefined) => (name ?? '').trim().toLowerCase();

// The two names in sorted order: the pair is the same whichever way round it is written.
export function pairOf(a: string, b: string): [string, string] {
  const x = generic(a);
  const y = generic(b);
  return x <= y ? [x, y] : [y, x];
}

export const isBlocking = (severity: Severity) => severity === 'MAJOR' || severity === 'CONTRAINDICATED';

const rank = (s: Severity) => SEVERITIES.indexOf(s);

// Units a day from a prescription line's dose and frequency: "1-0-1" adds up the numbers; "BD", "TDS",
// "2 times a day" multiply the number in the dose (1 when none). Null when the words are not understood.
export function dailyUnits(dose: string, frequency: string): number | null {
  const f = frequency.trim().toUpperCase();
  const dashed = f.match(/^\d+(?:\s*-\s*\d+)+$/);
  if (dashed) return f.split('-').reduce((sum, n) => sum + Number(n.trim()), 0);
  const words: Record<string, number> = { OD: 1, QD: 1, HS: 1, BD: 2, BID: 2, TDS: 3, TID: 3, QID: 4, QDS: 4 };
  let times = words[f] ?? null;
  const spoken = f.match(/^(\d+)\s*(?:TIMES?|X)\b/);
  if (times === null && spoken) times = Number(spoken[1]);
  if (times === null) return null;
  const perDose = Number(dose.match(/^\s*(\d+(?:\.\d+)?)/)?.[1] ?? 1);
  return Math.ceil(times * (perDose > 0 ? perDose : 1));
}

export function evaluateSafety(input: {
  basket: BasketMedicine[];
  recent: RecentMedicine[];
  interactions: InteractionRule[];
  limits: Map<string, MedicineLimits>;
  patient: PatientFacts | null;
}): SafetyWarning[] {
  const out: SafetyWarning[] = [];
  const seen = new Set<string>();
  const push = (w: Omit<SafetyWarning, 'blocking'>, key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...w, blocking: isBlocking(w.severity) });
  };

  // One entry per medicine, even when its units come from two batches.
  const basket = [...new Map(input.basket.map((m) => [m.medicineId, m])).values()];
  const rules = new Map(input.interactions.map((r) => [pairOf(r.genericA, r.genericB).join('|'), r]));
  const others = [
    ...basket.map((m) => ({ ...m, source: 'BASKET' as WarningSource })),
    ...input.recent.filter((r) => !basket.some((b) => b.medicineId === r.medicineId)),
  ];

  for (const med of basket) {
    const g = generic(med.genericName);
    for (const other of others) {
      if (other.medicineId === med.medicineId) continue;
      const og = generic(other.genericName);
      if (!g || !og) continue;
      // A pair inside the basket is found from both ends; the key keeps one.
      const pair = pairOf(g, og).join('|');
      if (g === og) {
        push(
          { kind: 'DUPLICATE_THERAPY', severity: 'MODERATE', medicineId: med.medicineId, medicine: med.name, otherMedicine: other.name, source: other.source, message: `${med.name} and ${other.name} are both ${med.genericName}. Check the patient is not getting the same medicine twice.` },
          `dup:${[med.medicineId, other.medicineId].sort().join('|')}`,
        );
        continue;
      }
      const rule = rules.get(pair);
      if (rule) {
        push(
          { kind: 'INTERACTION', severity: rule.severity, medicineId: med.medicineId, medicine: med.name, otherMedicine: other.name, source: other.source, message: rule.message },
          `int:${[med.medicineId, other.medicineId].sort().join('|')}`,
        );
      }
    }

    const limits = input.limits.get(med.medicineId);
    if (limits?.maxDailyDose && med.dailyUnits !== null && med.dailyUnits > limits.maxDailyDose) {
      push(
        { kind: 'MAX_DAILY_DOSE', severity: 'MAJOR', medicineId: med.medicineId, medicine: med.name, otherMedicine: null, source: 'BASKET', message: `${med.name}: the prescription comes to ${med.dailyUnits} a day, above the limit of ${limits.maxDailyDose}.` },
        `dose:${med.medicineId}`,
      );
    }
    const patient = input.patient;
    if (limits?.minAgeYears && patient?.ageYears != null && patient.ageYears < limits.minAgeYears) {
      push(
        { kind: 'AGE', severity: 'MAJOR', medicineId: med.medicineId, medicine: med.name, otherMedicine: null, source: 'BASKET', message: `${med.name} is not for patients under ${limits.minAgeYears} years. This patient is ${patient.ageYears}.` },
        `age:${med.medicineId}`,
      );
    }
    // No pregnancy status is recorded, so this asks the pharmacist to confirm for women of child-bearing age.
    if (limits?.pregnancyCategory && ['D', 'X'].includes(limits.pregnancyCategory) && patient?.gender === 'FEMALE' && patient.ageYears != null && patient.ageYears >= 12 && patient.ageYears <= 50) {
      push(
        { kind: 'PREGNANCY', severity: 'MODERATE', medicineId: med.medicineId, medicine: med.name, otherMedicine: null, source: 'BASKET', message: `${med.name} is pregnancy category ${limits.pregnancyCategory}. Confirm the patient is not pregnant.` },
        `preg:${med.medicineId}`,
      );
    }
  }

  return out.sort((a, b) => rank(b.severity) - rank(a.severity));
}
