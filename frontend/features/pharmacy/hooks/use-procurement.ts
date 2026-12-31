"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { pharmacyApi } from "../api/pharmacy-api";
import { procurementApi } from "../api/procurement-api";
import type {
  CancelPurchaseOrderBody,
  CreatePaymentBody,
  CreatePurchaseOrderBody,
  PurchaseOrdersQuery,
  ReversePurchaseBody,
  UpdatePharmacySupplierBody,
  UpdatePurchaseBody,
  UpdatePurchaseOrderBody,
} from "../types";

interface PageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
}

const keys = {
  orders: (q: PurchaseOrdersQuery) => ["pharmacy", "purchase-orders", q] as const,
  order: (id: string) => ["pharmacy", "purchase-order", id] as const,
  suppliers: (q: PageQuery) => ["pharmacy", "supplier-master", q] as const,
  supplier: (id: string) => ["pharmacy", "supplier", id] as const,
  statement: (id: string, q: { from?: string; to?: string }) => ["pharmacy", "supplier-statement", id, q] as const,
  payables: (q: PageQuery) => ["pharmacy", "payables", q] as const,
  payments: (q: PageQuery & { supplierId?: string }) => ["pharmacy", "supplier-payments", q] as const,
  reorder: (q: PageQuery) => ["pharmacy", "reorder", q] as const,
};

// Everything procurement touches hangs under ["pharmacy", ...], so one invalidation refreshes it.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["pharmacy"] });
}

export function usePurchaseOrders(query: PurchaseOrdersQuery) {
  return useQuery({ queryKey: keys.orders(query), queryFn: () => procurementApi.listOrders(query), placeholderData: keepPreviousData });
}

export function usePurchaseOrder(id: string) {
  return useQuery({ queryKey: keys.order(id), queryFn: () => procurementApi.getOrder(id), enabled: id !== "" });
}

export function useCreatePurchaseOrder() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreatePurchaseOrderBody) => procurementApi.createOrder(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}

export function useUpdatePurchaseOrder(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: UpdatePurchaseOrderBody) => procurementApi.updateOrder(id, body), onSuccess: refresh });
}

export function useApprovePurchaseOrder(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (version: number) => procurementApi.approveOrder(id, version), onSuccess: refresh });
}

export function useSendPurchaseOrder(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (version: number) => procurementApi.sendOrder(id, version), onSuccess: refresh });
}

export function useCancelPurchaseOrder(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: CancelPurchaseOrderBody) => procurementApi.cancelOrder(id, body), onSuccess: refresh });
}

export function useUpdatePurchase(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: UpdatePurchaseBody) => procurementApi.updatePurchase(id, body), onSuccess: refresh });
}

export function useReversePurchase(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ReversePurchaseBody) => procurementApi.reversePurchase(id, body), onSuccess: refresh });
}

export function useSupplierMaster(query: PageQuery) {
  return useQuery({ queryKey: keys.suppliers(query), queryFn: () => procurementApi.listSuppliers(query), placeholderData: keepPreviousData });
}

export function useSupplierDetail(id: string) {
  return useQuery({ queryKey: keys.supplier(id), queryFn: () => procurementApi.getSupplier(id) });
}

export function useUpdateSupplierTerms(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: UpdatePharmacySupplierBody) => procurementApi.updateSupplier(id, body), onSuccess: refresh });
}

export function useSupplierStatement(id: string, query: { from?: string; to?: string }) {
  return useQuery({ queryKey: keys.statement(id, query), queryFn: () => procurementApi.getStatement(id, query) });
}

export function usePayables(query: PageQuery) {
  return useQuery({ queryKey: keys.payables(query), queryFn: () => procurementApi.listPayables(query), placeholderData: keepPreviousData });
}

export function useSupplierPayments(query: PageQuery & { supplierId?: string }) {
  return useQuery({ queryKey: keys.payments(query), queryFn: () => procurementApi.listPayments(query), placeholderData: keepPreviousData });
}

export function useCreatePayment() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreatePaymentBody) => procurementApi.createPayment(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}

export function useReorderSuggestions(query: PageQuery) {
  return useQuery({ queryKey: keys.reorder(query), queryFn: () => procurementApi.listReorder(query), placeholderData: keepPreviousData });
}

export function usePurchase(id: string) {
  return useQuery({ queryKey: ["pharmacy", "purchase", id] as const, queryFn: () => pharmacyApi.getPurchase(id), enabled: id !== "" });
}
