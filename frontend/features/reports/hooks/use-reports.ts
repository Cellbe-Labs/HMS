"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { reportsApi } from "../api/reports-api";
import type { DateRange, PendingDuesQuery } from "../types";

export const reportsKeys = {
  all: ["reports"] as const,
  dashboardSummary: ["reports", "dashboard-summary"] as const,
  dailySummary: (date: string) => ["reports", "daily-summary", date] as const,
  revenue: (range: DateRange) => ["reports", "revenue", range] as const,
  bedOccupancy: ["reports", "bed-occupancy"] as const,
  pharmacy: (range: DateRange) => ["reports", "pharmacy", range] as const,
  collectionByUser: (range: DateRange) => ["reports", "collection-by-user", range] as const,
  dischargesUnpaid: (query: object) => ["reports", "discharges-unpaid", query] as const,
  draftBills: (query: object) => ["reports", "draft-bills", query] as const,
  pendingDues: (query: PendingDuesQuery) => ["reports", "pending-dues", query] as const,
};

// A range is ready once both ends are set and in order.
const validRange = (range: DateRange) => Boolean(range.from && range.to && range.from <= range.to);

export function useDailySummary(date: string) {
  return useQuery({ queryKey: reportsKeys.dailySummary(date), queryFn: () => reportsApi.getDailySummary(date), enabled: Boolean(date), placeholderData: keepPreviousData });
}

export function useRevenueReport(range: DateRange) {
  return useQuery({ queryKey: reportsKeys.revenue(range), queryFn: () => reportsApi.getRevenue(range), enabled: validRange(range), placeholderData: keepPreviousData });
}

export function useBedOccupancy() {
  return useQuery({ queryKey: reportsKeys.bedOccupancy, queryFn: reportsApi.getBedOccupancy });
}

export function usePharmacyReport(range: DateRange) {
  return useQuery({ queryKey: reportsKeys.pharmacy(range), queryFn: () => reportsApi.getPharmacy(range), enabled: validRange(range), placeholderData: keepPreviousData });
}

export function usePendingDues(query: PendingDuesQuery) {
  return useQuery({ queryKey: reportsKeys.pendingDues(query), queryFn: () => reportsApi.listPendingDues(query), placeholderData: keepPreviousData });
}

// The staff home's counts and newest patients in one request, shared by every card on the page.
export function useDashboardSummary() {
  return useQuery({ queryKey: reportsKeys.dashboardSummary, queryFn: reportsApi.getDashboardSummary, staleTime: 30_000 });
}

export function useCollectionByUser(range: DateRange) {
  return useQuery({ queryKey: reportsKeys.collectionByUser(range), queryFn: () => reportsApi.getCollectionByUser(range), enabled: validRange(range), placeholderData: keepPreviousData });
}

export function useDischargesUnpaid(query: DateRange & { page: number; pageSize: number }) {
  return useQuery({ queryKey: reportsKeys.dischargesUnpaid(query), queryFn: () => reportsApi.listDischargesUnpaid(query), enabled: validRange(query), placeholderData: keepPreviousData });
}

export function useDraftBills(query: { page: number; pageSize: number; search?: string }) {
  return useQuery({ queryKey: reportsKeys.draftBills(query), queryFn: () => reportsApi.listDraftBills(query), placeholderData: keepPreviousData });
}
