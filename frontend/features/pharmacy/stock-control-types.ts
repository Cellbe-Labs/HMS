// Step 5 (stock control) response and request types, matching backend/openapi.yaml.
import type { Tone } from "@/shared/components/status-pill";

export type BatchStatusValue = "ACTIVE" | "QUARANTINED" | "RECALLED";
export type RecallSource = "MANUFACTURER" | "REGULATOR" | "INTERNAL";
export type StoreKind = "MAIN" | "OPD_COUNTER" | "IPD_STORE" | "OTHER";
export type CountStatus = "DRAFT" | "COUNTING" | "SUBMITTED" | "APPROVED";
export type TransferStatus = "REQUESTED" | "IN_TRANSIT" | "RECEIVED" | "CANCELLED";

export const RECALL_SOURCE_LABEL: Record<RecallSource, string> = { MANUFACTURER: "Manufacturer", REGULATOR: "Regulator", INTERNAL: "Internal" };
export const STORE_KIND_LABEL: Record<StoreKind, string> = { MAIN: "Main store", OPD_COUNTER: "OPD counter", IPD_STORE: "Ward store", OTHER: "Other" };
export const COUNT_STATUS: Record<CountStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  COUNTING: { label: "Counting", tone: "primary" },
  SUBMITTED: { label: "Waiting for approval", tone: "warning" },
  APPROVED: { label: "Approved", tone: "success" },
};
export const TRANSFER_STATUS: Record<TransferStatus, { label: string; tone: Tone }> = {
  REQUESTED: { label: "Requested", tone: "info" },
  IN_TRANSIT: { label: "In transit", tone: "warning" },
  RECEIVED: { label: "Received", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
};

interface ListQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}
export type RecallsQuery = ListQuery;
export interface CountsQuery extends ListQuery {
  status?: CountStatus;
}
export interface TransfersQuery extends ListQuery {
  status?: TransferStatus;
}
export interface NearExpiryQuery extends ListQuery {
  view?: "near" | "expired";
  markedDown?: boolean;
}

export interface PharmacyBatchStatusResult {
  id: string;
  status: BatchStatusValue;
}
export interface PharmacyMarkdownResult {
  id: string;
  markdownPercent: number;
}
export interface CreateRecallBody {
  batchId: string;
  source: RecallSource;
  reason: string;
  recallDate: string;
  supplierName?: string | null;
  noticeText?: string | null;
}
export interface PharmacyRecallSummary {
  id: string;
  recallNumber: string;
  batchId: string;
  medicineName: string;
  batchNumber: string;
  source: RecallSource;
  reason: string;
  recallDate: string;
  quantityAtRecall: number;
}
export interface PharmacyRecallTraceRow {
  saleId: string;
  saleNumber: string;
  date: string;
  patientId: string | null;
  patientName: string | null;
  uhid: string | null;
  quantity: number;
  returnedQuantity: number;
}
export interface PharmacyRecallDetail {
  id: string;
  recallNumber: string;
  batchId: string;
  medicineId: string;
  medicineName: string;
  batchNumber: string;
  expiryDate: string;
  source: RecallSource;
  reason: string;
  recallDate: string;
  supplierName: string | null;
  noticeText: string | null;
  quantityAtRecall: number;
  quantityInHospital: number;
  quantitySold: number;
  patientCount: number;
  trace: PharmacyRecallTraceRow[];
}
export interface PharmacyRecallPatient {
  patientId: string;
  patientName: string | null;
  uhid: string | null;
  phone: string | null;
  quantity: number;
  lastSaleDate: string | null;
}

export interface PharmacyStore {
  id: string | null;
  code: string;
  name: string;
  kind: StoreKind;
  isActive: boolean;
  version: number;
  batchCount: number;
  unitCount: number;
  costValueMinor: number;
}
export interface CreateStoreBody {
  code: string;
  name: string;
  kind?: "OPD_COUNTER" | "IPD_STORE" | "OTHER";
}
export interface UpdateStoreBody {
  name?: string;
  kind?: "OPD_COUNTER" | "IPD_STORE" | "OTHER";
  isActive?: boolean;
  version: number;
}

export interface CreateCountBody {
  storeId?: string | null;
  note?: string | null;
}
export interface PharmacyStockCountSummary {
  id: string;
  countNumber: string;
  storeId: string | null;
  storeName: string | null;
  status: CountStatus;
  lineCount: number;
  createdAt: string;
  approvedAt: string | null;
}
export interface PharmacyStockCountLine {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  systemQuantity: number;
  countedQuantity: number | null;
  unitCostMinor: number;
  variance: number | null;
  varianceValueMinor: number | null;
}
export interface PharmacyStockCountDetail {
  id: string;
  countNumber: string;
  storeId: string | null;
  storeName: string | null;
  status: CountStatus;
  note: string | null;
  version: number;
  createdAt: string;
  submittedAt: string | null;
  submittedByName: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  summary: { lineCount: number; countedLines: number; shortageValueMinor: number; surplusValueMinor: number; netVarianceValueMinor: number };
  lines: PharmacyStockCountLine[];
}
export interface EnterCountsBody {
  version: number;
  lines: { lineId: string; countedQuantity: number | null }[];
}

export interface CreateTransferBody {
  fromStoreId?: string | null;
  toStoreId?: string | null;
  note?: string | null;
  lines: { batchId: string; quantity: number }[];
}
export interface PharmacyTransferSummary {
  id: string;
  transferNumber: string;
  fromStoreName: string | null;
  toStoreName: string | null;
  status: TransferStatus;
  lineCount: number;
  createdAt: string;
}
export interface PharmacyTransferLine {
  id: string;
  medicineId: string;
  medicineName: string;
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
}
export interface PharmacyTransferDetail {
  id: string;
  transferNumber: string;
  fromStoreId: string | null;
  fromStoreName: string | null;
  toStoreId: string | null;
  toStoreName: string | null;
  status: TransferStatus;
  note: string | null;
  version: number;
  createdAt: string;
  createdByName: string | null;
  issuedAt: string | null;
  issuedByName: string | null;
  receivedAt: string | null;
  receivedByName: string | null;
  lines: PharmacyTransferLine[];
}

export interface PharmacyNearExpiryRow {
  id: string;
  medicineId: string;
  medicineName: string;
  medicineCode: string;
  category: string | null;
  schedule: "H" | "H1" | "X" | "NDPS" | null;
  batchNumber: string;
  expiryDate: string;
  daysToExpiry: number;
  quantity: number;
  unitCostMinor: number;
  costValueMinor: number;
  sellingPriceMinor: number;
  markdownPercent: number;
  markedDownPriceMinor: number;
  status: BatchStatusValue;
  storeName: string | null;
  isExpired: boolean;
}
export interface PharmacyNearExpiryList {
  data: PharmacyNearExpiryRow[];
  meta: { page: number; pageSize: number; total: number };
  summary: { view: "near" | "expired"; defaultDays: number; costValueMinor: number };
}
export interface PharmacyNearExpiryRules {
  defaultDays: number;
  rules: { category: string; days: number }[];
}
export interface WriteOffBody {
  batchIds: string[];
  reason: string;
  witnessId?: string | null;
}
export interface PharmacyWriteOffResult {
  batchCount: number;
  unitCount: number;
  costValueMinor: number;
}
