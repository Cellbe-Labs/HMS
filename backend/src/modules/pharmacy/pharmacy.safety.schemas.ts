import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery } from '../../common/pagination.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const severity = z.enum(['MINOR', 'MODERATE', 'MAJOR', 'CONTRAINDICATED']);
export const FOOD_ADVICE = ['BEFORE_FOOD', 'AFTER_FOOD', 'WITH_FOOD', 'EMPTY_STOMACH', 'ANY_TIME'] as const;

// What the patient was told about one medicine; printed on its label.
export const lineCounselling = z
  .object({
    howToTake: text(200),
    foodAdvice: z.enum(FOOD_ADVICE).nullish().transform((v) => v ?? null),
    warnings: text(300),
  })
  .nullish()
  .transform((v) => v ?? null);

export const listInteractionsQuery = paginationQuery.extend({ severity: severity.optional(), isActive: booleanQuery });

export const createInteractionBody = z
  .object({
    genericA: z.string().trim().min(1).max(120),
    genericB: z.string().trim().min(1).max(120),
    severity,
    message: z.string().trim().min(1).max(300),
  })
  .refine((v) => v.genericA.toLowerCase() !== v.genericB.toLowerCase(), { path: ['genericB'], message: 'Choose two different medicines' });

export const updateInteractionBody = z.object({
  version,
  severity: severity.optional(),
  message: z.string().trim().min(1).max(300).optional(),
  isActive: z.boolean().optional(),
});

export const medicineSafetyBody = z.object({
  version: version.nullable(),
  maxDailyDose: z.number().int().min(1).max(100_000).nullable(),
  pregnancyCategory: z.enum(['A', 'B', 'C', 'D', 'X']).nullable(),
  minAgeYears: z.number().int().min(0).max(120).nullable(),
});

export const safetyCheckBody = z.object({
  patientId: id.nullish().transform((v) => v || null),
  visitId: id.nullish().transform((v) => v || null),
  items: z
    .array(
      z.object({
        medicineId: id,
        quantity: z.coerce.number().int().min(1).max(100_000),
        prescriptionItemId: id.nullish().transform((v) => v || null),
      }),
    )
    .min(1)
    .max(100),
});

export const listExternalQuery = paginationQuery.extend({ patientId: id.optional() });

export const createExternalBody = z.object({
  patientId: id.nullish().transform((v) => v || null),
  patientName: z.string().trim().min(1).max(120),
  doctorName: z.string().trim().min(1).max(120),
  doctorRegistrationNumber: z.string().trim().min(1).max(60),
  clinic: text(160),
  prescribedOn: day,
  notes: text(500),
  refillsAllowed: z.coerce.number().int().min(0).max(12).default(0),
});

export const listPendingQuery = paginationQuery;
export const closePendingBody = z.object({ version, reason: z.string().trim().min(1).max(200) });

export type ListInteractionsQuery = z.infer<typeof listInteractionsQuery>;
export type CreateInteractionBody = z.infer<typeof createInteractionBody>;
export type UpdateInteractionBody = z.infer<typeof updateInteractionBody>;
export type MedicineSafetyBody = z.infer<typeof medicineSafetyBody>;
export type SafetyCheckBody = z.infer<typeof safetyCheckBody>;
export type ListExternalQuery = z.infer<typeof listExternalQuery>;
export type CreateExternalBody = z.infer<typeof createExternalBody>;
export type ListPendingQuery = z.infer<typeof listPendingQuery>;
export type ClosePendingBody = z.infer<typeof closePendingBody>;
export type LineCounselling = z.infer<typeof lineCounselling>;
