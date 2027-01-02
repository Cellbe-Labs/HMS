import { apiRequest, apiUrl, ensureSession } from "@/shared/lib/api-client";
import type { BedOccupancyReport, CollectionByUserReport, DischargesUnpaidPage, DraftBillsPage, DailySummaryReport, DashboardSummaryResponse, DateRange, PendingDuesPage, PendingDuesQuery, PharmacyReport, ReportKey, RevenueReport } from "../types";

const unwrap = <T,>(res: { data: T }) => res.data;

type ExportQuery = Record<string, string | undefined>;

function exportUrl(report: ReportKey, query: ExportQuery = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  const qs = params.toString();
  return apiUrl(`/reports/${report}/export${qs ? `?${qs}` : ""}`);
}

export const reportsApi = {
  getDashboardSummary: () => apiRequest<{ data: DashboardSummaryResponse }>("/reports/dashboard-summary").then(unwrap),
  getDailySummary: (date: string) => apiRequest<{ data: DailySummaryReport }>("/reports/daily-summary", { query: { date } }).then(unwrap),
  getRevenue: (range: DateRange) => apiRequest<{ data: RevenueReport }>("/reports/revenue", { query: { ...range } }).then(unwrap),
  getBedOccupancy: () => apiRequest<{ data: BedOccupancyReport }>("/reports/bed-occupancy").then(unwrap),
  getPharmacy: (range: DateRange) => apiRequest<{ data: PharmacyReport }>("/reports/pharmacy", { query: { ...range } }).then(unwrap),
  listPendingDues: (query: PendingDuesQuery) => apiRequest<PendingDuesPage>("/reports/pending-dues", { query: { ...query } }),

  getCollectionByUser: (range: DateRange) => apiRequest<{ data: CollectionByUserReport }>("/reports/collection-by-user", { query: { ...range } }).then(unwrap),
  listDischargesUnpaid: (query: DateRange & { page: number; pageSize: number }) => apiRequest<DischargesUnpaidPage>("/reports/discharges-unpaid", { query: { ...query } }),
  listDraftBills: (query: { page: number; pageSize: number; search?: string }) => apiRequest<DraftBillsPage>("/reports/draft-bills", { query: { ...query } }),

  exportUrl,
  // The browser downloads the workbook itself, so make sure the session is fresh first.
  async downloadExcel(report: ReportKey, query: ExportQuery = {}) {
    await ensureSession().catch(() => undefined);
    window.location.assign(exportUrl(report, query));
  },
};
