"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { CACHE } from "@/shared/lib/query-policy";
import { billingApi, type CorporateBody, type PackageBody, type TariffBody } from "../api/billing-api";
import type { BillBody, PaymentBody } from "../schemas/billing-schemas";
import type { BillDetail, BillsQuery, PaymentLinkMode, PaymentsQuery, ShiftHandoverBody, TariffRate } from "../types";

export const billingKeys = {
  all: ["billing"] as const,
  bills: ["billing", "bills"] as const,
  billList: (query: BillsQuery) => ["billing", "bills", "list", query] as const,
  bill: (id: string) => ["billing", "bills", id] as const,
  payments: ["billing", "payments"] as const,
  paymentList: (query: PaymentsQuery) => ["billing", "payments", query] as const,
  accounts: ["billing", "accounts"] as const,
  account: (patientId: string) => ["billing", "accounts", patientId] as const,
  services: ["billing", "services"] as const,
  patientServices: (patientId: string, page: number) => ["billing", "services", patientId, page] as const,
  collections: ["billing", "collections"] as const,
  collectionsOn: (date: string) => ["billing", "collections", date] as const,
  tariffs: ["billing", "tariffs"] as const,
  tariffList: (query: object) => ["billing", "tariffs", "list", query] as const,
  tariff: (id: string) => ["billing", "tariffs", id] as const,
  patientTariffs: ["billing", "tariff-for-patient"] as const,
  patientTariff: (patientId: string) => ["billing", "tariff-for-patient", patientId] as const,
  corporates: ["billing", "corporates"] as const,
  corporateList: (query: object) => ["billing", "corporates", query] as const,
  packages: ["billing", "packages"] as const,
  approvals: ["billing", "approvals"] as const,
  packageList: (query: object) => ["billing", "packages", query] as const,
  paymentLinks: (billId: string) => ["billing", "bills", billId, "payment-links"] as const,
};

// Any change to a bill or to money moves the lists, accounts and the day's collection too.
function invalidateMoney(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of [billingKeys.bills, billingKeys.payments, billingKeys.accounts, billingKeys.services, billingKeys.collections]) {
    queryClient.invalidateQueries({ queryKey: key });
  }
}

function useBillMutation<V>(send: (vars: V, idempotencyKey: string) => Promise<BillDetail>) {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (vars: V) => send(vars, idem.keyFor(vars)),
    meta: { invalidates: [billingKeys.bills, billingKeys.payments, billingKeys.accounts] },
    onSuccess: (bill) => {
      idem.reset();
      queryClient.setQueryData(billingKeys.bill(bill.id), bill);
      invalidateMoney(queryClient);
    },
  });
}

// Under billingKeys.bills, so taking money or changing a bill reads it again.
export function useToCollect(query: { page: number; pageSize: number; search?: string }) {
  return useQuery({ queryKey: [...billingKeys.bills, "to-collect", query], queryFn: () => billingApi.toCollect(query), placeholderData: keepPreviousData });
}

// ---- Bills ----

export function useBills(query: BillsQuery, enabled = true) {
  return useQuery({ queryKey: billingKeys.billList(query), queryFn: () => billingApi.listBills(query), placeholderData: keepPreviousData, enabled });
}

export function useBill(id: string) {
  return useQuery({ queryKey: billingKeys.bill(id), queryFn: () => billingApi.getBill(id) });
}

export function usePayment(id: string) {
  return useQuery({ queryKey: [...billingKeys.payments, "one", id], queryFn: () => billingApi.getPayment(id) });
}

export function useCreateBill() {
  return useBillMutation((body: BillBody & { patientId: string }, key) => billingApi.createBill(body, key));
}

export function useUpdateBill(id: string) {
  return useBillMutation((body: BillBody & { version: number }) => billingApi.updateBill(id, body));
}

export function useFinaliseBill(id: string) {
  return useBillMutation((version: number, key) => billingApi.finaliseBill(id, version, key));
}

export function useCancelBill(id: string) {
  return useBillMutation((body: { version: number; reason: string }, key) => billingApi.cancelBill(id, body, key));
}

// ---- Payments ----

export function usePayments(query: PaymentsQuery, enabled = true) {
  return useQuery({ queryKey: billingKeys.paymentList(query), queryFn: () => billingApi.listPayments(query), placeholderData: keepPreviousData, enabled });
}

