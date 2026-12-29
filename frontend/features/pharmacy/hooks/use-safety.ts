"use client";

import { keepPreviousData, skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { CACHE, POLL } from "@/shared/lib/query-policy";
import { safetyApi } from "../api/safety-api";
import type {
  ClosePharmacyPendingItemInput,
  CreatePharmacyExternalPrescriptionInput,
  CreatePharmacyInteractionInput,
  InteractionsQuery,
  PharmacySafetyCheckInput,
  UpdatePharmacyInteractionInput,
  UpdatePharmacyMedicineSafetyInput,
} from "../safety-types";

const key = (...parts: unknown[]) => ["pharmacy", "safety", ...parts] as const;

export const useInteractions = (query: InteractionsQuery) =>
  useQuery({ queryKey: key("interactions", query), queryFn: () => safetyApi.listInteractions(query), placeholderData: keepPreviousData });

export function useCreateInteraction() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreatePharmacyInteractionInput) => safetyApi.createInteraction(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: key("interactions") });
    },
  });
}

export function useUpdateInteraction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdatePharmacyInteractionInput }) => safetyApi.updateInteraction(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("interactions") }),
  });
}

export const useMedicineSafety = (medicineId: string | null) =>
  useQuery({ queryKey: key("limits", medicineId), queryFn: medicineId ? () => safetyApi.getMedicineSafety(medicineId) : skipToken });

export function useSaveMedicineSafety() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ medicineId, body }: { medicineId: string; body: UpdatePharmacyMedicineSafetyInput }) => safetyApi.saveMedicineSafety(medicineId, body),
    onSuccess: (saved) => queryClient.setQueryData(key("limits", saved.medicineId), saved),
  });
}

// The warnings for the medicines in a basket, refreshed as the basket changes. Nothing is asked
// until there is a medicine. The body is part of the key, so the same basket is not asked twice.
export function useSafetyCheck(body: PharmacySafetyCheckInput | null) {
  return useQuery({
    queryKey: key("check", body),
    queryFn: body ? () => safetyApi.check(body) : skipToken,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });
}

export const useSaleCounselling = (saleId: string) => useQuery({ queryKey: key("counselling", saleId), queryFn: () => safetyApi.counselling(saleId) });

export const useExternalPrescriptions = (query: { page?: number; pageSize?: number; search?: string; patientId?: string }) =>
  useQuery({ queryKey: key("external", query), queryFn: () => safetyApi.listExternal(query), placeholderData: keepPreviousData });

export const useExternalPrescription = (id: string | null) =>
  useQuery({ queryKey: key("external-one", id), queryFn: id ? () => safetyApi.getExternal(id) : skipToken });

export function useCreateExternalPrescription() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: async ({ body, file }: { body: CreatePharmacyExternalPrescriptionInput; file: File | null }) => {
      const created = await safetyApi.createExternal(body, idem.keyFor(body));
      // The record is kept either way; a failed upload can be retried from its detail.
      return file ? safetyApi.uploadExternalDocument(created.id, file) : created;
    },
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: key("external") });
    },
  });
}

export function useUploadExternalDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => safetyApi.uploadExternalDocument(id, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key("external") }),
  });
}

export const usePendingItems = (query: { page?: number; pageSize?: number; search?: string }) =>
  useQuery({ queryKey: key("pending", query), queryFn: () => safetyApi.listPending(query), placeholderData: keepPreviousData, ...CACHE.live(POLL.board) });

export function useClosePendingItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: ClosePharmacyPendingItemInput }) => safetyApi.closePending(id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pharmacy"] }),
  });
}

// Polled while the worklist is open, so a prescription finished in a consulting room shows up on its own.
export const useWorklistSummary = () => useQuery({ queryKey: key("worklist-summary"), queryFn: safetyApi.worklistSummary, ...CACHE.live(POLL.board) });
