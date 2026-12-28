import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery, sortQuery } from '../../common/pagination.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
const required = (max: number, message: string) => z.string().trim().min(1, message).max(max);

export const idParams = z.object({ id });

export const startVisitBody = z.object({ appointmentId: id });

export const listVisitsQuery = paginationQuery.extend({
  sort: sortQuery(['startedAt', 'visitNumber']),
  date: day.optional(),
  doctorId: id.optional(),
  patientId: id.optional(),
  status: z.enum(['IN_PROGRESS', 'COMPLETED']).optional(),
  toBill: booleanQuery,
});

const icd10Field = z
  .string()
  .trim()
  .max(16, 'Keep the ICD-10 code under 16 characters')
  .transform((value) => (value ? value.toUpperCase() : null))
  .refine(
    (value) => value === null || /^[A-TV-Z][0-9][0-9A-Z](?:\.[0-9A-Z]{1,4})?$/.test(value),
    'Enter a valid ICD-10 code, e.g. J06.9 or I10',
  );

const medicine = z.object({
  medicine: required(120, 'Enter the medicine'),
  dose: required(60, 'Enter the dose'),
  frequency: required(60, 'Enter how often'),
  duration: required(60, 'Enter for how long'),
  instructions: optionalText(200),
});

const order = z.object({ serviceId: id, note: optionalText(200) });

export const updateVisitBody = z.object({
  complaints: optionalText(4000).optional(),
  examination: optionalText(4000).optional(),
  diagnosis: optionalText(1000).optional(),
  icd10Code: icd10Field.nullish().optional(),
  icd10Description: optionalText(255).optional(),
  advice: optionalText(2000).optional(),
  followUpDate: day.nullable().optional(),
  admissionAdvised: z.boolean().optional(),
  admissionReason: optionalText(500).optional(),
  referredToDoctorId: id
    .nullish()
    .transform((v) => v || null)
    .optional(),
  referredToDepartmentId: id
    .nullish()
    .transform((v) => v || null)
    .optional(),
  referralNote: optionalText(1000).optional(),
  medicines: z.array(medicine).max(50).optional(),
  orders: z.array(order).max(50).optional(),
  version,
});

export const createTemplateBody = z.object({
  name: required(120, 'Enter the template name'),
  diagnosis: optionalText(500).optional(),
  icd10Code: icd10Field.nullish().optional(),
  advice: optionalText(2000).optional(),
  isShared: z.boolean().default(true),
  medicines: z.array(medicine).min(1, 'Add at least one medicine').max(50),
});

export const versionBody = z.object({ version });

export type ListVisitsQuery = z.infer<typeof listVisitsQuery>;
export type UpdateVisitInput = z.infer<typeof updateVisitBody>;
export type CreateTemplateInput = z.infer<typeof createTemplateBody>;
