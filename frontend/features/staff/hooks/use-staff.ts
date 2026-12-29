"use client";

import { ApiError } from "@/shared/lib/api-client";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { useSessionInfo } from "@/shared/lib/session-context";
import { staffApi } from "../api/staff-api";
import type { StaffValues } from "../schemas/staff-schemas";
import type { ScheduleSession, StaffProfile, StaffQuery, VisitType } from "../types";

export const staffKeys = {
  lists: ["staff", "list"] as const,
  list: (query: StaffQuery) => ["staff", "list", query] as const,
  detail: (id: string) => ["staff", id] as const,
  mine: ["staff", "me"] as const,
  byUser: (userId: string) => ["staff", "by-user", userId] as const,
};

export function useStaffList(query: StaffQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: staffKeys.list(query),
    queryFn: () => staffApi.list(query),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

// The staff member who uses a login; a 404 means the login is not linked (no retry, no error screen).
export function useStaffByUser(userId: string, enabled = true) {
  return useQuery({
    queryKey: staffKeys.byUser(userId),
    queryFn: () => staffApi.byUser(userId).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))),
    enabled,
    retry: false,
  });
}

export function useMyStaffProfile() {
  return useQuery({ queryKey: staffKeys.mine, queryFn: staffApi.mine });
}

export function useStaffMember(id: string) {
  return useQuery({ queryKey: staffKeys.detail(id), queryFn: () => staffApi.get(id), enabled: id !== "" });
}

// Every staff write returns the full profile; store it and refresh the lists. Creates also get an
// Idempotency-Key (the second argument), so a retried request does not create twice.
function useStaffMutation<A, R extends StaffProfile>(mutationFn: (arg: A, idempotencyKey: string) => Promise<R>) {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (arg: A) => mutationFn(arg, idem.keyFor(arg)),
    onSuccess: (profile) => {
      idem.reset();
      queryClient.setQueryData(staffKeys.detail(profile.id), profile);
      queryClient.invalidateQueries({ queryKey: staffKeys.lists });
      queryClient.invalidateQueries({ queryKey: staffKeys.mine });
    },
  });
}

export function useCreateStaff() {
  return useStaffMutation((body: StaffValues, key) => staffApi.create(body, key));
}

export function useUpdateStaff(id: string) {
  return useStaffMutation((body: Partial<StaffValues> & { isActive?: boolean; version: number }) => staffApi.update(id, body));
}

export function useCreateAccount(id: string) {
  const queryClient = useQueryClient();
  return useStaffMutation(async (body: { email: string; roleIds: string[]; temporaryPassword?: string }, key) => {
    const result = await staffApi.createAccount(id, body, key);
    // A new login also appears in the users list.
    queryClient.invalidateQueries({ queryKey: ["auth", "users"] });
    return result;
  });
}

export function useSetFees(id: string) {
  return useStaffMutation(({ fees, version }: { fees: { visitType: VisitType; feeMinor: number }[]; version: number }) => staffApi.setFees(id, fees, version));
}

export function useSetSchedule(id: string) {
  return useStaffMutation(({ sessions, version }: { sessions: Omit<ScheduleSession, "id">[]; version: number }) => staffApi.setSchedule(id, sessions, version));
}

export function useAddLeave(id: string) {
  return useStaffMutation((body: { startDate: string; endDate: string; reason: string | null }, key) => staffApi.addLeave(id, body, key));
}

export function useCancelLeave(id: string) {
  return useStaffMutation((leaveId: string) => staffApi.cancelLeave(id, leaveId));
}

// The logged-in doctor's own staff id, so doctor screens can open on "my" queue or visits and let
// the doctor choose others. Undefined when the login is not a doctor or is not linked to a staff record.
export function useOwnDoctor(enabled: boolean) {
  const { userId } = useSessionInfo();
  const staff = useStaffByUser(userId, enabled);
  return { doctorId: enabled ? staff.data?.id : undefined, isPending: enabled && staff.isPending };
}
