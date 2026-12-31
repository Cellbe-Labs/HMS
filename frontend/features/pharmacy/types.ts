import type { Tone } from "@/shared/components/status-pill";
import type { PharmacyLineCounsellingInput } from "./safety-types";

export type Gender = "MALE" | "FEMALE" | "OTHER" | "UNKNOWN";

export interface PharmacyOverview {
  totalMedicines: number;
  lowStockCount: number;
  nearExpiryCount: number;
  expiredCount: number;
  totalStockValueMinor: number | null;
  todaySalesCount: number;
  todaySalesMinor: number | null;
}

export interface PharmacyMedicineSummary {
  id: string;
  code: string;
  name: string;
  genericName?: string | null;
  category?: string | null;
  form: string;
  strength?: string | null;
  unit: string;
  priceMinor: number;
  taxPercent: number;
  // HSN code for GST invoices; null when not set.
  hsnCode: string | null;
  reorderLevel: number;
  maxLevel: number | null;
  leadTimeDays: number | null;
  quantityOnHand: number;
  isActive: boolean;
  // Controlled-drug schedule; null when not controlled.
  schedule?: DrugSchedule | null;
  batchesCount: number;
  manufacturer?: string | null;
  brandName?: string | null;
  unitsPerPack?: number | null;
  packLabel?: string | null;
  barcode?: string | null;
  rackLocation?: string | null;
  storageCondition?: StorageCondition | null;
  drugClass?: string | null;
  inFormulary?: boolean;
  vedClass?: VedClass | null;
}

export type StorageCondition = "ROOM" | "COLD_CHAIN_2_8C" | "FREEZER" | "PROTECT_FROM_LIGHT";
export type VedClass = "V" | "E" | "D";

export interface PharmacyBatchSummary {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  unitCostMinor: number;
  mrpMinor: number;
  receivedAt: string;
  isExpired: boolean;
  isNearExpiry: boolean;
  status: "ACTIVE" | "QUARANTINED" | "RECALLED";
  markdownPercent: number;
}

export interface PharmacyBatchDetail {
  id: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  unitCostMinor: number;
  mrpMinor: number;
  receivedAt: string;
  isExpired?: boolean;
  isNearExpiry?: boolean;
}

export interface PharmacyMedicineDetail extends PharmacyMedicineSummary {
  version: number;
  composition?: string | null;
  batches: PharmacyBatchDetail[];
}

export interface PharmacyPurchaseSummary {
  id: string;
  purchaseNumber: string;
  supplierId: string;
  supplierName: string;
  supplierDrugLicenceNumber?: string | null;
  supplierInvoiceNumber?: string | null;
  invoiceDate?: string | null;
  receivedAt: string;
  totalMinor: number;
  invoiceTotalMinor?: number | null;
  status: "ACTIVE" | "REVERSED";
  lineCount: number;
}

export interface PharmacyPurchaseLineDetail {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string | null;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  freeQuantity: number;
  unitCostMinor: number;
  mrpMinor: number;
  discountMinor: number;
  taxPercent: number;
  taxMinor: number;
  lineTotalMinor: number;
}

export interface PharmacyPurchaseDetail extends PharmacyPurchaseSummary {
  note?: string | null;
  freightMinor: number;
  taxMinor: number;
  discountMinor: number;
  mismatchMinor: number | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  reversedAt: string | null;
  reverseReason: string | null;
  version: number;
  lines: PharmacyPurchaseLineDetail[];
}

export interface PharmacyAdjustmentDetail {
  id: string;
  adjustmentNumber: string;
  medicineId: string;
  medicineName: string;
  batchId?: string | null;
  kind: string;
  reason: string;
  quantityChange: number;
  note?: string | null;
  witnessId?: string | null;
  createdAt: string;
}

export type PrescriptionDispenseStatus = "PENDING" | "PARTIALLY_DISPENSED" | "DISPENSED";

export const PRESCRIPTION_STATUS_INFO: Record<PrescriptionDispenseStatus, { label: string; tone: Tone }> = {
  PENDING: { label: "Waiting", tone: "warning" },
  PARTIALLY_DISPENSED: { label: "Partly dispensed", tone: "primary" },
  DISPENSED: { label: "Dispensed", tone: "success" },
};

export interface PharmacyPrescriptionSummary {
  visitId: string;
  visitNumber: string;
  patientId: string;
  patientName: string;
  uhid: string;
  doctorId: string;
  doctorName: string;
  completedAt: string;
  itemCount: number;
  status: PrescriptionDispenseStatus;
}

