import { ApiError, apiRequest, type Page } from "@/shared/lib/api-client";
import type {
  ClosePharmacyPendingItemInput,
  CreatePharmacyExternalPrescriptionInput,
  CreatePharmacyInteractionInput,
  InteractionsQuery,
  PharmacyCounselling,
  PharmacyExternalPrescriptionDetail,
  PharmacyExternalPrescriptionSummary,
  PharmacyInteraction,
  PharmacyMedicineSafety,
  PharmacyPendingItem,
  PharmacySafetyCheckInput,
  PharmacySafetyWarning,
  PharmacyWorklistSummary,
  UpdatePharmacyInteractionInput,
  UpdatePharmacyMedicineSafetyInput,
} from "../safety-types";

const unwrap = <T,>(res: { data: T }) => res.data;

export const safetyApi = {
  listInteractions: (query: InteractionsQuery) => apiRequest<Page<PharmacyInteraction>>("/pharmacy/interactions", { query: { ...query } }),
  createInteraction: (body: CreatePharmacyInteractionInput, idempotencyKey?: string) =>
    apiRequest<{ data: PharmacyInteraction }>("/pharmacy/interactions", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateInteraction: (id: string, body: UpdatePharmacyInteractionInput) =>
    apiRequest<{ data: PharmacyInteraction }>(`/pharmacy/interactions/${id}`, { method: "PATCH", body }).then(unwrap),

  getMedicineSafety: (medicineId: string) => apiRequest<{ data: PharmacyMedicineSafety }>(`/pharmacy/medicines/${medicineId}/safety`).then(unwrap),
  saveMedicineSafety: (medicineId: string, body: UpdatePharmacyMedicineSafetyInput) =>
    apiRequest<{ data: PharmacyMedicineSafety }>(`/pharmacy/medicines/${medicineId}/safety`, { method: "PUT", body }).then(unwrap),

  check: (body: PharmacySafetyCheckInput) => apiRequest<{ data: PharmacySafetyWarning[] }>("/pharmacy/safety-check", { method: "POST", body }).then(unwrap),
  counselling: (saleId: string) => apiRequest<{ data: PharmacyCounselling[] }>(`/pharmacy/sales/${saleId}/counselling`).then(unwrap),

  listExternal: (query: { page?: number; pageSize?: number; search?: string; patientId?: string }) =>
    apiRequest<Page<PharmacyExternalPrescriptionSummary>>("/pharmacy/external-prescriptions", { query: { ...query } }),
  getExternal: (id: string) => apiRequest<{ data: PharmacyExternalPrescriptionDetail }>(`/pharmacy/external-prescriptions/${id}`).then(unwrap),
  createExternal: (body: CreatePharmacyExternalPrescriptionInput, idempotencyKey?: string) =>
    apiRequest<{ data: PharmacyExternalPrescriptionDetail }>("/pharmacy/external-prescriptions", { method: "POST", body, idempotencyKey }).then(unwrap),
  uploadExternalDocument: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiRequest<{ data: PharmacyExternalPrescriptionDetail }>(`/pharmacy/external-prescriptions/${id}/document`, { method: "PUT", body: form }).then(unwrap);
  },

  listPending: (query: { page?: number; pageSize?: number; search?: string }) => apiRequest<Page<PharmacyPendingItem>>("/pharmacy/pending-items", { query: { ...query } }),
  closePending: (id: string, body: ClosePharmacyPendingItemInput) =>
    apiRequest<{ data: PharmacyPendingItem }>(`/pharmacy/pending-items/${id}/close`, { method: "POST", body }).then(unwrap),
  worklistSummary: () => apiRequest<{ data: PharmacyWorklistSummary }>("/pharmacy/worklist-summary").then(unwrap),
};

// The warnings the API gave when it answered 422 SAFETY_WARNING; null for any other error.
export function safetyWarningsOf(error: unknown): PharmacySafetyWarning[] | null {
  if (!(error instanceof ApiError) || error.code !== "SAFETY_WARNING") return null;
  const details = error.details as { safetyWarnings?: unknown } | null | undefined;
  return Array.isArray(details?.safetyWarnings) ? (details.safetyWarnings as PharmacySafetyWarning[]) : [];
}
