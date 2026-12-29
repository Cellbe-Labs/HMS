import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { paginationQuery, sortQuery } from '../../common/pagination.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
const money = z.coerce.number().int().min(0).max(1_000_000_000);
const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);

export const PURCHASE_ORDER_STATUSES = ['DRAFT', 'APPROVED', 'SENT', 'PARTLY_RECEIVED', 'CLOSED', 'CANCELLED'] as const;
export const PAYMENT_MODES = ['CASH', 'BANK', 'UPI', 'CHEQUE'] as const;

// ---- Purchase orders --------------------------------------------------------------

export const listPurchaseOrdersQuery = paginationQuery.extend({
  status: z.enum(PURCHASE_ORDER_STATUSES).optional(),
  supplierId: id.optional(),
  sort: sortQuery(['createdAt', 'orderNumber']),
});

export const purchaseOrderLineSchema = z.object({
  medicineId: id,
  quantity: z.coerce.number().int().min(1).max(100_000),
  expectedRateMinor: money,
});

export const createPurchaseOrderBody = z.object({
  supplierId: id,
  expectedDate: day.nullish().transform((v) => v || null),
  note: text(300),
  lines: z.array(purchaseOrderLineSchema).min(1).max(100),
});

export const updatePurchaseOrderBody = createPurchaseOrderBody.extend({ version });
export const orderVersionBody = z.object({ version });
export const cancelPurchaseOrderBody = z.object({ version, reason: z.string().trim().min(1).max(300) });

// ---- Goods received: header correction and reversal -------------------------------

export const updatePurchaseBody = z.object({
  version,
  supplierInvoiceNumber: text(50).optional(),
  invoiceDate: day.nullish().transform((v) => v || null).optional(),
  invoiceTotalMinor: money.nullish().optional(),
  note: text(300).optional(),
});

export const reversePurchaseBody = z.object({ version, reason: z.string().trim().min(1).max(300) });

// ---- Suppliers, payables, payments -------------------------------------------------

export const listSuppliersQuery = paginationQuery;

export const updateSupplierBody = z.object({
  version,
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{2}[A-Z0-9]{13}$/, 'A GSTIN has 15 characters, starting with 2 digits')
    .nullish()
    .transform((v) => v || null)
    .optional(),
  drugLicenceNumber: text(200).optional(),
  paymentTermsDays: z.number().int().min(0).max(365).nullish().optional(),
});

export const statementQuery = z.object({ from: day.optional(), to: day.optional() });

export const listPaymentsQuery = paginationQuery.extend({ supplierId: id.optional() });

export const createPaymentBody = z
  .object({
    supplierId: id,
    purchaseId: id.nullish().transform((v) => v || null),
    amountMinor: z.coerce.number().int().min(1).max(1_000_000_000),
    mode: z.enum(PAYMENT_MODES),
    reference: text(60),
    paidOn: day,
    note: text(300),
  })
  .refine((p) => p.mode === 'CASH' || p.reference !== null, { path: ['reference'], message: 'Enter the cheque number, bank reference or UPI id.' });

export const reorderSuggestionsQuery = paginationQuery;

export type ListPurchaseOrdersQuery = z.infer<typeof listPurchaseOrdersQuery>;
export type CreatePurchaseOrderBody = z.infer<typeof createPurchaseOrderBody>;
export type UpdatePurchaseOrderBody = z.infer<typeof updatePurchaseOrderBody>;
export type OrderVersionBody = z.infer<typeof orderVersionBody>;
export type CancelPurchaseOrderBody = z.infer<typeof cancelPurchaseOrderBody>;
export type UpdatePurchaseBody = z.infer<typeof updatePurchaseBody>;
export type ReversePurchaseBody = z.infer<typeof reversePurchaseBody>;
export type ListSuppliersQuery = z.infer<typeof listSuppliersQuery>;
export type UpdateSupplierBody = z.infer<typeof updateSupplierBody>;
export type StatementQuery = z.infer<typeof statementQuery>;
export type ListPaymentsQuery = z.infer<typeof listPaymentsQuery>;
export type CreatePaymentBody = z.infer<typeof createPaymentBody>;
export type ReorderSuggestionsQuery = z.infer<typeof reorderSuggestionsQuery>;