export interface PharmacyPrescriptionItemDetail {
  id: string;
  medicine: string;
  medicineId?: string | null;
  dose: string;
  frequency: string;
  duration: string;
  instructions?: string | null;
  availableStock: number;
  availableBatches: PharmacyBatchSummary[];
}

export interface PharmacyPrescriptionDetail {
  visitId: string;
  visitNumber: string;
  patientId: string;
  patientName: string;
  uhid: string;
  gender: Gender;
  age: string;
  allergies: string[];
  doctorId: string;
  doctorName: string;
  completedAt: string;
  diagnosis?: string | null;
  // The latest completed dispense of this prescription, for a refill; null when none.
  refillsUsed: number;
  refillsAllowed: number;
  lastSale?: { id: string; saleNumber: string; lines: { prescriptionItemId: string; medicineId: string; quantity: number }[] } | null;
  items: PharmacyPrescriptionItemDetail[];
}

export interface PharmacySaleLineDetail {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  returnedQuantity: number;
  unitPriceMinor: number;
  taxPercent: number;
  // Copied from the medicine when sold.
  hsnCode: string | null;
  taxMinor: number;
  // Taken off before GST: this line's own discount and its share of the whole-bill one.
  discountMinor: number;
  // The batch's maximum retail price when sold; 0 when not recorded.
  mrpMinor: number;
  // What the doctor wrote for a prescribed line, for the medicine label; null on a counter sale.
  dosage: string | null;
  instructions: string | null;
  totalMinor: number;
  substitutionReason?: string | null;
  batchOverrideReason?: string | null;
  // Half the line tax each (intra-state GST).
  cgstMinor: number;
  sgstMinor: number;
  priceSource?: "MEDICINE_PRICE" | "BATCH_MRP" | "BATCH_MRP_INCL_GST";
  markdownPercent?: number;
  // A free unit given under a scheme, priced at zero.
  isScheme?: boolean;
  schemeLabel?: string | null;
}

export interface PharmacySaleSummary {
  id: string;
  saleNumber: string;
  patientId?: string | null;
  patientName?: string | null;
  uhid?: string | null;
  prescriptionId?: string | null;
  billId?: string | null;
  status: string;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
  itemCount: number;
  createdAt: string;
}

export interface PharmacySalePayer {
  kind: "CORPORATE" | "INSURANCE" | "SCHEME";
  name: string | null;
  tariffName: string | null;
  coveredMinor: number;
  patientShareMinor: number;
  preauthNumber: string | null;
}

export interface PharmacySaleDetail extends PharmacySaleSummary {
  note?: string | null;
  billNumber?: string | null;
  // Who else pays (insurer, TPA, company, scheme) and how the total splits; null for self-pay.
  payer?: PharmacySalePayer | null;
  version: number;
  cgstMinor: number;
  sgstMinor: number;
  pharmacistName?: string | null;
  pharmacistRegistrationNumber?: string | null;
  // The hospital's drug licence number(s), for the invoice header.
  drugLicenceNumber?: string | null;
  cancelReason?: string | null;
  patientPhone?: string | null;
  patientAddress?: string | null;
  // Everything taken off before GST, and the whole-bill part of it.
  discountMinor: number;
  billDiscountMinor: number;
  discountReason?: string | null;
  priceListId?: string | null;
  priceListName?: string | null;
  // Rounding to the whole rupee on a walk-in sale (can be negative); 0 on a sale put on a bill.
  roundOffMinor: number;
  payableMinor: number;
  tenderedMinor?: number | null;
  changeMinor: number;
  // A sale on account: the client, due date and what is still unpaid; null otherwise.
  credit?: PharmacySaleCredit | null;
  // How a walk-in sale was paid; empty for a sale put on a patient's bill.
  payments: PharmacySalePaymentLine[];
  prescriberName?: string | null;
  prescriberRegistrationNumber?: string | null;
  cashierName?: string | null;
  terms?: string | null;
  lines: PharmacySaleLineDetail[];
}

export type PaymentMode = "CASH" | "UPI" | "CARD" | "CHEQUE";
export const PAYMENT_MODES: { value: PaymentMode; label: string }[] = [
  { value: "CASH", label: "Cash" },
  { value: "UPI", label: "UPI" },
  { value: "CARD", label: "Card" },
  { value: "CHEQUE", label: "Cheque" },
];

export interface PharmacySaleCredit {
  clientName: string;
  dueDate: string | null;
  reference: string | null;
  paidMinor: number;
  outstandingMinor: number;
}

export interface SaleCreditBody {
  clientName: string;
  dueDate?: string | null;
  reference?: string | null;
}

