import { z } from 'zod';

export const updateBedStatusSchema = z.object({
  status: z.enum(['FREE', 'RESERVED', 'CLEANING']),
  notes: z.string().trim().max(500).nullish(),
});

export const createWardSchema = z.object({
  name: z.string().trim().min(1, 'Enter ward name').max(100),
  code: z.string().trim().min(1, 'Enter ward code').max(20).toUpperCase(),
  floor: z.string().trim().max(50).nullish(),
  description: z.string().trim().max(500).nullish(),
  gender: z.enum(['MALE', 'FEMALE']).nullish(),
});

export const updateWardSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  floor: z.string().trim().max(50).nullish(),
  description: z.string().trim().max(500).nullish(),
  gender: z.enum(['MALE', 'FEMALE']).nullish(),
  isActive: z.boolean().optional(),
});

export const createRoomSchema = z.object({
  wardId: z.string().uuid(),
  name: z.string().trim().min(1, 'Enter room name').max(100),
  code: z.string().trim().min(1, 'Enter room code').max(20).toUpperCase(),
  roomType: z.string().trim().max(50).nullish(),
});

export const createBedSchema = z.object({
  roomId: z.string().uuid(),
  code: z.string().trim().min(1, 'Enter bed code').max(20).toUpperCase(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']),
  notes: z.string().trim().max(500).nullish(),
});

export const updateBedSchema = z.object({
  code: z.string().trim().min(1).max(20).toUpperCase().optional(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']).optional(),
  notes: z.string().trim().max(500).nullish(),
  isActive: z.boolean().optional(),
});

export const createBedTariffSchema = z.object({
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']),
  dailyRate: z.number().min(0, 'Daily rate cannot be negative'),
  taxPercent: z.number().min(0).max(28).default(0),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter date as YYYY-MM-DD'),
});


// Hold a bed, or only a kind of bed, for a planned admission. "Any bed of this type" leaves bedId
// empty. An empty expiry means the end of the planned day (the API decides, in hospital time).
export const reservationFormSchema = z
  .object({
    patientId: z.string().min(1, 'Choose the patient'),
    bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU'], { error: 'Choose the bed type' }),
    bedId: z.string(),
    plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the planned date'),
    expiresAt: z.string(),
    reason: z.string().trim().min(1, 'Give the reason for the planned admission').max(300),
  })
  .transform(({ bedId, expiresAt, ...rest }) => ({
    ...rest,
    bedId: bedId || null,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
  }));

export type ReservationFormInput = z.input<typeof reservationFormSchema>;
export type ReservationFormValues = z.output<typeof reservationFormSchema>;
