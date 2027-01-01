import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';

export const IPD_ADMISSION_STATUSES = ['ADMITTED', 'DISCHARGED'] as const;
export type IpdAdmissionStatus = (typeof IPD_ADMISSION_STATUSES)[number];

export const IPD_NOTE_KINDS = ['ROUND', 'PROGRESS', 'NURSING'] as const;
export type IpdNoteKind = (typeof IPD_NOTE_KINDS)[number];

export const IPD_DOSE_STATUSES = ['GIVEN', 'HELD', 'MISSED'] as const;
export type IpdDoseStatus = (typeof IPD_DOSE_STATUSES)[number];

export const openForPatientQuery = z.object({ patientId: z.string().uuid('Choose the patient') });

export const idParams = z.object({ id: z.string().uuid() });
export const noteParams = z.object({ id: z.string().uuid(), noteId: z.string().uuid() });
export const orderParams = z.object({ id: z.string().uuid(), orderId: z.string().uuid() });
export const doseParams = z.object({
  id: z.string().uuid(),
  orderId: z.string().uuid(),
  doseId: z.string().uuid(),
});

export const listAdmissionsQuery = z.object({
  status: z.enum(IPD_ADMISSION_STATUSES).optional(),
  patientId: z.string().uuid().optional(),
  wardId: z.string().uuid().optional(),
  doctorId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(25),
});

export type ListAdmissionsQuery = z.infer<typeof listAdmissionsQuery>;

export const createIpdAdmissionSchema = z.object({
  patientId: z.string().uuid('Choose the patient'),
  admittingDoctorId: z.string().uuid('Choose the admitting doctor'),
  departmentId: z.string().uuid().optional().nullable(),
  bedId: z.string().uuid('Choose a free bed'),
  reason: z.string().trim().min(1, 'Enter the reason for admission').max(4000),
  source: z.string().trim().max(200).optional(),
  sourceVisitId: z.string().uuid().optional().nullable(),
  depositMinor: z.number().int().nonnegative().max(1_000_000_000).optional(),
  depositMode: z.enum(['CASH', 'CARD', 'UPI', 'BANK_TRANSFER']).optional(),
  // When the patient came into the bed. Left out: now. Never in the future (checked in the service).
  admittedAt: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v))
    .optional(),
});

export type CreateIpdAdmissionInput = z.infer<typeof createIpdAdmissionSchema>;

export const transferIpdBedSchema = z.object({
  toBedId: z.string().uuid('Choose the new bed'),
  notes: z.string().trim().max(4000).optional().nullable(),
});

export type TransferIpdBedInput = z.infer<typeof transferIpdBedSchema>;

export const createIpdNoteSchema = z.object({
  kind: z.enum(IPD_NOTE_KINDS),
  note: z.string().trim().min(1, 'Enter the note').max(4000),
  // A doctor round or a nursing procedure: the service of the master to put on the running bill.
  chargeServiceId: z.uuid().optional(),
  chargeQuantity: z.number().int().min(1).max(100).default(1),
});

export type CreateIpdNoteInput = z.infer<typeof createIpdNoteSchema>;

export const markIpdNoteErrorSchema = z.object({
  reason: z.string().trim().min(1, 'Give the reason the note is in error').max(4000),
});

export type MarkIpdNoteErrorInput = z.infer<typeof markIpdNoteErrorSchema>;