export interface SettleCreditBody {
  version: number;
  payments: PharmacySalePaymentInput[];
}

export interface PharmacySalePaymentLine {
  mode: PaymentMode;
  amountMinor: number;
  reference: string | null;
}

export interface PharmacySalePaymentInput {
  mode: PaymentMode;
  amountMinor: number;
  reference?: string | null;
}

export interface PharmacySettings {
  maxDiscountPercent: number;
  invoiceTerms: string | null;
  priceSource: "MEDICINE_PRICE" | "BATCH_MRP";
  mrpIncludesGst: boolean;
  marginFloorPercent: number;
  maxRefills: number;
  // 0 when never saved.
  version: number;
}

export interface PharmacySettingsInput {
  maxDiscountPercent: number;
  invoiceTerms?: string | null;
  // Changing the next three needs pharmacy.pricing.manage.
  priceSource?: "MEDICINE_PRICE" | "BATCH_MRP";
  mrpIncludesGst?: boolean;
  marginFloorPercent?: number;
  maxRefills?: number;
  version: number;
}

export interface PharmacyHeldSaleDraftItem {
  medicineId: string;
  medicineName: string;
  prescriptionItemId?: string | null;
  batchId?: string | null;
  quantity: number;
  discountPercent?: number | null;
  discountMinor?: number | null;
}

export interface PharmacyHeldSaleDraft {
  // Set when the draft is a prescription being dispensed, not a walk-in sale.
  visitId?: string | null;
  note?: string | null;
  billDiscountPercent?: number | null;
  billDiscountMinor?: number | null;
  discountReason?: string | null;
  items: PharmacyHeldSaleDraftItem[];
}

export interface HoldPharmacySaleInput {
  label: string;
  patientId?: string | null;
  draft: PharmacyHeldSaleDraft;
}

export interface PharmacyHeldSale {
  id: string;
  label: string;
  patientId?: string | null;
  patientName?: string | null;
  expiresAt: string;
  createdAt: string;
  draft: PharmacyHeldSaleDraft;
}

// A return as printed on the credit note.
export interface PharmacyReturnNote {
  id: string;
  returnNumber: string;
  saleId?: string | null;
  saleNumber?: string | null;
  patientId?: string | null;
  patientName?: string | null;
  uhid?: string | null;
  totalMinor: number;
  reason: string;
  refundTo: "CASHIER" | "RUNNING_BILL";
  refundMode?: PaymentMode | null;
  createdByName?: string | null;
  terms?: string | null;
  createdAt: string;
  lines: PharmacyReturnLineDetail[];
}

export interface PharmacyReturnLineDetail {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  quantity: number;
  refundMinor: number;
}

export interface PharmacyReturnDetail {
  id: string;
  returnNumber: string;
  saleId?: string | null;
  patientId?: string | null;
  totalMinor: number;
  reason: string;
  // CASHIER: paid out through billing. RUNNING_BILL: taken off an admitted patient's running bill.
  refundTo: "CASHIER" | "RUNNING_BILL";
  refundMode?: PaymentMode | null;
  createdAt: string;
  lines: PharmacyReturnLineDetail[];
}

// ---- Request bodies (CreatePharmacy*Input / Dispense*Input in openapi.yaml) ----
// Lines carry no price: the API prices each one from the medicine master.

export interface DispenseItemBody {
  prescriptionItemId?: string | null;
  medicineId: string;
  batchId?: string | null;
  batchOverrideReason?: string | null;
  quantity: number;
  // Required when the medicine differs from the prescribed one.
  substitutionReason?: string | null;
  // The quantity the doctor wrote; giving less keeps the balance as a pending item.
  prescribedQuantity?: number | null;
  counselling?: PharmacyLineCounsellingInput | null;
  discountPercent?: number | null;
  discountMinor?: number | null;
}

export interface DispenseBody {
  payer?: { tariffId?: string | null; reason?: string | null; preauthId?: string | null } | null;
  visitId: string;
  patientId: string;
  // Price the dispense from this price list; left out, the general price.
  priceListId?: string | null;
  // Needed when a line sells below the margin floor (API: MARGIN_BELOW_FLOOR).
  marginOverrideReason?: string | null;
  // The counter store stock is taken from: a store id or "main". Left out: any store.
  storeId?: string | null;
  // A refill: repeats this earlier sale of the same prescription (same safety and stock rules).
  refillOfSaleId?: string | null;
  note?: string | null;
  // Required when a medicine matches the patient's recorded allergy (API: ALLERGY_WARNING).
  allergyOverrideReason?: string | null;
  // Required when the safety check finds a MAJOR or CONTRAINDICATED warning (API: SAFETY_WARNING).
  safetyOverrideReason?: string | null;
  // Required when a line is a scheduled medicine (API: PRESCRIBER_REQUIRED).
  prescriberName?: string | null;
  prescriberRegistrationNumber?: string | null;
  billDiscountPercent?: number | null;
  billDiscountMinor?: number | null;
  discountReason?: string | null;
  items: DispenseItemBody[];
}

