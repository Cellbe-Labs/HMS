// Public API of the reports feature. Other code imports only from here.
export { ReportsIndexPage } from "./components/reports-index-page";
export { DailySummaryPage } from "./components/daily-summary-page";
export { RevenuePage } from "./components/revenue-page";
export { BedOccupancyPage } from "./components/bed-occupancy-page";
export { PharmacyReportPage } from "./components/pharmacy-report-page";
export { PendingDuesPage } from "./components/pending-dues-page";
export { CollectionByUserPage } from "./components/collection-by-user-page";
export { DischargesUnpaidPage } from "./components/discharges-unpaid-page";
export { DraftBillsPage } from "./components/draft-bills-page";
export { TodayStats, BackupWarning } from "./components/today-stats";
export { useDashboardSummary } from "./hooks/use-reports";
export type { DashboardSummaryResponse } from "./types";
