"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { stockControlApi as api } from "../api/stock-control-api";
import type {
  CountsQuery,
  CreateCountBody,
  CreateRecallBody,
  CreateStoreBody,
  CreateTransferBody,
  EnterCountsBody,
  NearExpiryQuery,
  RecallsQuery,
  TransfersQuery,
  UpdateStoreBody,
  WriteOffBody,
} from "../stock-control-types";

const key = (...parts: unknown[]) => ["pharmacy", "stock-control", ...parts] as const;

// Stock changes show up in batches, the overview and every stock-control list.
function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["pharmacy"] });
}

export const useRecalls = (query: RecallsQuery) => useQuery({ queryKey: key("recalls", query), queryFn: () => api.listRecalls(query), placeholderData: keepPreviousData });
export const useRecall = (id: string) => useQuery({ queryKey: key("recall", id), queryFn: () => api.getRecall(id) });
export const useRecallPatients = (id: string) => useQuery({ queryKey: key("recall-patients", id), queryFn: () => api.recallPatients(id), gcTime: 0 });
export const useStores = () => useQuery({ queryKey: key("stores"), queryFn: api.listStores });
export const useCounts = (query: CountsQuery) => useQuery({ queryKey: key("counts", query), queryFn: () => api.listCounts(query), placeholderData: keepPreviousData });
export const useCount = (id: string) => useQuery({ queryKey: key("count", id), queryFn: () => api.getCount(id) });
export const useTransfers = (query: TransfersQuery) => useQuery({ queryKey: key("transfers", query), queryFn: () => api.listTransfers(query), placeholderData: keepPreviousData });
export const useTransfer = (id: string) => useQuery({ queryKey: key("transfer", id), queryFn: () => api.getTransfer(id) });
export const useNearExpiry = (query: NearExpiryQuery) => useQuery({ queryKey: key("near-expiry", query), queryFn: () => api.nearExpiry(query), placeholderData: keepPreviousData });
export const useNearExpiryRules = () => useQuery({ queryKey: key("rules"), queryFn: api.getRules });

export function useHoldBatch() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (v: { id: string; reason: string }) => api.holdBatch(v.id, v.reason), onSuccess: refresh });
}
export function useReleaseBatch() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api.releaseBatch(id), onSuccess: refresh });
}
export function useSetMarkdown() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (v: { id: string; percent: number }) => api.setMarkdown(v.id, v.percent), onSuccess: refresh });
}
export function useCreateRecall() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateRecallBody) => api.createRecall(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}
export function useCreateStore() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateStoreBody) => api.createStore(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}
export function useUpdateStore() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (v: { id: string; body: UpdateStoreBody }) => api.updateStore(v.id, v.body), onSuccess: refresh });
}
export function useCreateCount() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateCountBody) => api.createCount(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}
export function useEnterCounts(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: EnterCountsBody) => api.enterCounts(id, body), onSuccess: refresh });
}
export function useCountAction(id: string, action: "submit" | "approve") {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (version: number) => (action === "submit" ? api.submitCount(id, version) : api.approveCount(id, version)), onSuccess: refresh });
}
export function useCreateTransfer() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateTransferBody) => api.createTransfer(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}
export function useTransferAction(id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (v: { action: "issue" | "receive" | "cancel"; version: number }) => api.transferAction(id, v.action, v.version), onSuccess: refresh });
}
export function useSaveRules() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: api.saveRules, onSuccess: refresh });
}
export function useWriteOff() {
  const refresh = useRefresh();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: WriteOffBody) => api.writeOff(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      refresh();
    },
  });
}