export interface SaleItemBody {
  medicineId: string;
  // Left out: the API takes the earliest-expiring in-date batches first.
  batchId?: string | null;
  // Required when the batch chosen is not the earliest-expiring one.
  batchOverrideReason?: string | null;
  quantity: number;
  counselling?: PharmacyLineCounsellingInput | null;
  // A discount on this line, as a percentage or an amount (not both). Needs pharmacy.discount.apply.
  discountPercent?: number | null;
  discountMinor?: number | null;
}

export interface CancelSaleBody {
  reason: string;
  version: number;
}

export interface SaleBody {
  patientId?: string | null;
  // The counter store stock is taken from: a store id or "main". Left out: any store.
  storeId?: string | null;
  // A walk-in sale on account to a corporate client, billed later; no payment at the counter.
  credit?: SaleCreditBody | null;
  // Bill an insurer, TPA, company or scheme: the patient's tariff, or the one chosen (with a reason).
  payer?: { tariffId?: string | null; reason?: string | null; preauthId?: string | null } | null;
  note?: string | null;
  // Price the sale from this price list; left out, the general price.
  priceListId?: string | null;
  // Needed when a line sells below the margin floor (API: MARGIN_BELOW_FLOOR).
  marginOverrideReason?: string | null;
  allergyOverrideReason?: string | null;
  // Required when the safety check finds a MAJOR or CONTRAINDICATED warning (API: SAFETY_WARNING).
  safetyOverrideReason?: string | null;
  // The outside prescription this sale fills.
  externalPrescriptionId?: string | null;
  prescriberName?: string | null;
  prescriberRegistrationNumber?: string | null;
  // A discount on the whole sale and why; above the pharmacy's limit it needs pharmacy.discount.override.
  billDiscountPercent?: number | null;
  billDiscountMinor?: number | null;
  discountReason?: string | null;
  // How a walk-in sale is paid; several rows for a split payment adding up to the amount payable.
  payments?: PharmacySalePaymentInput[];
  tenderedMinor?: number | null;
  items: SaleItemBody[];
}

export interface ReturnItemBody {
  // The sale line returned against, so two lines of one batch keep their own limits.
  saleLineId?: string | null;
  medicineId: string;
  batchId: string;
  quantity: number;
}

export interface ReturnBody {
  saleId: string;
  reason: string;
  // How the refund is paid out at the counter; printed on the credit note.
  refundMode?: PaymentMode | null;
  items: ReturnItemBody[];
}

// details.allergyWarnings of a 422 ALLERGY_WARNING.
export interface AllergyWarning {
  medicineId: string;
  medicine: string;
  allergens: string[];
}

export interface MedicineBody {
  code: string;
  name: string;
  genericName: string | null;
  category: string | null;
  form: string;
  strength: string | null;
  unit: string;
  priceMinor: number;
  taxPercent: number;
  hsnCode: string | null;
  reorderLevel: number;
  maxLevel: number | null;
  leadTimeDays: number | null;
  schedule?: DrugSchedule | null;
  manufacturer?: string | null;
  brandName?: string | null;
  composition?: string | null;
  unitsPerPack?: number | null;
  packLabel?: string | null;
  barcode?: string | null;
  rackLocation?: string | null;
  storageCondition?: StorageCondition | null;
  drugClass?: string | null;
  inFormulary?: boolean;
  vedClass?: VedClass | null;
}

export type MedicineUpdateBody = Partial<Omit<MedicineBody, "code">> & { version: number; isActive?: boolean; changeReason?: string | null };

export interface PurchaseLineBody {
  medicineId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  freeQuantity: number;
  unitCostMinor: number;
  mrpMinor: number;
  discountMinor: number;
  taxPercent: number;
}

export interface PurchaseBody {
  supplierId: string;
  supplierInvoiceNumber: string | null;
  invoiceDate: string | null;
  note: string | null;
  purchaseOrderId?: string | null;
  // The store the stock goes into; left out: the main store.
  storeId?: string | null;
  freightMinor: number;
  invoiceTotalMinor: number | null;
  acceptMismatch: boolean;
  lines: PurchaseLineBody[];
}