export function useRequestRefund() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: Parameters<typeof billingApi.requestRefund>[0]) => billingApi.requestRefund(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: billingKeys.approvals });
    },
  });
}

// ---- Approvals: refund requests and discounted bills waiting for an approver ----

export function useApprovals() {
  return useQuery({ queryKey: billingKeys.approvals, queryFn: () => billingApi.getApprovals() });
}

export function useRefundDecision() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: { action: "approve" | "reject" | "pay"; id: string; version: number; reason?: string }) =>
      v.action === "approve" ? billingApi.approveRefund(v.id, v.version) : v.action === "reject" ? billingApi.rejectRefund(v.id, { reason: v.reason ?? "", version: v.version }) : billingApi.payRefund(v.id, v.version),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingKeys.approvals });
      invalidateMoney(queryClient);
    },
  });
}

export function useRecordPayment() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: PaymentBody) => billingApi.recordPayment(body, idem.keyFor(body)),
    onSuccess: (payment) => {
      idem.reset();
      if (payment.bill) queryClient.invalidateQueries({ queryKey: billingKeys.bill(payment.bill.id) });
      invalidateMoney(queryClient);
    },
  });
}

// ---- A patient's account ----

export function usePatientAccount(patientId: string, enabled = true) {
  return useQuery({ queryKey: billingKeys.account(patientId), queryFn: () => billingApi.getPatientAccount(patientId), enabled: enabled && patientId !== "" });
}

export function usePatientServices(patientId: string, page: number) {
  return useQuery({
    queryKey: billingKeys.patientServices(patientId, page),
    queryFn: () => billingApi.listPatientServices(patientId, { page, pageSize: 25 }),
    placeholderData: keepPreviousData,
  });
}

export function useCollections(date: string) {
  return useQuery({ queryKey: billingKeys.collectionsOn(date), queryFn: () => billingApi.getCollections(date), enabled: date !== "" });
}

// The day's unpaid OPD bills, for the front desk home. Idle until allowed and the day is known.
export function useFeesPending(date: string, enabled = true) {
  return useQuery({ queryKey: ["billing", "fees-pending", date] as const, queryFn: () => billingApi.getFeesPending(date), enabled: enabled && date !== "", staleTime: 30_000 });
}

// The signed-in user's own payments between two instants (ISO), by mode. Idle until both are set.
export function useShiftCash(range: { from: string; to: string } | null) {
  return useQuery({
    queryKey: ["billing", "shift-cash", range?.from ?? "", range?.to ?? ""] as const,
    queryFn: () => billingApi.getShiftCash(range!),
    enabled: range !== null,
  });
}

// ---- Tariffs, corporate clients and credit notes ----

export function useTariffs(query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }, options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: billingKeys.tariffList(query), queryFn: () => billingApi.listTariffs(query), placeholderData: keepPreviousData, enabled: options.enabled ?? true, ...CACHE.master });
}

export function useTariff(id: string) {
  return useQuery({ queryKey: billingKeys.tariff(id), queryFn: () => billingApi.getTariff(id), enabled: id !== "", ...CACHE.master });
}

export function usePatientTariff(patientId: string) {
  return useQuery({ queryKey: billingKeys.patientTariff(patientId), queryFn: () => billingApi.tariffForPatient(patientId), enabled: patientId !== "", ...CACHE.master });
}

export function useCreateTariff() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: TariffBody) => billingApi.createTariff(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: billingKeys.tariffs });
      queryClient.invalidateQueries({ queryKey: billingKeys.patientTariffs });
    },
  });
}

export function useUpdateTariff() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: Parameters<typeof billingApi.updateTariff>[1] & { id: string }) => billingApi.updateTariff(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingKeys.tariffs });
      queryClient.invalidateQueries({ queryKey: billingKeys.patientTariffs });
    },
  });
}

export function useSetTariffRates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; rates: TariffRate[]; version: number }) => billingApi.setTariffRates(id, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: billingKeys.tariffs });
      queryClient.invalidateQueries({ queryKey: billingKeys.patientTariffs });
          },
  });
}

