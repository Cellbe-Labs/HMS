import { ApiError, apiRequest, apiUrl, type Page } from "@/shared/lib/api-client";
import type {
  CreatePharmacyPriceListInput,
  CreatePharmacySchemeInput,
  MarginWarning,
  PharmacyBarcodeLookup,
  PharmacyBatchLabel,
  PharmacyMedicineImportInput,
  PharmacyMedicineImportResult,
  PharmacyPriceChange,
  PharmacyPriceList,
  PharmacyPriceListItem,
  PharmacyPriceListItemInput,
  PharmacyScheme,
  UpdatePharmacyPriceListInput,
  UpdatePharmacySchemeInput,
} from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

export interface PagedQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

// Medicine master and pricing (step 3): price history, barcode, labels, import, price lists, schemes.
export const pricingApi = {
  priceHistory: (medicineId: string, query: PagedQuery) =>
    apiRequest<Page<PharmacyPriceChange>>(`/pharmacy/medicines/${medicineId}/price-history`, { query: { ...query } }),
  // null when nothing matches (the API answers 404).
  async barcode(code: string): Promise<PharmacyBarcodeLookup | null> {
    try {
      return await apiRequest<{ data: PharmacyBarcodeLookup }>(`/pharmacy/barcode/${encodeURIComponent(code)}`).then(unwrap);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
  batchLabel: (batchId: string) => apiRequest<{ data: PharmacyBatchLabel }>(`/pharmacy/batches/${batchId}/label`).then(unwrap),

  importMedicines: (body: PharmacyMedicineImportInput) =>
    apiRequest<{ data: PharmacyMedicineImportResult }>("/pharmacy/medicine-import", { method: "POST", body }).then(unwrap),
  importTemplateUrl: () => apiUrl("/pharmacy/medicine-import/template"),

  listPriceLists: (query: PagedQuery & { isActive?: boolean }) => apiRequest<Page<PharmacyPriceList>>("/pharmacy/price-lists", { query: { ...query } }),
  getPriceList: (id: string) => apiRequest<{ data: PharmacyPriceList }>(`/pharmacy/price-lists/${id}`).then(unwrap),
  createPriceList: (body: CreatePharmacyPriceListInput, idempotencyKey?: string) =>
    apiRequest<{ data: PharmacyPriceList }>("/pharmacy/price-lists", { method: "POST", body, idempotencyKey }).then(unwrap),
  updatePriceList: (id: string, body: UpdatePharmacyPriceListInput) =>
    apiRequest<{ data: PharmacyPriceList }>(`/pharmacy/price-lists/${id}`, { method: "PATCH", body }).then(unwrap),
  deletePriceList: (id: string) => apiRequest<void>(`/pharmacy/price-lists/${id}`, { method: "DELETE" }),
  listPriceListItems: (id: string, query: PagedQuery) => apiRequest<Page<PharmacyPriceListItem>>(`/pharmacy/price-lists/${id}/items`, { query: { ...query } }),
  setPriceListItem: (id: string, medicineId: string, body: PharmacyPriceListItemInput) =>
    apiRequest<{ data: PharmacyPriceListItem }>(`/pharmacy/price-lists/${id}/items/${medicineId}`, { method: "PUT", body }).then(unwrap),
  removePriceListItem: (id: string, medicineId: string) => apiRequest<void>(`/pharmacy/price-lists/${id}/items/${medicineId}`, { method: "DELETE" }),

  listSchemes: (query: PagedQuery & { medicineId?: string; isActive?: boolean }) => apiRequest<Page<PharmacyScheme>>("/pharmacy/schemes", { query: { ...query } }),
  createScheme: (body: CreatePharmacySchemeInput, idempotencyKey?: string) =>
    apiRequest<{ data: PharmacyScheme }>("/pharmacy/schemes", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateScheme: (id: string, body: UpdatePharmacySchemeInput) => apiRequest<{ data: PharmacyScheme }>(`/pharmacy/schemes/${id}`, { method: "PATCH", body }).then(unwrap),
  deleteScheme: (id: string) => apiRequest<void>(`/pharmacy/schemes/${id}`, { method: "DELETE" }),
};

// The lines below the margin floor when the API answers 422 MARGIN_BELOW_FLOOR; null for any other error.
export function marginWarningsOf(error: unknown): MarginWarning[] | null {
  if (!(error instanceof ApiError) || error.code !== "MARGIN_BELOW_FLOOR") return null;
  const found = (error.details as { marginWarnings?: unknown } | null | undefined)?.marginWarnings;
  return Array.isArray(found) ? (found as MarginWarning[]) : [];
}

// 409 BARCODE_IN_USE: another medicine has this barcode.
export const isBarcodeInUse = (error: unknown) => error instanceof ApiError && error.code === "BARCODE_IN_USE";
