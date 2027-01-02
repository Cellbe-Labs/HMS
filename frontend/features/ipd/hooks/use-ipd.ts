'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIdempotencyKey } from '@/shared/hooks/use-idempotency-key';
import { ipdApi } from '../api/ipd-api';
import type {
  AdmissionEstimateQuery,
  CreateIpdAdmissionInput,
  CreateIpdDischargeSummaryInput,
  CreateIpdMedicationOrderInput,
  CreateIpdNoteInput,
  DischargeIpdAdmissionInput,
  IpdAdmissionStatus,
  RecordIpdMedicationDoseInput,
  TransferIpdBedInput,
} from '../types';

export const ipdKeys = {
  all: ['ipd'] as const,
  list: (filter?: {
    status?: IpdAdmissionStatus;
    patientId?: string;
    wardId?: string;
    doctorId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) => ['ipd', 'admissions', filter] as const,
  detail: (id: string) => ['ipd', 'admission', id] as const,
  notes: (id: string) => ['ipd', 'notes', id] as const,
  medications: (id: string) => ['ipd', 'medications', id] as const,
  bill: (id: string) => ['ipd', 'bill', id] as const,
};

export function useAdmissions(filter?: {
  status?: IpdAdmissionStatus;
  patientId?: string;
  wardId?: string;
  doctorId?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}, options?: { enabled?: boolean }) {
  const query = useQuery({
    queryKey: ipdKeys.list(filter),
    queryFn: () => ipdApi.listAdmissions(filter),
    placeholderData: keepPreviousData,
    enabled: options?.enabled ?? true,
  });

  return {
    admissions: query.data?.data ?? [],
    // All matching admissions, not only this page.
    total: query.data?.total ?? 0,
    busy: query.isPlaceholderData,
    loading: query.isPending,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  };
}

export function useAdmissionsSummary() {
  const query = useQuery({ queryKey: [...ipdKeys.all, 'summary'], queryFn: () => ipdApi.admissionsSummary(), refetchOnWindowFocus: false });
  return { summary: query.data?.data ?? null, loading: query.isPending };
}

export function useAdmission(id: string) {
  const query = useQuery({
    queryKey: ipdKeys.detail(id),
    queryFn: () => ipdApi.getAdmission(id),
    enabled: Boolean(id),
  });

  return {
    admission: query.data?.data ?? null,
    loading: query.isPending,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  };
}

export function useAdmissionNotes(admissionId: string) {
  const query = useQuery({
    queryKey: ipdKeys.notes(admissionId),
    queryFn: () => ipdApi.listNotes(admissionId),
    enabled: Boolean(admissionId),
  });

  return {
    notes: query.data?.data ?? [],
    loading: query.isPending,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  };
}

export function useAdmissionMedications(admissionId: string) {
  const query = useQuery({
    queryKey: ipdKeys.medications(admissionId),
    queryFn: () => ipdApi.listMedications(admissionId),
    enabled: Boolean(admissionId),
  });

  return {
    medications: query.data?.data ?? [],
    loading: query.isPending,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  };
}

export function useAdmissionBill(admissionId: string) {
  const query = useQuery({
    queryKey: ipdKeys.bill(admissionId),
    queryFn: () => ipdApi.getRunningBill(admissionId),
    enabled: Boolean(admissionId),
  });

  return {
    bill: query.data?.data ?? null,
    loading: query.isPending,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  };
}

// ---- Changes to a stay ----

// A change to a stay can move its chart, bill and bed, so all IPD and bed data is read again.
function useAdmissionMutation<V, R>(id: string, send: (vars: V, idempotencyKey: string) => Promise<R>) {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (vars: V) => send(vars, idem.keyFor(vars)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: ipdKeys.all });
      queryClient.invalidateQueries({ queryKey: ['beds'] });
    },
  });
}

// Admitting takes a bed and opens a running bill, so IPD and bed data are read again.
export function useAdmit() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateIpdAdmissionInput) => ipdApi.admit(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: ipdKeys.all });
      queryClient.invalidateQueries({ queryKey: ['beds'] });
    },
  });
}

export function useTransferBed(id: string) {
  return useAdmissionMutation(id, (body: TransferIpdBedInput, key) => ipdApi.transferBed(id, body, key));
}

export function useAddNote(id: string) {
  return useAdmissionMutation(id, (body: CreateIpdNoteInput, key) => ipdApi.addNote(id, body, key));
}

export function useMarkNoteError(id: string) {
  return useAdmissionMutation(id, ({ noteId, reason }: { noteId: string; reason: string }, key) => ipdApi.markNoteError(id, noteId, { reason }, key));
}

export function useOrderMedication(id: string) {
  return useAdmissionMutation(id, (body: CreateIpdMedicationOrderInput, key) => ipdApi.orderMedication(id, body, key));
}

export function useStopMedication(id: string) {
  return useAdmissionMutation(id, ({ orderId, reason }: { orderId: string; reason: string }, key) => ipdApi.stopMedicationOrder(id, orderId, { reason }, key));
}

export function useRecordDose(id: string) {
  return useAdmissionMutation(id, ({ orderId, ...body }: RecordIpdMedicationDoseInput & { orderId: string }, key) => ipdApi.recordDose(id, orderId, body, key));
}

export function useMarkDoseError(id: string) {
  return useAdmissionMutation(id, ({ orderId, doseId, reason }: { orderId: string; doseId: string; reason: string }, key) => ipdApi.markDoseError(id, orderId, doseId, { reason }, key));
}

export function useSaveDischargeSummary(id: string) {
  return useAdmissionMutation(id, (body: CreateIpdDischargeSummaryInput, key) => ipdApi.saveDischargeSummary(id, body, key));
}

// The patient's open stay, if any.
export function useOpenStay(patientId: string | undefined) {
  const query = useQuery({ queryKey: ['ipd', 'open-for-patient', patientId], queryFn: () => ipdApi.isAdmitted(patientId!), enabled: Boolean(patientId) });
  return query.data?.data.admitted ? query.data.data : null;
}

// Whether the patient has an open stay: order forms (lab, imaging) default to Admitted for them.
export function usePatientAdmitted(patientId: string | undefined) {
  const query = useQuery({ queryKey: ['ipd', 'open-for-patient', patientId], queryFn: () => ipdApi.isAdmitted(patientId!), enabled: Boolean(patientId) });
  return query.data?.data.admitted ?? false;
}

export function useAddStayCharge(id: string) {
  return useAdmissionMutation(id, (body: { serviceId: string; quantity: number; note?: string }, key) => ipdApi.addCharge(id, body, key));
}

export function useFinaliseStayBill(id: string) {
  return useAdmissionMutation(id, (version: number, key) => ipdApi.finaliseBill(id, version, key));
}

export function useDischarge(id: string) {
  return useAdmissionMutation(id, (body: DischargeIpdAdmissionInput, key) => ipdApi.discharge(id, body, key));
}

// Read-only, so it runs as the desk changes the inputs (only once they are valid).
export function useAdmissionEstimate(query: AdmissionEstimateQuery | null) {
  return useQuery({
    queryKey: ['ipd', 'estimate', query] as const,
    queryFn: () => ipdApi.estimate(query!),
    enabled: query !== null,
    placeholderData: keepPreviousData,
  });
}

export function useEstimatePackages(enabled: boolean) {
  return useQuery({ queryKey: ['ipd', 'estimate-packages'] as const, queryFn: () => ipdApi.listPackages(), enabled });
}
