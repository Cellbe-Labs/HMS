import { apiRequest, apiUrl, ensureSession, type Page } from "@/shared/lib/api-client";
import type { AuditFilters, AuditLog, AuditQuery } from "../types";

export const auditApi = {
  list: (query: AuditQuery) => apiRequest<Page<AuditLog>>("/audit-logs", { query: { ...query } }),
  // The browser downloads the CSV with the login cookie.
  exportUrl: (filters: AuditFilters) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, String(value));
    const qs = params.toString();
    return apiUrl(`/audit-logs/export${qs ? `?${qs}` : ""}`);
  },
};

export async function downloadAuditCsv(filters: AuditFilters) {
  await ensureSession().catch(() => undefined);
  window.location.assign(auditApi.exportUrl(filters));
}
