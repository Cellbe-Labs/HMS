import { apiRequest, type Page } from "@/shared/lib/api-client";
import type {
  CountsQuery,
  CreateCountBody,
  CreateRecallBody,
  CreateStoreBody,
  CreateTransferBody,
  EnterCountsBody,
  NearExpiryQuery,
  PharmacyBatchStatusResult,
  PharmacyMarkdownResult,
  PharmacyNearExpiryList,
  PharmacyNearExpiryRules,
  PharmacyRecallDetail,
  PharmacyRecallPatient,
  PharmacyRecallSummary,
  PharmacyStockCountDetail,
  PharmacyStockCountSummary,
  PharmacyStore,
  PharmacyTransferDetail,
  PharmacyTransferSummary,
  PharmacyWriteOffResult,
  RecallsQuery,
  TransfersQuery,
  UpdateStoreBody,
  WriteOffBody,
} from "../stock-control-types";

const unwrap = <T,>(res: { data: T }) => res.data;
const post = <T,>(path: string, body: unknown, idempotencyKey?: string) => apiRequest<{ data: T }>(path, { method: "POST", body, idempotencyKey }).then(unwrap);

export const stockControlApi = {
  holdBatch: (id: string, reason: string) => post<PharmacyBatchStatusResult>(`/pharmacy/batches/${id}/hold`, { reason }),
  releaseBatch: (id: string, note?: string) => post<PharmacyBatchStatusResult>(`/pharmacy/batches/${id}/release`, { note: note ?? null }),
  setMarkdown: (id: string, percent: number) => post<PharmacyMarkdownResult>(`/pharmacy/batches/${id}/markdown`, { percent }),

  listRecalls: (query: RecallsQuery) => apiRequest<Page<PharmacyRecallSummary>>("/pharmacy/recalls", { query: { ...query } }),
  getRecall: (id: string) => apiRequest<{ data: PharmacyRecallDetail }>(`/pharmacy/recalls/${id}`).then(unwrap),
  recallPatients: (id: string) => apiRequest<{ data: PharmacyRecallPatient[] }>(`/pharmacy/recalls/${id}/patients`).then(unwrap),
  createRecall: (body: CreateRecallBody, key?: string) => post<PharmacyRecallDetail>("/pharmacy/recalls", body, key),

  listStores: () => apiRequest<{ data: PharmacyStore[] }>("/pharmacy/stores").then(unwrap),
  createStore: (body: CreateStoreBody, key?: string) => post<PharmacyStore[]>("/pharmacy/stores", body, key),
  updateStore: (id: string, body: UpdateStoreBody) => apiRequest<{ data: PharmacyStore[] }>(`/pharmacy/stores/${id}`, { method: "PATCH", body }).then(unwrap),

  listCounts: (query: CountsQuery) => apiRequest<Page<PharmacyStockCountSummary>>("/pharmacy/stock-counts", { query: { ...query } }),
  getCount: (id: string) => apiRequest<{ data: PharmacyStockCountDetail }>(`/pharmacy/stock-counts/${id}`).then(unwrap),
  createCount: (body: CreateCountBody, key?: string) => post<PharmacyStockCountDetail>("/pharmacy/stock-counts", body, key),
  enterCounts: (id: string, body: EnterCountsBody) => post<PharmacyStockCountDetail>(`/pharmacy/stock-counts/${id}/counts`, body),
  submitCount: (id: string, version: number) => post<PharmacyStockCountDetail>(`/pharmacy/stock-counts/${id}/submit`, { version }),
  approveCount: (id: string, version: number) => post<PharmacyStockCountDetail>(`/pharmacy/stock-counts/${id}/approve`, { version }),

  listTransfers: (query: TransfersQuery) => apiRequest<Page<PharmacyTransferSummary>>("/pharmacy/transfers", { query: { ...query } }),
  getTransfer: (id: string) => apiRequest<{ data: PharmacyTransferDetail }>(`/pharmacy/transfers/${id}`).then(unwrap),
  createTransfer: (body: CreateTransferBody, key?: string) => post<PharmacyTransferDetail>("/pharmacy/transfers", body, key),
  transferAction: (id: string, action: "issue" | "receive" | "cancel", version: number) => post<PharmacyTransferDetail>(`/pharmacy/transfers/${id}/${action}`, { version }),

  nearExpiry: (query: NearExpiryQuery) => apiRequest<PharmacyNearExpiryList>("/pharmacy/near-expiry", { query: { ...query } }),
  getRules: () => apiRequest<{ data: PharmacyNearExpiryRules }>("/pharmacy/near-expiry/rules").then(unwrap),
  saveRules: (rules: PharmacyNearExpiryRules["rules"]) => apiRequest<{ data: PharmacyNearExpiryRules }>("/pharmacy/near-expiry/rules", { method: "PUT", body: { rules } }).then(unwrap),
  writeOff: (body: WriteOffBody, key?: string) => post<PharmacyWriteOffResult>("/pharmacy/near-expiry/write-off", body, key),
};
