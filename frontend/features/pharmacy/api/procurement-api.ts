import { apiRequest, type Page } from "@/shared/lib/api-client";
import type {
  CancelPurchaseOrderBody,
  CreatePaymentBody,
  CreatePurchaseOrderBody,
  PharmacyAgeing,
  PharmacyPayableSummary,
  PharmacyPurchaseDetail,
  PharmacyPurchaseOrderDetail,
  PharmacyPurchaseOrderSummary,
  PharmacyReorderSuggestion,
  PharmacySupplierDetail,
  PharmacySupplierPayment,
  PharmacySupplierStatement,
  PharmacySupplierSummary,
  PurchaseOrdersQuery,
  ReversePurchaseBody,
  UpdatePharmacySupplierBody,
  UpdatePurchaseBody,
  UpdatePurchaseOrderBody,
} from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;
const post = <T,>(path: string, body: unknown, idempotencyKey?: string) => apiRequest<{ data: T }>(path, { method: "POST", body, idempotencyKey }).then(unwrap);

interface PageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

// Step 4: purchase orders, GRN corrections, the supplier view, payables and payments, reorder.
export const procurementApi = {
  listOrders: (query: PurchaseOrdersQuery) => apiRequest<Page<PharmacyPurchaseOrderSummary>>("/pharmacy/purchase-orders", { query: { ...query } }),
  getOrder: (id: string) => apiRequest<{ data: PharmacyPurchaseOrderDetail }>(`/pharmacy/purchase-orders/${id}`).then(unwrap),
  createOrder: (body: CreatePurchaseOrderBody, idempotencyKey?: string) => post<PharmacyPurchaseOrderDetail>("/pharmacy/purchase-orders", body, idempotencyKey),
  updateOrder: (id: string, body: UpdatePurchaseOrderBody) =>
    apiRequest<{ data: PharmacyPurchaseOrderDetail }>(`/pharmacy/purchase-orders/${id}`, { method: "PATCH", body }).then(unwrap),
  approveOrder: (id: string, version: number) => post<PharmacyPurchaseOrderDetail>(`/pharmacy/purchase-orders/${id}/approve`, { version }),
  sendOrder: (id: string, version: number) => post<PharmacyPurchaseOrderDetail>(`/pharmacy/purchase-orders/${id}/send`, { version }),
  cancelOrder: (id: string, body: CancelPurchaseOrderBody) => post<PharmacyPurchaseOrderDetail>(`/pharmacy/purchase-orders/${id}/cancel`, body),

  updatePurchase: (id: string, body: UpdatePurchaseBody) => post<PharmacyPurchaseDetail>(`/pharmacy/purchases/${id}/update`, body),
  reversePurchase: (id: string, body: ReversePurchaseBody) => post<PharmacyPurchaseDetail>(`/pharmacy/purchases/${id}/reverse`, body),

  listSuppliers: (query: PageQuery) => apiRequest<Page<PharmacySupplierSummary>>("/pharmacy/suppliers", { query: { ...query } }),
  getSupplier: (id: string) => apiRequest<{ data: PharmacySupplierDetail }>(`/pharmacy/suppliers/${id}`).then(unwrap),
  updateSupplier: (id: string, body: UpdatePharmacySupplierBody) =>
    apiRequest<{ data: PharmacySupplierDetail }>(`/pharmacy/suppliers/${id}`, { method: "PATCH", body }).then(unwrap),
  getStatement: (id: string, query: { from?: string; to?: string }) =>
    apiRequest<{ data: PharmacySupplierStatement }>(`/pharmacy/suppliers/${id}/statement`, { query: { ...query } }).then(unwrap),

  listPayables: (query: PageQuery) => apiRequest<Page<PharmacyPayableSummary> & { summary: PharmacyAgeing }>("/pharmacy/payables", { query: { ...query } }),
  listPayments: (query: PageQuery & { supplierId?: string }) => apiRequest<Page<PharmacySupplierPayment>>("/pharmacy/supplier-payments", { query: { ...query } }),
  createPayment: (body: CreatePaymentBody, idempotencyKey?: string) => post<PharmacySupplierPayment>("/pharmacy/supplier-payments", body, idempotencyKey),

  listReorder: (query: PageQuery) => apiRequest<Page<PharmacyReorderSuggestion>>("/pharmacy/reorder-suggestions", { query: { ...query } }),
};