export interface AdjustmentBody {
  medicineId: string;
  batchId?: string | null;
  kind: "ADD" | "REMOVE" | "COUNT" | "WRITE_OFF_EXPIRED" | "WASTAGE";
  reason: string;
  quantityChange: number;
  note?: string | null;
  // Required for WASTAGE: another staff user.
  witnessId?: string | null;
}

// A supplier from the store's list, as the purchase form needs it.
export interface SupplierOption {
  id: string;
  name: string;
}

// ---- List queries ----

interface ListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

export interface MedicinesQuery extends ListQuery {
  category?: string;
  isActive?: boolean;
  lowStock?: boolean;
  formulary?: boolean;
}

export interface BatchesQuery extends ListQuery {
  medicineId?: string;
  purchaseId?: string;
  // One store: a store id, or "main". Left out: all stores.
  storeId?: string;
  expiringDays?: number;
  expired?: boolean;
  inStock?: boolean;
}

export interface PurchasesQuery extends ListQuery {
  supplierId?: string;
}

export interface PrescriptionsQuery extends ListQuery {
  doctorId?: string;
  date?: string;
}

export interface SalesQuery extends ListQuery {
  patientId?: string;
  from?: string;
  to?: string;
}

// ---- Ward indents (PharmacyIndent* in openapi.yaml) ----
// A ward asks for an admitted patient's medicines; the pharmacist dispenses them onto the
// admission's running bill. Ward returns are made against the indent's sale.

export type PharmacyIndentStatus = "REQUESTED" | "DISPENSED" | "CANCELLED";

export const INDENT_STATUS: Record<PharmacyIndentStatus, { label: string; tone: "info" | "success" | "neutral" }> = {
  REQUESTED: { label: "Waiting", tone: "info" },
  DISPENSED: { label: "Dispensed", tone: "success" },
  CANCELLED: { label: "Withdrawn", tone: "neutral" },
};

export interface PharmacyIndentSummary {
  id: string;
  indentNumber: string;
  status: PharmacyIndentStatus;
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  uhid: string;
  wardName: string;
  bedCode: string;
  lineCount: number;
  requestedByName?: string | null;
  createdAt: string;
  dispensedAt?: string | null;
}

export interface PharmacyIndentLineDetail {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  genericName?: string | null;
  form: string;
  strength?: string | null;
  unit: string;
  quantity: number;
  dispensedQuantity: number;
  returnedQuantity: number;
  // In stock and not expired now.
  availableQuantity: number;
  unitPriceMinor: number;
  taxPercent: number;
  note?: string | null;
}

export interface PharmacyIndentDetail extends PharmacyIndentSummary {
  note?: string | null;
  allergies: string[];
  dispensedByName?: string | null;
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string | null;
  saleId?: string | null;
  saleNumber?: string | null;
  totalMinor?: number | null;
  version: number;
  lines: PharmacyIndentLineDetail[];
}

export interface PharmacyIndentAdmission {
  admissionId: string;
  admissionNumber: string;
  patientId: string;
  patientName: string;
  uhid: string;
  wardName: string;
  bedCode: string;
  status: "ADMITTED" | "DISCHARGED";
  allergies: string[];
}

export interface PharmacyIndentMedicine {
  id: string;
  code: string;
  name: string;
  genericName?: string | null;
  form: string;
  strength?: string | null;
  unit: string;
  quantityOnHand: number;
}

export interface CreateIndentBody {
  admissionId: string;
  note?: string | null;
  lines: { medicineId: string; quantity: number; note?: string | null }[];
}

export interface DispenseIndentBody {
  version: number;
  note?: string | null;
  allergyOverrideReason?: string | null;
  prescriberName?: string | null;
  prescriberRegistrationNumber?: string | null;
  items: { indentLineId: string; quantity: number }[];
}

export interface CancelIndentBody {
  version: number;
  reason: string;
}

export interface IndentsQuery extends ListQuery {
  status?: PharmacyIndentStatus;
  admissionId?: string;
  sort?: string;
}

// ---- Pharmacy extras (wave 4) ----

export type DrugSchedule = "H" | "H1" | "X" | "NDPS";
export const DRUG_SCHEDULES: DrugSchedule[] = ["H", "H1", "X", "NDPS"];

export type RegisterEntryType = "PURCHASE" | "DISPENSE" | "SALE" | "RETURN" | "ADJUSTMENT" | "WASTAGE" | "SUPPLIER_RETURN";

