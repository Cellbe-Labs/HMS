"use client";

import { keepPreviousData, skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { pricingApi, type PagedQuery } from "../api/pricing-api";
import type { CreatePharmacyPriceListInput, CreatePharmacySchemeInput, PharmacyMedicineImportInput, PharmacyPriceListItemInput, UpdatePharmacyPriceListInput, UpdatePharmacySchemeInput } from "../types";
import { pharmacyKeys } from "./use-pharmacy";

export const pricingKeys = {
  priceHistory: (id: string, query: PagedQuery) => ["pharmacy", "price-history", id, query] as const,
  barcode: (code: string) => ["pharmacy", "barcode", code] as const,
  label: (batchId: string) => ["pharmacy", "batch-label", batchId] as const,
  priceLists: ["pharmacy", "price-lists"] as const,
  priceListList: (query: object) => ["pharmacy", "price-lists", "list", query] as const,
  priceList: (id: string) => ["pharmacy", "price-lists", "one", id] as const,
  priceListItems: (id: string, query: object) => ["pharmacy", "price-lists", "items", id, query] as const,
  schemes: ["pharmacy", "schemes"] as const,
  schemeList: (query: object) => ["pharmacy", "schemes", "list", query] as const,
};

// Loaded only when `enabled` (the history panel is opened).
export function usePriceHistory(medicineId: string | undefined, query: PagedQuery, enabled = true) {
  return useQuery({
    queryKey: pricingKeys.priceHistory(medicineId ?? "", query),
    queryFn: medicineId && enabled ? () => pricingApi.priceHistory(medicineId, query) : skipToken,
    placeholderData: keepPreviousData,
  });
}

export function useBatchLabel(batchId: string | undefined) {
  return useQuery({ queryKey: pricingKeys.label(batchId ?? ""), queryFn: batchId ? () => pricingApi.batchLabel(batchId) : skipToken });
}

export function useImportMedicines() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PharmacyMedicineImportInput) => pricingApi.importMedicines(body),
    onSuccess: (result) => {
      if (!result.dryRun && result.created > 0) void queryClient.invalidateQueries({ queryKey: pharmacyKeys.medicines });
    },
  });
}

export function usePriceLists(query: PagedQuery & { isActive?: boolean }, enabled = true) {
  return useQuery({ queryKey: pricingKeys.priceListList(query), queryFn: () => pricingApi.listPriceLists(query), placeholderData: keepPreviousData, enabled });
}

export function usePriceList(id: string | undefined) {
  return useQuery({ queryKey: pricingKeys.priceList(id ?? ""), queryFn: id ? () => pricingApi.getPriceList(id) : skipToken });
}

export function useCreatePriceList() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreatePharmacyPriceListInput) => pricingApi.createPriceList(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      void queryClient.invalidateQueries({ queryKey: pricingKeys.priceLists });
    },
  });
}

export function useUpdatePriceList() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePharmacyPriceListInput }) => pricingApi.updatePriceList(id, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.priceLists }),
  });
}

export function useDeletePriceList() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => pricingApi.deletePriceList(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.priceLists }),
  });
}

export function usePriceListItems(id: string, query: PagedQuery) {
  return useQuery({ queryKey: pricingKeys.priceListItems(id, query), queryFn: () => pricingApi.listPriceListItems(id, query), placeholderData: keepPreviousData });
}

export function useSetPriceListItem(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ medicineId, body }: { medicineId: string; body: PharmacyPriceListItemInput }) => pricingApi.setPriceListItem(id, medicineId, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.priceLists }),
  });
}

export function useRemovePriceListItem(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (medicineId: string) => pricingApi.removePriceListItem(id, medicineId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.priceLists }),
  });
}

export function useSchemes(query: PagedQuery & { medicineId?: string; isActive?: boolean }) {
  return useQuery({ queryKey: pricingKeys.schemeList(query), queryFn: () => pricingApi.listSchemes(query), placeholderData: keepPreviousData });
}

export function useCreateScheme() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreatePharmacySchemeInput) => pricingApi.createScheme(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      void queryClient.invalidateQueries({ queryKey: pricingKeys.schemes });
    },
  });
}

export function useUpdateScheme() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePharmacySchemeInput }) => pricingApi.updateScheme(id, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.schemes }),
  });
}

export function useDeleteScheme() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => pricingApi.deleteScheme(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: pricingKeys.schemes }),
  });
}
