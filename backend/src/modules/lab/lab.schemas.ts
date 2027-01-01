import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery, sortQuery } from '../../common/pagination.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');

export const idParams = z.object({ id });
export const orderItemParams = z.object({ id, itemId: id });
export const reportParams = z.object({ id, reportId: id });
export const openFileQuery = z.object({ download: z.enum(['true', 'false']).optional() });

export const labSampleTypeSchema = z.enum([
  'BLOOD',
  'SERUM',
  'PLASMA',
  'URINE',
  'STOOL',
  'CSF',
  'SWAB',
  'SPUTUM',
  'OTHER',
]);

export const labOrderStatusSchema = z.enum([
  'ORDERED',
  'COLLECTED',
  'RESULT_ENTERED',
  'VERIFIED',
  'CANCELLED',
]);

export const labOrderSourceSchema = z.enum(['OPD', 'IPD', 'WALK_IN']);

export const labResultFlagSchema = z.enum(['NORMAL', 'L', 'H', 'LL', 'HH']);

export const listLabTestsQuery = paginationQuery.extend({
  isActive: booleanQuery,
  sampleType: labSampleTypeSchema.optional(),
});

export const labTestRangeInputSchema = z.object({
  gender: z.enum(['ANY', 'MALE', 'FEMALE']).default('ANY'),
  minAgeMonths: z.coerce.number().int().min(0).default(0),
  maxAgeMonths: z.coerce.number().int().min(0).default(2400),
  normalLow: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  normalHigh: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  criticalLow: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  criticalHigh: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
});

export const labTestParameterInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().max(30).nullish().transform((v) => v || null),
  decimalPlaces: z.coerce.number().int().min(0).max(5).default(1),
  defaultNormalLow: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  defaultNormalHigh: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  defaultCriticalLow: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  defaultCriticalHigh: z.coerce.number().nullish().transform((v) => (v === undefined ? null : v)),
  position: z.coerce.number().int().default(0),
  ranges: z.array(labTestRangeInputSchema).max(200).optional().default([]),
});

export const createLabTestBody = z.object({
  serviceId: id,
  sampleType: labSampleTypeSchema,
  turnaroundHours: z.coerce.number().int().min(1).nullish().transform((v) => v || null),
  isActive: z.boolean().default(true),
  parameters: z.array(labTestParameterInputSchema).max(200).default([]),
});

export const updateLabTestBody = z.object({
  sampleType: labSampleTypeSchema.optional(),
  turnaroundHours: z.coerce.number().int().min(1).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  isActive: z.boolean().optional(),
  parameters: z.array(labTestParameterInputSchema).max(200).optional(),
  version,
});

export const listLabOrdersQuery = paginationQuery.extend({
  status: labOrderStatusSchema.optional(),
  // true: only work still to do (ordered, collected or results entered).
  pending: booleanQuery,
  sort: sortQuery(['createdAt']),
  patientId: id.optional(),
  source: labOrderSourceSchema.optional(),
  from: day.optional(),
  to: day.optional(),
  // OUTSOURCED: an item is with an outside lab and not yet received; OVERDUE: of those, past its
  // expected date.
  outsource: z.enum(['OUTSOURCED', 'OVERDUE']).optional(),
});

export const createLabOrderBody = z.object({
  patientId: id,
  source: labOrderSourceSchema.default('WALK_IN'),
  sourceId: id.nullish().default(null),
  orderingDoctorId: id.nullish().default(null),
  testIds: z.array(id).max(200).default([]),
  packageIds: z.array(id).max(200).default([]),
}).refine((v) => v.testIds.length + v.packageIds.length > 0, { message: 'Select at least one lab test or package', path: ['testIds'] });

export const cancelLabOrderBody = z.object({
  reason: z.string().trim().min(1, 'Give the reason').max(300),
  version,
});

export const collectSampleBody = z.object({
  sampleType: labSampleTypeSchema,
  version,
});

export const enterResultItemSchema = z.object({
  orderItemId: id,
  parameterId: id,
  value: z.string().trim().min(1, 'Enter result value').max(200),
  notes: z.string().trim().max(300).nullish().transform((v) => v || null),
});

export const enterResultsBody = z.object({
  results: z.array(enterResultItemSchema).min(1, 'Provide at least one result').max(200),
  version,
});

export const correctResultBody = z.object({
  resultId: id,
  value: z.string().trim().min(1, 'Enter corrected value').max(200),
  reason: z.string().trim().min(1, 'Give the reason for the correction').max(300),
  version,
});

export const versionBody = z.object({ version });

export type ListLabTestsQuery = z.infer<typeof listLabTestsQuery>;
export type CreateLabTestInput = z.infer<typeof createLabTestBody>;
export type UpdateLabTestInput = z.infer<typeof updateLabTestBody>;
export type ListLabOrdersQuery = z.infer<typeof listLabOrdersQuery>;
export type CreateLabOrderInput = z.infer<typeof createLabOrderBody>;
export type CancelLabOrderInput = z.infer<typeof cancelLabOrderBody>;
export type CollectSampleInput = z.infer<typeof collectSampleBody>;
export type EnterResultsInput = z.infer<typeof enterResultsBody>;
export type CorrectResultInput = z.infer<typeof correctResultBody>;

// ---- Packages / panels -----------------------------------------------------

export const listLabPackagesQuery = paginationQuery.extend({
  isActive: booleanQuery,
});

// The package's code, name and price are its service (category LAB_TEST) in the service master.
export const createLabPackageBody = z.object({
  serviceId: id,
  description: z.string().trim().max(500).nullish().transform((v) => v || null),
  isActive: z.boolean().default(true),
  testIds: z.array(id).min(2, 'A package needs at least two tests').max(100),
});

export const updateLabPackageBody = z.object({
  description: z.string().trim().max(500).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  isActive: z.boolean().optional(),
  testIds: z.array(id).min(2, 'A package needs at least two tests').max(100).optional(),
  version,
});

// ---- Outsourced tests ------------------------------------------------------

export const outsourceItemBody = z.object({
  orderItemIds: z.array(id).min(1, 'Select at least one test').max(200),
  labName: z.string().trim().min(1, 'Enter the outside lab').max(200),
  sentAt: z.iso.datetime({ offset: true }).optional(),
  expectedAt: z.iso.datetime({ offset: true }).nullish().default(null),
  reference: z.string().trim().max(100).nullish().transform((v) => v || null),
  version,
});

export const receiveOutsourcedBody = z.object({
  orderItemIds: z.array(id).min(1, 'Select at least one test').max(200),
  receivedAt: z.iso.datetime({ offset: true }).optional(),
  version,
});

export type ListLabPackagesQuery = z.infer<typeof listLabPackagesQuery>;
export type CreateLabPackageInput = z.infer<typeof createLabPackageBody>;
export type UpdateLabPackageInput = z.infer<typeof updateLabPackageBody>;
export type OutsourceItemInput = z.infer<typeof outsourceItemBody>;
export type ReceiveOutsourcedInput = z.infer<typeof receiveOutsourcedBody>;
