import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { paginationQuery, sortQuery } from '../../common/pagination.ts';

const id = z.string().uuid();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);
// For updates: left out keeps the saved value; null or "" clears it.
const keptText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? undefined : value || null));
const required = (max: number, message: string) => z.string().trim().min(1, message).max(max);

export const idParams = z.object({ id });

export const listBedsQuery = z.object({
  wardId: id.optional(),
  floorId: id.optional(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']).optional(),
  status: z.enum(['FREE', 'OCCUPIED', 'RESERVED', 'CLEANING']).optional(),
  search: z.string().trim().max(100).optional(),
});

export const updateBedStatusBody = z.object({
  status: z.enum(['FREE', 'RESERVED', 'CLEANING']),
  notes: optionalText(500),
});

// A ward for one gender only (MALE or FEMALE); null or left out: anyone.
const wardGender = z.enum(['MALE', 'FEMALE']).nullish().transform((value) => value ?? null);

// ---- Floors ----

export const createFloorBody = z.object({
  name: required(50, 'Enter the floor name'),
  // Building order: lower first. Left out: after the last floor.
  sortOrder: z.number().int().min(-10).max(200).optional(),
});

export const updateFloorBody = z.object({
  version,
  name: z.string().trim().min(1, 'Enter the floor name').max(50).optional(),
  sortOrder: z.number().int().min(-10).max(200).optional(),
  isActive: z.boolean().optional(),
});

export type CreateFloorInput = z.infer<typeof createFloorBody>;
export type UpdateFloorInput = z.infer<typeof updateFloorBody>;

export const createWardBody = z.object({
  name: required(100, 'Enter the ward name'),
  code: required(20, 'Enter the ward code').toUpperCase(),
  // The floor record the ward is on. The old free-text floor is still accepted.
  floorId: id.nullish().transform((v) => v ?? null),
  floor: optionalText(50),
  description: optionalText(500),
  gender: wardGender,
});

export const updateWardBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  floorId: id.nullable().optional(),
  floor: keptText(50),
  description: keptText(500),
  gender: z.enum(['MALE', 'FEMALE']).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const createRoomBody = z.object({
  wardId: id,
  name: required(100, 'Enter the room name'),
  code: required(20, 'Enter the room code').toUpperCase(),
  roomType: optionalText(50),
});

export const updateRoomBody = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  roomType: keptText(50),
  isActive: z.boolean().optional(),
});

// Several beds in one room at once, coded <prefix>-A, <prefix>-B... (codes already used are skipped).
export const createBedsBulkBody = z.object({
  roomId: id,
  count: z.number().int().min(1, 'Add at least one bed').max(26, 'Add at most 26 beds at a time'),
  prefix: required(15, 'Enter the bed code prefix, for example 101').toUpperCase(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']),
});

export type UpdateRoomInput = z.infer<typeof updateRoomBody>;
export type CreateBedsBulkInput = z.infer<typeof createBedsBulkBody>;

export const createBedBody = z.object({
  roomId: id,
  code: required(20, 'Enter the bed code').toUpperCase(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']),
  notes: optionalText(500),
});

export const updateBedBody = z.object({
  code: z.string().trim().min(1).max(20).toUpperCase().optional(),
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']).optional(),
  notes: keptText(500),
  isActive: z.boolean().optional(),
});

export const listTariffsQuery = z.object({
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']).optional(),
});

export const createBedTariffBody = z.object({
  bedType: z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']),
  dailyRateMinor: z.number().int().min(0, 'Daily rate cannot be negative'),
  taxPercent: z.number().int().min(0).max(28).default(0),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter date as YYYY-MM-DD'),
});


// ---- Reservations ----

export const RESERVATION_STATUSES = ['HELD', 'USED', 'RELEASED', 'EXPIRED'] as const;
const bedType = z.enum(['GENERAL', 'SEMI_PRIVATE', 'PRIVATE', 'ICU']);

export const listReservationsQuery = paginationQuery.omit({ search: true }).extend({
  status: z.enum(RESERVATION_STATUSES).optional(),
  patientId: id.optional(),
  sort: sortQuery(['plannedDate', 'expiresAt', 'createdAt']),
});

export const createReservationBody = z
  .object({
    patientId: z.string().uuid('Choose the patient'),
    bedId: id.nullish().transform((v) => v ?? null),
    bedType: bedType.nullish().transform((v) => v ?? null),
    plannedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the planned date'),
    expiresAt: z.iso.datetime({ offset: true }).nullish().transform((v) => (v ? new Date(v) : null)),
    reason: required(300, 'Enter the reason for the planned admission'),
  })
  .refine((v) => v.bedId || v.bedType, { path: ['bedType'], message: 'Choose a bed or a bed type' });

export const releaseReservationBody = z.object({ version, reason: optionalText(300) });

export type ListReservationsQuery = z.infer<typeof listReservationsQuery>;
export type CreateReservationInput = z.infer<typeof createReservationBody>;
export type ReleaseReservationInput = z.infer<typeof releaseReservationBody>;
