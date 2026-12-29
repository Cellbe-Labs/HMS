import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery } from '../../common/pagination.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const text = (max: number) => z.string().trim().min(1).max(max);
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
// A store id, or null/absent for the branch's main store.
const storeRef = z.uuid().nullish().transform((v) => v ?? null);

// ---- Hold and recall ----
export const holdBatchBody = z.object({ reason: text(300) });
export const releaseBatchBody = z.object({ note: optText(300) });
export const createRecallBody = z.object({
  batchId: id,
  source: z.enum(['MANUFACTURER', 'REGULATOR', 'INTERNAL']),
  reason: text(500),
  recallDate: day,
  supplierName: optText(120),
  noticeText: optText(2000),
});
export const listRecallsQuery = paginationQuery;

// ---- Stores ----
// The main store always exists (batches with no store are in it), so only other stores are made.
export const storeKind = z.enum(['OPD_COUNTER', 'IPD_STORE', 'OTHER']);
export const createStoreBody = z.object({ code: text(20), name: text(80), kind: storeKind.default('OTHER') });
export const updateStoreBody = z.object({ name: text(80).optional(), kind: storeKind.optional(), isActive: z.boolean().optional(), version });

// ---- Stock counts ----
export const createCountBody = z.object({ storeId: storeRef, note: optText(300) });
export const listCountsQuery = paginationQuery.extend({ status: z.enum(['DRAFT', 'COUNTING', 'SUBMITTED', 'APPROVED']).optional() });
export const enterCountsBody = z.object({
  version,
  lines: z.array(z.object({ lineId: id, countedQuantity: z.number().int().min(0).max(1_000_000).nullable() })).min(1).max(2000),
});
export const versionBody = z.object({ version });

// ---- Transfers ----
export const createTransferBody = z
  .object({
    fromStoreId: storeRef,
    toStoreId: storeRef,
    note: optText(300),
    lines: z.array(z.object({ batchId: id, quantity: z.number().int().min(1).max(100_000) })).min(1).max(100),
  })
  .refine((v) => v.fromStoreId !== v.toStoreId, { message: 'Choose two different stores.', path: ['toStoreId'] });
export const listTransfersQuery = paginationQuery.extend({ status: z.enum(['REQUESTED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED']).optional() });

// ---- Near expiry ----
export const nearExpiryQuery = paginationQuery.extend({
  view: z.enum(['near', 'expired']).default('near'),
  markedDown: booleanQuery,
});
export const nearExpiryRulesBody = z.object({
  rules: z.array(z.object({ category: z.string().trim().max(60), days: z.number().int().min(7).max(730) })).max(50),
});
export const markdownBody = z.object({ percent: z.number().int().min(0).max(90) });
export const writeOffBody = z.object({
  batchIds: z.array(id).min(1).max(100),
  reason: text(300),
  witnessId: z.uuid().nullish().transform((v) => v ?? null),
});

export type CreateRecallBody = z.infer<typeof createRecallBody>;
export type ListRecallsQuery = z.infer<typeof listRecallsQuery>;
export type CreateStoreBody = z.infer<typeof createStoreBody>;
export type UpdateStoreBody = z.infer<typeof updateStoreBody>;
export type CreateCountBody = z.infer<typeof createCountBody>;
export type ListCountsQuery = z.infer<typeof listCountsQuery>;
export type EnterCountsBody = z.infer<typeof enterCountsBody>;
export type CreateTransferBody = z.infer<typeof createTransferBody>;
export type ListTransfersQuery = z.infer<typeof listTransfersQuery>;
export type NearExpiryQuery = z.infer<typeof nearExpiryQuery>;
export type NearExpiryRulesBody = z.infer<typeof nearExpiryRulesBody>;
export type WriteOffBody = z.infer<typeof writeOffBody>;
