import { z } from 'zod';
import { version } from '../../common/optimistic-lock.ts';
import { booleanQuery, paginationQuery, sortQuery } from '../../common/pagination.ts';
import { lineCounselling } from './pharmacy.safety.schemas.ts';
import { storeChoice } from './pharmacy.stores.ts';

const id = z.uuid();
const day = z.iso.date('Enter a date as YYYY-MM-DD');
// Up to ₹1 crore per line or credit: large enough for any purchase, small enough to catch a typo.
const money = z.coerce.number().int().min(0).max(1_000_000_000);
const quantity = z.coerce.number().int().min(1).max(100_000);

export const idParams = z.object({ id });
export const visitIdParams = z.object({ visitId: id });
export const admissionIdParams = z.object({ admissionId: id });

// ---- Medicine Master --------------------------------------------------------

export const listMedicinesQuery = paginationQuery.extend({
  category: z.string().trim().max(200).optional(),
  isActive: booleanQuery,
  lowStock: booleanQuery,
  // Step 3: drug master filters.
  formulary: booleanQuery,
  storage: z.enum(['ROOM', 'COLD_CHAIN_2_8C', 'FREEZER', 'PROTECT_FROM_LIGHT']).optional(),
  drugClass: z.string().trim().max(60).optional(),
  vedClass: z.enum(['V', 'E', 'D']).optional(),
});

// Drug master fields (step 3). All optional; blank means none.
export const storageCondition = z.enum(['ROOM', 'COLD_CHAIN_2_8C', 'FREEZER', 'PROTECT_FROM_LIGHT']);
export const vedClassEnum = z.enum(['V', 'E', 'D']);
const masterText = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const masterTextUpdate = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
// EAN, UPC or any code printed on the pack: letters, digits and a few separators.
const barcodeText = z.string().trim().regex(/^([A-Za-z0-9._-]{4,40})?$/, 'Enter the barcode as 4 to 40 letters, digits, dots, dashes or underscores');
const unitsPerPackValue = z.coerce.number().int().min(1).max(100000);

// Drugs and Cosmetics Rules schedule, or NDPS. Null: not a controlled drug.
export const drugSchedule = z.enum(['H', 'H1', 'X', 'NDPS']);

// HSN code for GST invoices: 4 to 8 digits. Blank means none.
const hsnCodeText = z
  .string()
  .trim()
  .regex(/^(\d{4,8})?$/, 'Enter the HSN code as 4 to 8 digits.');
const hsnCode = hsnCodeText.nullish().transform((v) => v || null);

export const createMedicineBody = z.object({
  code: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
  genericName: z.string().trim().max(120).nullish().transform((v) => v || null),
  category: z.string().trim().max(60).nullish().transform((v) => v || null),
  form: z.string().trim().min(1).max(30),
  strength: z.string().trim().max(60).nullish().transform((v) => v || null),
  unit: z.string().trim().max(20).default('unit'),
  priceMinor: money,
  taxPercent: z.coerce.number().int().min(0).max(100).default(0),
  hsnCode,
  reorderLevel: z.coerce.number().int().min(0).default(0),
  maxLevel: z.coerce.number().int().min(0).nullish().transform((v) => v ?? null),
  leadTimeDays: z.coerce.number().int().min(0).max(365).nullish().transform((v) => v ?? null),
  schedule: drugSchedule.nullish().transform((v) => v ?? null),
  manufacturer: masterText(120),
  brandName: masterText(120),
  composition: masterText(300),
  unitsPerPack: unitsPerPackValue.nullish().transform((v) => v ?? null),
  packLabel: masterText(40),
  barcode: barcodeText.nullish().transform((v) => v || null),
  rackLocation: masterText(40),
  storageCondition: storageCondition.nullish().transform((v) => v ?? null),
  drugClass: masterText(60),
  inFormulary: z.boolean().default(true),
  vedClass: vedClassEnum.nullish().transform((v) => v ?? null),
});

