"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CACHE, POLL } from "@/shared/lib/query-policy";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { appointmentsApi } from "../api/appointments-api";
import type { BookingBody } from "../schemas/appointment-schemas";
import type { Appointment, AppointmentsQuery, OpdSessionAction, StatusTarget } from "../types";

export const appointmentKeys = {
  all: ["appointments"] as const,
  doctors: (date: string, departmentId?: string) => ["appointments", "doctors", date, departmentId ?? ""] as const,
  slots: (doctorId: string, date: string) => ["appointments", "slots", doctorId, date] as const,
  lists: ["appointments", "list"] as const,
  summary: (query: { date?: string; doctorId?: string }) => ["appointments", "summary", query] as const,
  list: (query: AppointmentsQuery) => ["appointments", "list", query] as const,
  queueBoard: (query: { doctorId?: string; departmentId?: string }) => ["appointments", "queue-board", query] as const,
};

// Any booking or queue change moves slots, counts and every list.
function invalidateAll(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
}

// Today's view is polled (every 30 s) so a doctor checking in shows up at the desk without a reload.
export function useDoctorDays(date: string, departmentId?: string, { live = false } = {}) {
  return useQuery({
    queryKey: appointmentKeys.doctors(date, departmentId),
    queryFn: () => appointmentsApi.listDoctors(date, departmentId),
    ...(live ? CACHE.live(POLL.board) : {}),
    enabled: date !== "",
  });
}

export function useSlots(doctorId: string, date: string) {
  return useQuery({ queryKey: appointmentKeys.slots(doctorId, date), queryFn: () => appointmentsApi.getSlots(doctorId, date), enabled: doctorId !== "" && date !== "" });
}

// The queue refreshes itself every 30 seconds, so the desk and the doctor see the same list.
export function useAppointments(query: AppointmentsQuery, { live = false, enabled = true } = {}) {
  return useQuery({
    queryKey: appointmentKeys.list(query),
    queryFn: () => appointmentsApi.list(query),
    placeholderData: keepPreviousData,
    ...(live ? CACHE.live(POLL.board) : {}),
    enabled,
  });
}

// Counts per status for a day, from the server (never worked out from a page of rows).
export function useAppointmentSummary(query: { date?: string; doctorId?: string }, { live = false, enabled = true } = {}) {
  return useQuery({
    queryKey: appointmentKeys.summary(query),
    queryFn: () => appointmentsApi.summary(query),
    ...(live ? CACHE.live(POLL.board) : {}),
    refetchOnWindowFocus: false,
    enabled,
  });
}

export function useAppointment(id: string) {
  return useQuery({ queryKey: [...appointmentKeys.all, "one", id], queryFn: () => appointmentsApi.get(id), enabled: id !== "" });
}

export function useBookAppointment() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: BookingBody) => appointmentsApi.book(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      invalidateAll(queryClient);
    },
  });
}

export function useChangeStatus() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; status: StatusTarget; reason: string | null; version: number }) => appointmentsApi.changeStatus(id, body, idem.keyFor({ id, ...body })),
    onSuccess: () => {
      idem.reset();
      invalidateAll(queryClient);
    },
  });
}

export function useSendReminder() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (id: string) => appointmentsApi.remind(id, idem.keyFor({ id, remind: true })),
    onSuccess: () => {
      idem.reset();
      invalidateAll(queryClient);
    },
  });
}

export function useCollectFee() {
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (id: string) => appointmentsApi.collectFee(id, idem.keyFor({ id, collectFee: true })),
    onSuccess: () => idem.reset(),
  });
}

export function useSetVideoLink() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; videoLink: string | null; version: number }) => appointmentsApi.setVideoLink(id, body),
    onSuccess: () => invalidateAll(queryClient),
  });
}

export function useCallNext() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (doctorId: string) => appointmentsApi.callNext(doctorId, idem.keyFor({ doctorId, callNext: true })),
    onSuccess: () => {
      idem.reset();
      invalidateAll(queryClient);
    },
  });
}

// The waiting-room TV refreshes every 10 seconds, and keeps the last board if one refresh fails.
export function useQueueBoard(query: { doctorId?: string; departmentId?: string }) {
  return useQuery({
    queryKey: appointmentKeys.queueBoard(query),
    queryFn: () => appointmentsApi.queueBoard(query),
    ...CACHE.display,
    placeholderData: keepPreviousData,
  });
}

// The logged-in doctor's OPD today, polled so a change made at the desk shows up.
export function useMyOpd({ enabled = true } = {}) {
  return useQuery({ queryKey: [...appointmentKeys.all, "my-opd"], queryFn: () => appointmentsApi.myOpd(), ...CACHE.live(POLL.board), enabled });
}

// Start (or resume), pause or end a doctor's OPD. END answers 422 PATIENTS_WAITING until confirmed.
export function useChangeSession() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: { doctorId: string; action: OpdSessionAction; confirm?: boolean; version: number }) => appointmentsApi.changeSession(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      invalidateAll(queryClient);
    },
  });
}

export function useSetDelay() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { doctorId: string; delayMinutes: number | null; delayReason: string | null; version: number }) => appointmentsApi.setDelay(body),
    onSuccess: () => invalidateAll(queryClient),
  });
}

export function useReschedule() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; date: string; time: string; doctorId?: string; version: number }) => appointmentsApi.reschedule(id, body, idem.keyFor({ id, ...body })),
    onSuccess: (moved) => {
      idem.reset();
      // Show the new time in every open list at once; the refetch below confirms it.
      queryClient.setQueriesData<{ data?: Appointment[] }>({ queryKey: appointmentKeys.lists }, (old) =>
        old?.data ? { ...old, data: old.data.map((a) => (a.id === moved.id ? moved : a)) } : old,
      );
      invalidateAll(queryClient);
    },
  });
}

export function useLinkPatient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; patientId: string; checkIn?: boolean; version: number }) => appointmentsApi.linkPatient(id, body),
    onSuccess: () => invalidateAll(queryClient),
  });
}

export function useQueueMove() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; move: "FRONT" | "UP" | "DOWN"; version: number }) => appointmentsApi.queueMove(id, body),
    onSuccess: () => invalidateAll(queryClient),
  });
}

export function useAssignDoctor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; doctorId: string; time?: string | null; version: number }) => appointmentsApi.assignDoctor(id, body),
    onSuccess: () => invalidateAll(queryClient),
  });
}
