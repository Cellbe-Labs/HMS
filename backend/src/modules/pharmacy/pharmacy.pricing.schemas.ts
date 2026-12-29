import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery } from '../../common/pagination.ts';
import { createMedicineBody } from './pharmacy.schemas.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const money = z.coerce.number().int().min(0).max(1_000_000_000);
const percent = z.coerce.number().int().min(0).max(100);

export const priceListKind = z.enum(['GENERAL', 'STAFF', 'INSURANCE', 'CORPORATE']);

// ---- Price lists ----
export const listPriceListsQuery = paginationQuery.extend({ isActive: booleanQuery });
export const createPriceListBody = z.object({
  name: z.string().trim().min(1).max(80),
  kind: priceListKind.default('GENERAL'),
  discountPercent: percent.default(0),
  isActive: z.boolean().default(true),
});
export const updatePriceListBody = z.object({
  version,
  name: z.string().trim().min(1).max(80).optional(),
  kind: priceListKind.optional(),
  discountPercent: percent.optional(),
  isActive: z.boolean().optional(),
});
export const priceListItemsQuery = paginationQuery;
export const priceListItemParams = z.object({ id, medicineId: id });
// A medicine's own price before GST, or its own percentage off; at least one.
export const priceListItemBody = z
  .object({
    priceMinor: money.nullish().transform((v) => v ?? null),
    discountPercent: percent.nullish().transform((v) => v ?? null),
  })
  .refine((v) => v.priceMinor !== null || v.discountPercent !== null, { path: ['priceMinor'], message: 'Give a price or a percentage off' });

// ---- Schemes ----
export const listSchemesQuery = paginationQuery.extend({ medicineId: id.optional(), isActive: booleanQuery });
const schemeFields = {
  medicineId: id,
  buyQty: z.coerce.number().int().min(1).max(10_000),
  freeQty: z.coerce.number().int().min(1).max(10_000),
  fromDate: day,
  toDate: day.nullish().transform((v) => v ?? null),
  isActive: z.boolean().default(true),
};
const datesInOrder = (v: { fromDate?: string; toDate?: string | null }) => !v.fromDate || !v.toDate || v.toDate >= v.fromDate;
const datesMessage = { path: ['toDate'], message: 'The end date cannot be before the start date' };
export const createSchemeBody = z.object(schemeFields).refine(datesInOrder, datesMessage);
export const updateSchemeBody = z
  .object({
    version,
    buyQty: schemeFields.buyQty.optional(),
    freeQty: schemeFields.freeQty.optional(),
    fromDate: day.optional(),
    toDate: day.nullish().transform((v) => (v === undefined ? undefined : v)),
    isActive: z.boolean().optional(),
  })
  .refine(datesInOrder, datesMessage);

// ---- Price history, barcode, label ----
export const priceHistoryQuery = paginationQuery;
export const barcodeParams = z.object({ code: z.string().trim().min(1).max(40) });

// ---- CSV import ----
export const MAX_IMPORT_ROWS = 1000;
export const IMPORT_COLUMNS = [
  'code', 'name', 'genericName', 'category', 'form', 'strength', 'unit', 'price', 'taxPercent', 'hsnCode', 'reorderLevel',
  'manufacturer', 'brandName', 'composition', 'unitsPerPack', 'packLabel', 'barcode', 'rackLocation', 'storageCondition',
  'drugClass', 'vedClass', 'schedule', 'inFormulary',
] as const;
// Either the CSV text (first line: column names) or the rows already split; dryRun checks without saving.
export const importMedicinesBody = z
  .object({
    csv: z.string().max(900_000).optional(),
    rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))).max(MAX_IMPORT_ROWS).optional(),
    dryRun: z.boolean().default(false),
  })
  .refine((v) => (v.csv !== undefined) !== (v.rows !== undefined), { path: ['csv'], message: 'Send the CSV text or the rows, not both' });
export { createMedicineBody };

export type ListPriceListsQuery = z.infer<typeof listPriceListsQuery>;
export type CreatePriceListBody = z.infer<typeof createPriceListBody>;
export type UpdatePriceListBody = z.infer<typeof updatePriceListBody>;
export type PriceListItemBody = z.infer<typeof priceListItemBody>;
export type ListSchemesQuery = z.infer<typeof listSchemesQuery>;
export type CreateSchemeBody = z.infer<typeof createSchemeBody>;
export type UpdateSchemeBody = z.infer<typeof updateSchemeBody>;
export type ImportMedicinesBody = z.infer<typeof importMedicinesBody>;
