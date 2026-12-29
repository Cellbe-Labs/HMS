"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { CACHE, POLL } from "@/shared/lib/query-policy";
import { pantryApi, type PantryItemBody, type PantryOrderBody } from "../api/diet-api";
import type { PantryItem, PantryItemsQuery, PantryOrder, PantryOrdersQuery } from "../types";

export const pantryKeys = {
  all: ["diet", "pantry"] as const,
  items: ["diet", "pantry", "items"] as const,
  itemList: (query: PantryItemsQuery) => ["diet", "pantry", "items", query] as const,
  context: (admissionId: string) => ["diet", "pantry", "context", admissionId] as const,
  orders: ["diet", "pantry", "orders"] as const,
  orderList: (query: PantryOrdersQuery) => ["diet", "pantry", "orders", query] as const,
};

export function usePantryItems(query: PantryItemsQuery, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: pantryKeys.itemList(query), queryFn: () => pantryApi.listItems(query), placeholderData: keepPreviousData, enabled: options.enabled ?? true });
}

export function useSavePantryItem(existing: PantryItem | null) {
  const idem = useIdempotencyKey();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ isAvailable, ...body }: PantryItemBody & { isAvailable: boolean }) => {
      if (existing) return pantryApi.updateItem(existing.id, { ...body, isAvailable, version: existing.version });
      return pantryApi.createItem(body, idem.keyFor(body));
    },
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: pantryKeys.items });
    },
  });
}

export function usePantryAdmitted(query: { page: number; pageSize: number; search?: string }) {
  return useQuery({ queryKey: ["diet", "pantry", "admitted", query], queryFn: () => pantryApi.admitted(query), placeholderData: keepPreviousData });
}

export function usePantryOrderContext(admissionId: string) {
  return useQuery({ queryKey: pantryKeys.context(admissionId), queryFn: () => pantryApi.orderContext(admissionId), enabled: admissionId !== "", ...CACHE.record });
}

export function usePlacePantryOrder(admissionId: string) {
  const idem = useIdempotencyKey();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PantryOrderBody) => pantryApi.placeOrder(admissionId, body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: pantryKeys.orders });
    },
  });
}

// The pantry keeps the queue open through the day.
export function usePantryOrders(query: PantryOrdersQuery) {
  return useQuery({ queryKey: pantryKeys.orderList(query), queryFn: () => pantryApi.listOrders(query), placeholderData: keepPreviousData, ...CACHE.live(POLL.board) });
}

export type PantryStep = { kind: "prepare" } | { kind: "deliver" } | { kind: "cancel"; reason: string };

export function useMovePantryOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ order, step }: { order: PantryOrder; step: PantryStep }) => {
      if (step.kind === "prepare") return pantryApi.startPreparing(order.id, order.version);
      if (step.kind === "deliver") return pantryApi.deliver(order.id, order.version);
      return pantryApi.cancel(order.id, order.version, step.reason);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: pantryKeys.orders }),
  });
}
