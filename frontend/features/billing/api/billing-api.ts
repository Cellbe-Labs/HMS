import { apiRequest, type Page } from "@/shared/lib/api-client";
import type { BillBody, PaymentBody } from "../schemas/billing-schemas";
import type { BillDetail, BillingPackage, BillsQuery, BillSummary, PaymentLink, PaymentLinkMode, Collections, Corporate, FeesPending, CreditNote, PatientAccount, PatientTariff, Payment, PaymentsQuery, ServiceUsed, ShiftCash, ShiftHandover, ShiftHandoverBody, Tariff, TariffDetail, TariffRate, Approvals, PaymentMode, RefundRequest, ToCollectPage } from "../types";

export type TariffBody = Pick<Tariff, "code" | "name" | "payerKind" | "categories" | "payerShareBasisPoints" | "isActive" | "note"> & { corporateId: string | null };
export type PackageBody = Omit<BillingPackage, "id" | "version" | "services"> & { services: { serviceId: string; quantity: number }[] };
export type CorporateBody = Omit<Corporate, "id" | "version">;

const unwrap = <T,>(res: { data: T }) => res.data;

export const billingApi = {
  listBills: (query: BillsQuery) => apiRequest<Page<BillSummary>>("/billing/bills", { query: { ...query } }),
  getBill: (id: string) => apiRequest<{ data: BillDetail }>(`/billing/bills/${id}`).then(unwrap),
  createBill: (body: BillBody & { patientId: string }, idempotencyKey?: string) =>
    apiRequest<{ data: BillDetail }>("/billing/bills", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateBill: (id: string, body: Partial<BillBody> & { version: number }) =>
    apiRequest<{ data: BillDetail }>(`/billing/bills/${id}`, { method: "PATCH", body }).then(unwrap),
  finaliseBill: (id: string, version: number, idempotencyKey?: string) =>
    apiRequest<{ data: BillDetail }>(`/billing/bills/${id}/finalise`, { method: "POST", body: { version }, idempotencyKey }).then(unwrap),
  cancelBill: (id: string, body: { version: number; reason: string }, idempotencyKey?: string) =>
    apiRequest<{ data: BillDetail }>(`/billing/bills/${id}/cancel`, { method: "POST", body, idempotencyKey }).then(unwrap),

  getPayment: (id: string) => apiRequest<{ data: Payment }>(`/billing/payments/${id}`).then(unwrap),
  listPayments: (query: PaymentsQuery) => apiRequest<Page<Payment>>("/billing/payments", { query: { ...query } }),
  recordPayment: (body: PaymentBody, idempotencyKey?: string) =>
    apiRequest<{ data: Payment }>("/billing/payments", { method: "POST", body, idempotencyKey }).then(unwrap),

  toCollect: (query: { page: number; pageSize: number; search?: string }) => apiRequest<ToCollectPage>("/billing/to-collect", { query }),
  getApprovals: () => apiRequest<{ data: Approvals }>("/billing/approvals").then(unwrap),
  requestRefund: (body: { patientId: string; billId: string | null; mode: PaymentMode; amountMinor: number; reason: string; reference: string | null }, idempotencyKey?: string) =>
    apiRequest<{ data: RefundRequest }>("/billing/refund-requests", { method: "POST", body, idempotencyKey }).then(unwrap),
  approveRefund: (id: string, version: number, idempotencyKey?: string) => apiRequest<{ data: RefundRequest }>(`/billing/refund-requests/${id}/approve`, { method: "POST", body: { version }, idempotencyKey }).then(unwrap),
  rejectRefund: (id: string, body: { reason: string; version: number }, idempotencyKey?: string) => apiRequest<{ data: RefundRequest }>(`/billing/refund-requests/${id}/reject`, { method: "POST", body, idempotencyKey }).then(unwrap),
  payRefund: (id: string, version: number, idempotencyKey?: string) => apiRequest<{ data: RefundRequest & { receiptNumber: string } }>(`/billing/refund-requests/${id}/pay`, { method: "POST", body: { version }, idempotencyKey }).then(unwrap),

  getPatientAccount: (patientId: string) => apiRequest<{ data: PatientAccount }>(`/billing/patients/${patientId}/account`).then(unwrap),
  listPatientServices: (patientId: string, query: { page: number; pageSize: number }) =>
    apiRequest<Page<ServiceUsed>>(`/billing/patients/${patientId}/services`, { query: { ...query } }),
  getFeesPending: (date: string) => apiRequest<{ data: FeesPending }>("/billing/fees-pending", { query: { date } }).then(unwrap),
  getCollections: (date: string) => apiRequest<{ data: Collections }>("/billing/collections", { query: { date } }).then(unwrap),

  getShiftCash: (query: { from: string; to: string }) => apiRequest<{ data: ShiftCash }>("/billing/shift-cash", { query }).then(unwrap),
  listShiftHandovers: (query: { page: number; pageSize: number }) => apiRequest<Page<ShiftHandover>>("/billing/shift-handovers", { query: { ...query } }),
  signOffShift: (body: ShiftHandoverBody, idempotencyKey?: string) => apiRequest<{ data: ShiftHandover }>("/billing/shift-handovers", { method: "POST", body, idempotencyKey }).then(unwrap),

  listTariffs: (query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }) => apiRequest<Page<Tariff>>("/billing/tariffs", { query: { ...query } }),
  getTariff: (id: string) => apiRequest<{ data: TariffDetail }>(`/billing/tariffs/${id}`).then(unwrap),
  createTariff: (body: TariffBody, idempotencyKey?: string) => apiRequest<{ data: Tariff }>("/billing/tariffs", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateTariff: (id: string, body: Partial<Omit<TariffBody, "code" | "payerKind" | "corporateId">> & { version: number }) =>
    apiRequest<{ data: Tariff }>(`/billing/tariffs/${id}`, { method: "PATCH", body }).then(unwrap),
  setTariffRates: (id: string, body: { rates: TariffRate[]; version: number }) =>
    apiRequest<{ data: TariffDetail }>(`/billing/tariffs/${id}/rates`, { method: "PUT", body }).then(unwrap),
  tariffForPatient: (patientId: string) => apiRequest<{ data: PatientTariff }>("/billing/tariff-for-patient", { query: { patientId } }).then(unwrap),

  listCorporates: (query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }) => apiRequest<Page<Corporate>>("/billing/corporates", { query: { ...query } }),
  createCorporate: (body: CorporateBody, idempotencyKey?: string) => apiRequest<{ data: Corporate }>("/billing/corporates", { method: "POST", body, idempotencyKey }).then(unwrap),
  updateCorporate: (id: string, body: Partial<Omit<CorporateBody, "code">> & { version: number }) =>
    apiRequest<{ data: Corporate }>(`/billing/corporates/${id}`, { method: "PATCH", body }).then(unwrap),

  issueCreditNote: (billId: string, body: { amountMinor: number; reason: string; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: CreditNote }>(`/billing/bills/${billId}/credit-notes`, { method: "POST", body, idempotencyKey }).then(unwrap),
  writeOffBalance: (billId: string, body: { reason: string; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: CreditNote }>(`/billing/bills/${billId}/write-off`, { method: "POST", body, idempotencyKey }).then(unwrap),
  listCreditNotes: (query: { page: number; pageSize: number; billId?: string; patientId?: string }) => apiRequest<Page<CreditNote>>("/billing/credit-notes", { query: { ...query } }),

  listPackages: (query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }) => apiRequest<Page<BillingPackage>>("/billing/packages", { query: { ...query } }),
  createPackage: (body: PackageBody, idempotencyKey?: string) => apiRequest<{ data: BillingPackage }>("/billing/packages", { method: "POST", body, idempotencyKey }).then(unwrap),
  updatePackage: (id: string, body: Partial<Omit<PackageBody, "code">> & { version: number }) =>
    apiRequest<{ data: BillingPackage }>(`/billing/packages/${id}`, { method: "PATCH", body }).then(unwrap),
  applyPackage: (billId: string, body: { packageId: string; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: BillDetail }>(`/billing/bills/${billId}/package`, { method: "POST", body, idempotencyKey }).then(unwrap),
  removePackage: (billId: string, version: number, idempotencyKey?: string) =>
    apiRequest<{ data: BillDetail }>(`/billing/bills/${billId}/package/remove`, { method: "POST", body: { version }, idempotencyKey }).then(unwrap),

  listPaymentLinks: (billId: string) => apiRequest<{ data: PaymentLink[]; gatewayEnabled: boolean }>(`/billing/bills/${billId}/payment-links`),
  createPaymentLink: (billId: string, body: { amountMinor?: number; expiresInDays?: number }, idempotencyKey?: string) =>
    apiRequest<{ data: PaymentLink }>(`/billing/bills/${billId}/payment-links`, { method: "POST", body, idempotencyKey }).then(unwrap),
  cancelPaymentLink: (id: string, version: number, idempotencyKey?: string) =>
    apiRequest<{ data: PaymentLink }>(`/billing/payment-links/${id}/cancel`, { method: "POST", body: { version }, idempotencyKey }).then(unwrap),
  markPaymentLinkPaid: (id: string, body: { mode: PaymentLinkMode; reference: string | null; version: number }, idempotencyKey?: string) =>
    apiRequest<{ data: PaymentLink }>(`/billing/payment-links/${id}/mark-paid`, { method: "POST", body, idempotencyKey }).then(unwrap),
};