export const REGISTER_ENTRY_LABEL: Record<RegisterEntryType, string> = {
  PURCHASE: "Received",
  DISPENSE: "Dispensed",
  SALE: "Sold",
  RETURN: "Patient return",
  ADJUSTMENT: "Adjustment",
  WASTAGE: "Wastage",
  SUPPLIER_RETURN: "Returned to supplier",
};

export interface PharmacyRegisterEntry {
  id: string;
  createdAt: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  strength?: string | null;
  schedule: DrugSchedule;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  entryType: RegisterEntryType;
  quantity: number;
  batchBalanceAfter: number;
  referenceId: string;
  referenceNumber: string;
  patientId?: string | null;
  patientName?: string | null;
  uhid?: string | null;
  prescriberName?: string | null;
  prescriberRegistrationNumber?: string | null;
  witnessName?: string | null;
  recordedByName?: string | null;
  note?: string | null;
}

export interface RegisterQuery extends ListQuery {
  medicineId?: string;
  from?: string;
  to?: string;
}

export type SupplierReturnStatus = "DRAFT" | "SENT" | "CREDITED";

export const SUPPLIER_RETURN_STATUS: Record<SupplierReturnStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  SENT: { label: "Sent, awaiting credit", tone: "warning" },
  CREDITED: { label: "Credited", tone: "success" },
};

export interface PharmacySupplierReturnSummary {
  id: string;
  returnNumber: string;
  supplierId: string;
  supplierName: string;
  status: SupplierReturnStatus;
  reason: string;
  totalMinor: number;
  creditAmountMinor?: number | null;
  lineCount: number;
  createdAt: string;
  sentAt?: string | null;
  creditedAt?: string | null;
}

export interface PharmacySupplierReturnLine {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  unitCostMinor: number;
  lineTotalMinor: number;
}

export interface PharmacySupplierReturnDetail extends PharmacySupplierReturnSummary {
  note?: string | null;
  creditNoteNumber?: string | null;
  purchaseId: string | null;
  purchaseNumber: string | null;
  debitNoteNumber: string | null;
  createdByName?: string | null;
  sentByName?: string | null;
  creditedByName?: string | null;
  version: number;
  lines: PharmacySupplierReturnLine[];
}

export interface SupplierReturnsQuery extends ListQuery {
  status?: SupplierReturnStatus;
  supplierId?: string;
  sort?: string;
}

export interface CreateSupplierReturnBody {
  supplierId: string;
  purchaseId?: string | null;
  reason: string;
  note?: string | null;
  lines: { batchId: string; quantity: number }[];
}

export interface CreditSupplierReturnBody {
  version: number;
  creditAmountMinor: number;
  creditNoteNumber?: string | null;
}

export interface PharmacyExpiryRow {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  schedule?: DrugSchedule | null;
  batchNumber: string;
  expiryDate: string;
  daysToExpiry: number;
  quantity: number;
  unitCostMinor: number;
  costValueMinor: number;
  isExpired: boolean;
}

export interface PharmacyExpiryReport {
  data: PharmacyExpiryRow[];
  meta: { page: number; pageSize: number; total: number };
  summary: { days: 30 | 60 | 90; until: string; costValueMinor: number; expiredCostValueMinor: number };
}

export interface PharmacySubstitute {
  id: string;
  code: string;
  name: string;
  genericName?: string | null;
  strength?: string | null;
  form: string;
  unit: string;
  priceMinor: number;
  taxPercent: number;
  schedule?: DrugSchedule | null;
  availableStock: number;
  firstBatchId?: string | null;
}

export interface WitnessOption {
  id: string;
  fullName: string;
}

// ---- Step 7: reports -----------------------------------------------------------

export type PharmacyReportKey =
  | "stock-valuation"
  | "movers"
  | "analysis"
  | "sales-register"
  | "purchase-register"
  | "margin"
  | "doctor-sales"
  | "patient-ledger"
  | "gst-hsn"
  | "gstr1"
  | "gstr3b"
  | "scheduled"
  | "day-end"
  | "expiry-list"
  | "stock-statement"
  | "price-list";

export interface PharmacyReportColumn {
  key: string;
  label: string;
  kind: "text" | "int" | "money" | "date" | "percent";
}

export type PharmacyReportRow = Record<string, string | number | null>;

export interface PharmacyReportTable {
  key: PharmacyReportKey;
  title: string;
  from: string;
  to: string;
  columns: PharmacyReportColumn[];
  data: PharmacyReportRow[];
  totals: PharmacyReportRow | null;
  notes: string[];
  meta: { page: number; pageSize: number; total: number };
}