export const createIpdMedicationOrderSchema = z
  .object({
    medicineId: z.string().uuid().optional().nullable(),
    medicine: z.string().trim().min(1, 'Enter the medicine').max(200),
    dose: z.string().trim().min(1, 'Enter the dose').max(200),
    route: z.string().trim().max(200).optional(),
    frequency: z.string().trim().min(1, 'Enter how often it is given').max(200),
    instructions: z.string().trim().max(4000).optional().nullable(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the start date'),
    stopDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the stop date')
      .optional()
      .nullable(),
  })
  .refine((d) => !d.stopDate || d.stopDate >= d.startDate, {
    path: ['stopDate'],
    message: 'The stop date is before the start date',
  });

export type CreateIpdMedicationOrderInput = z.infer<typeof createIpdMedicationOrderSchema>;

export const stopIpdMedicationOrderSchema = z.object({
  reason: z.string().trim().min(1, 'Give the reason for stopping the medicine').max(4000),
});

export type StopIpdMedicationOrderInput = z.infer<typeof stopIpdMedicationOrderSchema>;

export const recordIpdMedicationDoseSchema = z
  .object({
    dueTime: z.coerce.date(),
    status: z.enum(IPD_DOSE_STATUSES),
    notes: z.string().trim().max(4000).optional().nullable(),
  })
  .refine((d) => d.status === 'GIVEN' || Boolean(d.notes), {
    path: ['notes'],
    message: 'Give the reason the dose was held or missed',
  });

export type RecordIpdMedicationDoseInput = z.infer<typeof recordIpdMedicationDoseSchema>;

export const createIpdDischargeSummarySchema = z.object({
  finalDiagnosis: z.string().trim().min(1, 'Enter the final diagnosis').max(8000),
  treatmentGiven: z.string().trim().min(1, 'Enter the treatment given').max(8000),
  conditionAtDischarge: z.string().trim().min(1, 'Enter the condition at discharge').max(8000),
  followUpAdvice: z.string().trim().max(8000).optional().nullable(),
  medicinesAdvice: z.string().trim().max(8000).optional().nullable(),
  noMedicinesNeeded: z.boolean().optional(),
});

export type CreateIpdDischargeSummaryInput = z.infer<typeof createIpdDischargeSummarySchema>;

export const markIpdDoseErrorSchema = z.object({
  reason: z.string().trim().min(1, 'Give the reason this dose record is wrong').max(4000),
});

export type MarkIpdDoseErrorInput = z.infer<typeof markIpdDoseErrorSchema>;

export const finaliseIpdBillSchema = z.object({ version });

export const addIpdChargeSchema = z.object({
  serviceId: z.string().uuid('Choose the service'),
  quantity: z.number().int().min(1, 'Enter a quantity of 1 or more').max(999),
  note: z.string().trim().max(200).optional(),
});

export type AddIpdChargeInput = z.infer<typeof addIpdChargeSchema>;

export type FinaliseIpdBillInput = z.infer<typeof finaliseIpdBillSchema>;

export const IPD_DISCHARGE_DISPOSITIONS = ['NORMAL', 'LAMA', 'REFERRED_OUT', 'DECEASED'] as const;
export type IpdDischargeDisposition = (typeof IPD_DISCHARGE_DISPOSITIONS)[number];

export const dischargeIpdAdmissionSchema = z
  .object({
    version,
    // Needed only when a balance is still unpaid: why the patient is cleared anyway.
    unpaidReason: z.string().trim().min(1).max(500).optional().nullable(),
    disposition: z.enum(IPD_DISCHARGE_DISPOSITIONS).default('NORMAL'),
    referralTo: z
      .string()
      .trim()
      .max(255)
      .nullish()
      .transform((v) => v || null),
    dispositionNote: z
      .string()
      .trim()
      .max(500)
      .nullish()
      .transform((v) => v || null),
  })
  .superRefine((data, ctx) => {
    if (data.disposition === 'REFERRED_OUT' && !data.referralTo) {
      ctx.addIssue({
        code: 'custom',
        path: ['referralTo'],
        message: 'Enter the hospital or facility the patient is referred to',
      });
    }
  });

export type DischargeIpdAdmissionInput = {
  version: number;
  unpaidReason?: string | null;
  disposition?: IpdDischargeDisposition;
  referralTo?: string | null;
  dispositionNote?: string | null;
};

export const admissionEstimateQuery = z.object({
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU'], { error: 'Choose the bed type' }),
  days: z.coerce
    .number({ error: 'Enter the expected days' })
    .int('Enter whole days')
    .min(1, 'At least 1 day')
    .max(365, 'At most 365 days'),
  packageId: z.string().uuid().optional(),
});
export type AdmissionEstimateQuery = z.infer<typeof admissionEstimateQuery>;