export function useCorporates(query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }) {
  return useQuery({ queryKey: billingKeys.corporateList(query), queryFn: () => billingApi.listCorporates(query), placeholderData: keepPreviousData, ...CACHE.master });
}

export function useSaveCorporate() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, version, ...body }: CorporateBody & { id?: string; version?: number }) =>
      id ? billingApi.updateCorporate(id, { ...body, version: version! }) : billingApi.createCorporate(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: billingKeys.corporates });
      queryClient.invalidateQueries({ queryKey: billingKeys.tariffs });
    },
  });
}

export function useIssueCreditNote() {
  return useBillMutationAfter((vars: { billId: string; amountMinor: number; reason: string; version: number }, key) =>
    billingApi.issueCreditNote(vars.billId, { amountMinor: vars.amountMinor, reason: vars.reason, version: vars.version }, key),
  );
}

// Writes off the unpaid balance (a short insurance settlement) as a credit note.
export function useWriteOffBalance() {
  return useBillMutationAfter((vars: { billId: string; reason: string; version: number }, key) => billingApi.writeOffBalance(vars.billId, { reason: vars.reason, version: vars.version }, key));
}

// Like useBillMutation, for calls that return something other than the bill: refetch everything.
function useBillMutationAfter<V, R>(send: (vars: V, idempotencyKey: string) => Promise<R>) {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (vars: V) => send(vars, idem.keyFor(vars)),
    meta: { invalidates: [billingKeys.bills, billingKeys.accounts] },
    onSuccess: () => {
      idem.reset();
      invalidateMoney(queryClient);
    },
  });
}

// ---- Packages ----

export function usePackages(query: { page: number; pageSize: number; search?: string; active?: "true" | "false" }, enabled = true) {
  return useQuery({ queryKey: billingKeys.packageList(query), queryFn: () => billingApi.listPackages(query), placeholderData: keepPreviousData, enabled, ...CACHE.master });
}

export function useSavePackage() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, version, code, ...body }: PackageBody & { id?: string; version?: number }) =>
      id ? billingApi.updatePackage(id, { ...body, version: version! }) : billingApi.createPackage({ ...body, code }, idem.keyFor({ ...body, code })),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: billingKeys.packages });
    },
  });
}

export function useApplyPackage(billId: string) {
  return useBillMutation((vars: { packageId: string; version: number }, key) => billingApi.applyPackage(billId, vars, key));
}

export function useRemovePackage(billId: string) {
  return useBillMutation((version: number, key) => billingApi.removePackage(billId, version, key));
}

// ---- Online payment links ----

export function usePaymentLinks(billId: string, enabled = true) {
  return useQuery({ queryKey: billingKeys.paymentLinks(billId), queryFn: () => billingApi.listPaymentLinks(billId), enabled });
}

function usePaymentLinkMutation<V>(billId: string, send: (vars: V, idempotencyKey: string) => Promise<unknown>) {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (vars: V) => send(vars, idem.keyFor(vars)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: billingKeys.paymentLinks(billId) });
      queryClient.invalidateQueries({ queryKey: billingKeys.bill(billId) });
      invalidateMoney(queryClient);
    },
  });
}

export function useCreatePaymentLink(billId: string) {
  return usePaymentLinkMutation(billId, (body: { amountMinor?: number; expiresInDays?: number }, key) => billingApi.createPaymentLink(billId, body, key));
}

export function useCancelPaymentLink(billId: string) {
  return usePaymentLinkMutation(billId, (vars: { id: string; version: number }, key) => billingApi.cancelPaymentLink(vars.id, vars.version, key));
}

export function useMarkPaymentLinkPaid(billId: string) {
  return usePaymentLinkMutation(billId, ({ id, ...body }: { id: string; mode: PaymentLinkMode; reference: string | null; version: number }, key) => billingApi.markPaymentLinkPaid(id, body, key));
}

// Past shift sign-offs, newest first.
export function useShiftHandovers(query: { page: number; pageSize: number }) {
  return useQuery({ queryKey: ["billing", "shift-handovers", query] as const, queryFn: () => billingApi.listShiftHandovers(query), placeholderData: keepPreviousData });
}

export function useSignOffShift() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: ShiftHandoverBody) => billingApi.signOffShift(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: ["billing", "shift-handovers"] });
    },
  });
}