// The filters a report accepts; the print view and the export carry the same ones.
export interface PharmacyReportFilter {
  from?: string;
  to?: string;
  search?: string;
  by?: string;
  mode?: string;
  days?: string;
  patientId?: string;
  schedule?: string;
}

export interface PharmacyReportQuery extends PharmacyReportFilter {
  page?: number;
  pageSize?: number;
}

// ---- Procurement (step 4) ----

export type PurchaseOrderStatus = "DRAFT" | "APPROVED" | "SENT" | "PARTLY_RECEIVED" | "CLOSED" | "CANCELLED";

export const PURCHASE_ORDER_STATUS: Record<PurchaseOrderStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  APPROVED: { label: "Approved", tone: "info" },
  SENT: { label: "Sent to supplier", tone: "info" },
  PARTLY_RECEIVED: { label: "Partly received", tone: "warning" },
  CLOSED: { label: "Closed", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

export interface PharmacyPurchaseOrderSummary {
  id: string;
  orderNumber: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  expectedDate: string | null;
  totalMinor: number;
  lineCount: number;
  createdAt: string;
}

export interface PharmacyPurchaseOrderLine {
  id: string;
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  unit: string;
  quantity: number;
  receivedQuantity: number;
  expectedRateMinor: number;
  lineTotalMinor: number;
}

export interface PharmacyPurchaseOrderDetail extends PharmacyPurchaseOrderSummary {
  note: string | null;
  supplierGstin: string | null;
  supplierDrugLicenceNumber: string | null;
  createdByName: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  sentAt: string | null;
  cancelReason: string | null;
  version: number;
  lines: PharmacyPurchaseOrderLine[];
}

export interface CreatePurchaseOrderBody {
  supplierId: string;
  expectedDate: string | null;
  note: string | null;
  lines: { medicineId: string; quantity: number; expectedRateMinor: number }[];
}

export type UpdatePurchaseOrderBody = CreatePurchaseOrderBody & { version: number };

export interface CancelPurchaseOrderBody {
  version: number;
  reason: string;
}

export interface PurchaseOrdersQuery extends ListQuery {
  status?: PurchaseOrderStatus;
  supplierId?: string;
}

export interface UpdatePurchaseBody {
  version: number;
  supplierInvoiceNumber?: string | null;
  invoiceDate?: string | null;
  invoiceTotalMinor?: number | null;
  note?: string | null;
}

export interface ReversePurchaseBody {
  version: number;
  reason: string;
}

export interface PharmacySupplierSummary {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  drugLicenceNumber: string | null;
  paymentTermsDays: number | null;
  isActive: boolean;
}

export interface PharmacyAgeing {
  outstandingMinor: number;
  bucket0to30Minor: number;
  bucket31to60Minor: number;
  bucket61to90Minor: number;
  bucket90PlusMinor: number;
}

export interface PharmacySupplierDetail extends PharmacySupplierSummary, PharmacyAgeing {
  contactPerson: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  lastPurchaseAt: string | null;
  version: number;
}

export interface UpdatePharmacySupplierBody {
  version: number;
  gstin?: string | null;
  drugLicenceNumber?: string | null;
  paymentTermsDays?: number | null;
}

export interface PharmacyPayableSummary extends PharmacyAgeing {
  supplierId: string;
  supplierName: string;
  paymentTermsDays: number | null;
}

export type SupplierPaymentMode = "CASH" | "BANK" | "UPI" | "CHEQUE";

export const PAYMENT_MODE_LABEL: Record<SupplierPaymentMode, string> = { CASH: "Cash", BANK: "Bank transfer", UPI: "UPI", CHEQUE: "Cheque" };

export interface PharmacySupplierPayment {
  id: string;
  paymentNumber: string;
  supplierId: string;
  supplierName: string;
  purchaseId: string | null;
  purchaseNumber: string | null;
  amountMinor: number;
  mode: SupplierPaymentMode;
  reference: string | null;
  paidOn: string;
  note: string | null;
  recordedByName: string | null;
}

export interface CreatePaymentBody {
  supplierId: string;
  purchaseId: string | null;
  amountMinor: number;
  mode: SupplierPaymentMode;
  reference: string | null;
  paidOn: string;
  note: string | null;
}

export interface PharmacyStatementEntry {
  date: string;
  kind: "INVOICE" | "PAYMENT" | "RETURN";
  reference: string;
  description: string;
  debitMinor: number;
  creditMinor: number;
  balanceMinor: number;
}

export interface PharmacySupplierStatement {
  supplierId: string;
  supplierName: string;
  gstin: string | null;
  drugLicenceNumber: string | null;
  address: string | null;
  from: string | null;
  to: string | null;
  openingMinor: number;
  closingMinor: number;
  entries: PharmacyStatementEntry[];
}

export interface PharmacyReorderSuggestion {
  medicineId: string;
  code: string;
  name: string;
  unit: string;
  quantityOnHand: number;
  reorderLevel: number;
  maxLevel: number;
  onOrder: number;
  suggestedQuantity: number;
  lastCostMinor: number | null;
  leadTimeDays: number | null;
}

// ---- Step 3: medicine master and pricing ----

export interface PharmacyPriceChange {
  id: string;
  field: "priceMinor" | "taxPercent" | "hsnCode";
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  changedByName: string | null;
  changedAt: string;
}

export interface PharmacyBarcodeBatch {
  id: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  mrpMinor: number;
  status: "ACTIVE" | "QUARANTINED" | "RECALLED";
  markdownPercent: number;
  isExpired: boolean;
  isNearExpiry: boolean;
}

export interface PharmacyBarcodeMedicine {
  id: string;
  code: string;
  name: string;
  genericName?: string | null;
  form: string;
  strength?: string | null;
  unit: string;
  priceMinor: number;
  taxPercent: number;
  isActive: boolean;
  quantityOnHand: number;
  manufacturer?: string | null;
  brandName?: string | null;
  unitsPerPack?: number | null;
  packLabel?: string | null;
  barcode: string | null;
  rackLocation?: string | null;
  storageCondition?: StorageCondition | null;
  drugClass?: string | null;
  inFormulary: boolean;
  vedClass?: VedClass | null;
}

export interface PharmacyBarcodeMatch {
  matchedBy: "BARCODE" | "BATCH_NUMBER";
  medicine: PharmacyBarcodeMedicine;
  batches: PharmacyBarcodeBatch[];
}

export interface PharmacyBarcodeLookup {
  matches: PharmacyBarcodeMatch[];
}

export interface PharmacyBatchLabel {
  batchId: string;
  medicineName: string;
  strength?: string | null;
  form: string;
  batchNumber: string;
  expiryDate: string;
  mrpMinor: number;
  barcodeValue: string;
  barcodeFromMedicine: boolean;
}

export interface PharmacyMedicineImportInput {
  csv?: string;
  rows?: Record<string, unknown>[];
  dryRun?: boolean;
}

export interface PharmacyMedicineImportRow {
  row: number;
  code: string;
  name: string;
  status: "OK" | "ERROR";
  errors: string[];
}

export interface PharmacyMedicineImportResult {
  dryRun: boolean;
  total: number;
  valid: number;
  created: number;
  failed: number;
  rows: PharmacyMedicineImportRow[];
}

export type PriceListKind = "GENERAL" | "STAFF" | "INSURANCE" | "CORPORATE";

export interface PharmacyPriceList {
  id: string;
  name: string;
  kind: PriceListKind;
  discountPercent: number;
  isActive: boolean;
  itemCount: number;
  version: number;
}

export interface CreatePharmacyPriceListInput {
  name: string;
  kind?: PriceListKind;
  discountPercent?: number;
  isActive?: boolean;
}

export interface UpdatePharmacyPriceListInput {
  version: number;
  name?: string;
  kind?: PriceListKind;
  discountPercent?: number;
  isActive?: boolean;
}

export interface PharmacyPriceListItem {
  medicineId: string;
  medicineCode: string;
  medicineName: string;
  generalPriceMinor: number;
  priceMinor: number | null;
  discountPercent: number | null;
}

export interface PharmacyPriceListItemInput {
  priceMinor?: number | null;
  discountPercent?: number | null;
}

export interface PharmacyScheme {
  id: string;
  medicineId: string;
  medicineCode?: string | null;
  medicineName?: string | null;
  buyQty: number;
  freeQty: number;
  fromDate: string;
  toDate: string | null;
  isActive: boolean;
  version: number;
}

export interface CreatePharmacySchemeInput {
  medicineId: string;
  buyQty: number;
  freeQty: number;
  fromDate: string;
  toDate?: string | null;
  isActive?: boolean;
}

export interface UpdatePharmacySchemeInput {
  version: number;
  buyQty?: number;
  freeQty?: number;
  fromDate?: string;
  toDate?: string | null;
  isActive?: boolean;
}

// details.marginWarnings of a 422 MARGIN_BELOW_FLOOR.
export interface MarginWarning {
  medicineId?: string;
  medicine?: string;
  marginPercent?: number;
}