export const updateMedicineBody = z.object({
  version,
  name: z.string().trim().min(1).max(120).optional(),
  genericName: z.string().trim().max(120).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  category: z.string().trim().max(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  form: z.string().trim().min(1).max(30).optional(),
  strength: z.string().trim().max(60).nullish().transform((v) => (v === undefined ? undefined : v || null)),
  unit: z.string().trim().max(20).optional(),
  priceMinor: money.optional(),
  taxPercent: z.coerce.number().int().min(0).max(100).optional(),
  hsnCode: hsnCodeText.nullish().transform((v) => (v === undefined ? undefined : v || null)),
  reorderLevel: z.coerce.number().int().min(0).optional(),
  maxLevel: z.coerce.number().int().min(0).nullish().transform((v) => (v === undefined ? undefined : v)),
  leadTimeDays: z.coerce.number().int().min(0).max(365).nullish().transform((v) => (v === undefined ? undefined : v)),
  isActive: z.boolean().optional(),
  schedule: drugSchedule.nullable().optional(),
  manufacturer: masterTextUpdate(120),
  brandName: masterTextUpdate(120),
  composition: masterTextUpdate(300),
  unitsPerPack: unitsPerPackValue.nullish().transform((v) => (v === undefined ? undefined : v)),
  packLabel: masterTextUpdate(40),
  barcode: barcodeText.nullish().transform((v) => (v === undefined ? undefined : v || null)),
  rackLocation: masterTextUpdate(40),
  storageCondition: storageCondition.nullable().optional(),
  drugClass: masterTextUpdate(60),
  inFormulary: z.boolean().optional(),
  vedClass: vedClassEnum.nullable().optional(),
  // Why the price, GST or HSN code changed; kept in the price history.
  changeReason: z.string().trim().max(200).nullish().transform((v) => v || null),
});

// ---- Batches ----------------------------------------------------------------

export const listBatchesQuery = paginationQuery.extend({
  medicineId: id.optional(),
  purchaseId: id.optional(),
  // One batch (for its label).
  batchId: id.optional(),
  expiringDays: z.coerce.number().int().min(1).optional(),
  expired: booleanQuery,
  inStock: booleanQuery,
  // One store's batches: a store id, or 'main' for the main store. Left out: all stores.
  storeId: storeChoice,
});

// ---- Purchases (Goods Received) ----------------------------------------------

export const listPurchasesQuery = paginationQuery.extend({
  supplierId: id.optional(),
});

export const createPurchaseLineSchema = z.object({
  medicineId: id,
  batchNumber: z.string().trim().min(1).max(40),
  expiryDate: day,
  quantity,
  // Scheme units given free; they join the same batch.
  freeQuantity: z.coerce.number().int().min(0).max(100_000).default(0),
  unitCostMinor: money,
  mrpMinor: money.default(0),
  discountMinor: money.default(0),
  taxPercent: z.coerce.number().int().min(0).max(100).default(0),
});

export const createPurchaseBody = z.object({
  supplierId: id,
  supplierInvoiceNumber: z.string().trim().max(50).nullish().transform((v) => v || null),
  invoiceDate: day.nullish().transform((v) => v || null),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  purchaseOrderId: id.nullish().transform((v) => v || null),
  // The store the stock is received into; left out: the main store.
  storeId: id.nullish().transform((v) => v || null),
  freightMinor: money.default(0),
  invoiceTotalMinor: money.nullish().transform((v) => v ?? null),
  acceptMismatch: z.boolean().default(false),
  lines: z.array(createPurchaseLineSchema).min(1).max(100),
});

// ---- Adjustments ------------------------------------------------------------

export const createAdjustmentBody = z.object({
  medicineId: id,
  batchId: id.nullish().transform((v) => v || null),
  kind: z.enum(['ADD', 'REMOVE', 'COUNT', 'WRITE_OFF_EXPIRED', 'WASTAGE']),
  reason: z.string().trim().min(1).max(200),
  quantityChange: z.coerce.number().int().min(-100_000).max(100_000),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  // Required for WASTAGE: another staff user who saw it destroyed.
  witnessId: id.nullish().transform((v) => v || null),
}).refine((v) => v.kind === 'COUNT' || v.quantityChange !== 0, { path: ['quantityChange'], message: 'Enter a change other than 0' });
// A COUNT sets the counted quantity, so 0 there means the shelf is empty.

// ---- Prescriptions & Dispensing ----------------------------------------------

export const listPrescriptionsQuery = paginationQuery.extend({
  doctorId: id.optional(),
  date: day.optional(),
});

// A discount is a percentage or a fixed amount, not both.
const discountPercent = z.coerce.number().int().min(1).max(100).nullish().transform((v) => v || null);
const discountMinor = money.nullish().transform((v) => v || null);
const discountOnce = (v: { discountPercent: number | null; discountMinor: number | null }) => !(v.discountPercent && v.discountMinor);
const discountOnceMessage = { path: ['discountPercent'], message: 'Give the discount as a percentage or an amount, not both' };

export const dispenseItemSchema = z.object({
  prescriptionItemId: id.nullish().transform((v) => v || null),
  medicineId: id,
  // Left out: stock is taken from the earliest-expiring in-date batches first.
  batchId: id.nullish().transform((v) => v || null),
  batchOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
  quantity,
  substitutionReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  // The quantity the doctor wrote; giving less keeps the balance as a pending item.
  prescribedQuantity: z.coerce.number().int().min(1).max(100_000).nullish().transform((v) => v || null),
  counselling: lineCounselling,
  discountPercent,
  discountMinor,
}).refine(discountOnce, discountOnceMessage);

// A sale to a payer (insurer, TPA, company, scheme): needs a patient. The tariff is the one the patient's
// category gives unless chosen (then say why); the pre-authorisation, if any, is named on the bill.
export const salePayerSchema = z.object({
  tariffId: id.nullish().transform((v) => v || null),
  reason: z.string().trim().max(300).nullish().transform((v) => v || ''),
  preauthId: id.nullish().transform((v) => v || null),
});

export const dispensePrescriptionBody = z.object({
  payer: salePayerSchema.nullish().transform((v) => v ?? null),
  visitId: id,
  patientId: id,
  // A repeat of this earlier sale of the same prescription (a refill). The same safety, scheduled-drug and stock rules apply.
  refillOfSaleId: id.nullish().transform((v) => v || null),
  // The counter store stock is taken from: a store id or 'main'. Left out: any of the branch's stock.
  storeId: storeChoice,
  priceListId: id.nullish().transform((v) => v || null),
  // Required when a line sells below the margin floor in the pharmacy settings (the API answers MARGIN_BELOW_FLOOR).
  marginOverrideReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  // Required when the safety check finds a MAJOR or CONTRAINDICATED warning (the API answers SAFETY_WARNING).
  safetyOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  // Required only when a medicine matches a recorded drug allergy (the API answers ALLERGY_WARNING).
  allergyOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
  // Required when a line is a scheduled (controlled) medicine; written to the register.
  prescriberName: z.string().trim().max(120).nullish().transform((v) => v || null),
  prescriberRegistrationNumber: z.string().trim().max(60).nullish().transform((v) => v || null),
  billDiscountPercent: discountPercent,
  billDiscountMinor: discountMinor,
  discountReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  items: z.array(dispenseItemSchema).min(1).max(100),
}).refine((v) => !(v.billDiscountPercent && v.billDiscountMinor), { path: ['billDiscountPercent'], message: 'Give the discount as a percentage or an amount, not both' });

// ---- Sales ------------------------------------------------------------------

export const listSalesQuery = paginationQuery.extend({
  patientId: id.optional(),
  from: day.optional(),
  to: day.optional(),
});

export const createSaleItemSchema = z
  .object({
    medicineId: id,
    batchId: id.nullish().transform((v) => v || null),
    batchOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
    quantity,
    counselling: lineCounselling,
    discountPercent,
    discountMinor,
  })
  .refine(discountOnce, discountOnceMessage);

export const paymentModes = ['CASH', 'UPI', 'CARD', 'CHEQUE'] as const;
export const salePaymentSchema = z.object({
  mode: z.enum(paymentModes),
  amountMinor: money.refine((v) => v > 0, 'Enter an amount above 0'),
  // Transaction, card slip or cheque number.
  reference: z.string().trim().max(60).nullish().transform((v) => v || null),
});

// A walk-in sale on account: who is billed, when it falls due and their purchase order or reference.
export const saleCreditSchema = z.object({
  clientName: z.string().trim().min(1).max(120),
  dueDate: day.nullish().transform((v) => v || null),
  reference: z.string().trim().max(60).nullish().transform((v) => v || null),
});

export const createSaleBody = z.object({
  patientId: id.nullish().transform((v) => v || null),
  // The counter store stock is taken from: a store id or 'main'. Left out: any of the branch's stock.
  storeId: storeChoice,
  // Sale on account to a corporate client, bill later: nothing is paid at the counter. Walk-in sales only.
  credit: saleCreditSchema.nullish().transform((v) => v ?? null),
  // A price list to price the sale from (staff, corporate ...); left out: the general price.
  priceListId: id.nullish().transform((v) => v || null),
  marginOverrideReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  safetyOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
  // The outside prescription this sale fills.
  externalPrescriptionId: id.nullish().transform((v) => v || null),
  payer: salePayerSchema.nullish().transform((v) => v ?? null),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  // Required only when a medicine matches a recorded drug allergy (the API answers ALLERGY_WARNING).
  allergyOverrideReason: z.string().trim().max(300).nullish().transform((v) => v || null),
  // Required when a line is a scheduled (controlled) medicine; written to the register.
  prescriberName: z.string().trim().max(120).nullish().transform((v) => v || null),
  prescriberRegistrationNumber: z.string().trim().max(60).nullish().transform((v) => v || null),
  // A discount on the whole sale (percentage or amount) and why. Needs pharmacy.discount.apply; above
  // the hospital's maximum it needs pharmacy.discount.override.
  billDiscountPercent: discountPercent,
  billDiscountMinor: discountMinor,
  discountReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  // How a walk-in sale is paid: one row, or several for a split payment adding up to the total.
  payments: z.array(salePaymentSchema).max(6).nullish().transform((v) => v ?? []),
  // Cash handed over, for the change due.
  tenderedMinor: money.nullish().transform((v) => v ?? null),
  items: z.array(createSaleItemSchema).min(1).max(100),
}).refine((v) => !(v.billDiscountPercent && v.billDiscountMinor), { path: ['billDiscountPercent'], message: 'Give the discount as a percentage or an amount, not both' });

// Money received on a sale on account: what is outstanding can be paid in parts.
export const settleCreditBody = z.object({
  version,
  payments: z.array(salePaymentSchema).min(1).max(6),
});

// ---- Held sales and counter settings --------------------------------------------

// A sale as keyed in at the counter, kept to resume. Prices are not kept: the server prices it again.
export const heldDraftSchema = z.object({
  // Set when the draft is a prescription being dispensed (the dispense screen), not a walk-in sale.
  visitId: id.nullish().transform((v) => v || null),
  note: z.string().trim().max(300).nullish().transform((v) => v || null),
  billDiscountPercent: discountPercent,
  billDiscountMinor: discountMinor,
  discountReason: z.string().trim().max(200).nullish().transform((v) => v || null),
  items: z
    .array(z.object({ medicineId: id, medicineName: z.string().trim().max(120), prescriptionItemId: id.nullish().transform((v) => v || null), batchId: id.nullish().transform((v) => v || null), quantity, discountPercent, discountMinor }))
    .min(1)
    .max(100),
});

export const holdSaleBody = z.object({
  label: z.string().trim().min(1).max(60),
  patientId: id.nullish().transform((v) => v || null),
  draft: heldDraftSchema,
});

export const pharmacySettingsBody = z.object({
  version,
  maxDiscountPercent: z.coerce.number().int().min(0).max(100),
  priceSource: z.enum(['MEDICINE_PRICE', 'BATCH_MRP']).default('MEDICINE_PRICE'),
  mrpIncludesGst: z.boolean().default(true),
  marginFloorPercent: z.coerce.number().int().min(0).max(100).default(0),
  maxRefills: z.coerce.number().int().min(0).max(12).default(2),
  invoiceTerms: z.string().trim().max(500).nullish().transform((v) => v || null),
});

export const cancelSaleBody = z.object({
  reason: z.string().trim().min(3).max(300),
  version,
});

// ---- Returns ----------------------------------------------------------------

export const createReturnItemSchema = z.object({
  // The sale line returned against. Without it, the medicine and batch's lines are used in order.
  saleLineId: id.nullish().transform((v) => v || null),
  medicineId: id,
  batchId: id,
  quantity,
});

export const createReturnBody = z.object({
  // Refunds are worked out from the sale, so a return is always against one.
  saleId: id,
  reason: z.string().trim().min(1).max(300),
  // How the refund is paid out at the counter, for the credit note.
  refundMode: z.enum(paymentModes).nullish().transform((v) => v ?? null),
  items: z.array(createReturnItemSchema).min(1).max(100),
});

// ---- Ward indents -------------------------------------------------------------

const note = z.string().trim().max(300).nullish().transform((v) => v || null);

export const listIndentsQuery = paginationQuery.extend({
  status: z.enum(['REQUESTED', 'DISPENSED', 'CANCELLED']).optional(),
  admissionId: id.optional(),
  sort: sortQuery(['createdAt', 'indentNumber', 'wardName']),
});

export const indentMedicinesQuery = paginationQuery;

export const createIndentBody = z.object({
  admissionId: id,
  note,
  lines: z
    .array(z.object({ medicineId: id, quantity: z.coerce.number().int().min(1).max(10_000), note: z.string().trim().max(200).nullish().transform((v) => v || null) }))
    .min(1)
    .max(50)
    .refine((lines) => new Set(lines.map((l) => l.medicineId)).size === lines.length, 'Each medicine once; change its quantity instead'),
});

export const dispenseIndentBody = z.object({
  version,
  note,
  // Required only when a medicine matches a recorded drug allergy (the API answers ALLERGY_WARNING).
  allergyOverrideReason: note,
  // Required when a line is a scheduled (controlled) medicine; written to the register.
  prescriberName: z.string().trim().max(120).nullish().transform((v) => v || null),
  prescriberRegistrationNumber: z.string().trim().max(60).nullish().transform((v) => v || null),
  // Batches are chosen by the API, first to expire first.
  items: z.array(z.object({ indentLineId: id, quantity })).min(1).max(100),
});

export const cancelIndentBody = z.object({
  version,
  reason: z.string().trim().min(1).max(300),
});

// ---- Controlled-drug register -------------------------------------------------

export const listRegisterQuery = paginationQuery.extend({
  medicineId: id.optional(),
  from: day.optional(),
  to: day.optional(),
  pageSize: z.coerce.number().int().min(1).max(500).default(100),
});

// ---- Returns to the supplier --------------------------------------------------

export const SUPPLIER_RETURN_STATUSES = ['DRAFT', 'SENT', 'CREDITED'] as const;

export const listSupplierReturnsQuery = paginationQuery.extend({
  status: z.enum(SUPPLIER_RETURN_STATUSES).optional(),
  supplierId: id.optional(),
  sort: sortQuery(['createdAt', 'returnNumber']),
});

export const createSupplierReturnBody = z.object({
  supplierId: id,
  purchaseId: id.nullish().transform((v) => v || null),
  reason: z.string().trim().min(1).max(300),
  note,
  lines: z
    .array(z.object({ batchId: id, quantity }))
    .min(1)
    .max(100)
    .refine((lines) => new Set(lines.map((l) => l.batchId)).size === lines.length, 'Each batch once; change its quantity instead'),
});

export const sendSupplierReturnBody = z.object({ version });

export const creditSupplierReturnBody = z.object({
  version,
  creditAmountMinor: money,
  creditNoteNumber: z.string().trim().max(50).nullish().transform((v) => v || null),
});

// Staff who can witness wastage: active logins, searched by name.
export const witnessesQuery = z.object({ search: z.string().trim().max(100).optional().transform((v) => v || undefined) });
export type WitnessesQuery = z.infer<typeof witnessesQuery>;

// ---- Expiry report ------------------------------------------------------------

export const expiryReportQuery = paginationQuery.extend({
  days: z.enum(['30', '60', '90']).default('30').transform(Number),
});

// Types inferred
export type ListMedicinesQuery = z.infer<typeof listMedicinesQuery>;
export type CreateMedicineBody = z.infer<typeof createMedicineBody>;
export type UpdateMedicineBody = z.infer<typeof updateMedicineBody>;
export type ListBatchesQuery = z.infer<typeof listBatchesQuery>;
export type ListPurchasesQuery = z.infer<typeof listPurchasesQuery>;
export type CreatePurchaseBody = z.infer<typeof createPurchaseBody>;
export type CreateAdjustmentBody = z.infer<typeof createAdjustmentBody>;
export type ListPrescriptionsQuery = z.infer<typeof listPrescriptionsQuery>;
export type DispensePrescriptionBody = z.infer<typeof dispensePrescriptionBody>;
export type ListSalesQuery = z.infer<typeof listSalesQuery>;
export type CancelSaleBody = z.infer<typeof cancelSaleBody>;
export type CreateSaleBody = z.infer<typeof createSaleBody>;
export type SettleCreditBody = z.infer<typeof settleCreditBody>;
export type HoldSaleBody = z.infer<typeof holdSaleBody>;
export type PharmacySettingsBody = z.infer<typeof pharmacySettingsBody>;
export type CreateReturnBody = z.infer<typeof createReturnBody>;
export type ListIndentsQuery = z.infer<typeof listIndentsQuery>;
export type IndentMedicinesQuery = z.infer<typeof indentMedicinesQuery>;
export type CreateIndentBody = z.infer<typeof createIndentBody>;
export type DispenseIndentBody = z.infer<typeof dispenseIndentBody>;
export type CancelIndentBody = z.infer<typeof cancelIndentBody>;

export type ListRegisterQuery = z.infer<typeof listRegisterQuery>;
export type ListSupplierReturnsQuery = z.infer<typeof listSupplierReturnsQuery>;
export type CreateSupplierReturnBody = z.infer<typeof createSupplierReturnBody>;
export type SendSupplierReturnBody = z.infer<typeof sendSupplierReturnBody>;
export type CreditSupplierReturnBody = z.infer<typeof creditSupplierReturnBody>;
export type ExpiryReportQuery = z.infer<typeof expiryReportQuery>;
export type DrugSchedule = z.infer<typeof drugSchedule>;
