"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useIdempotencyKey } from "@/shared/hooks/use-idempotency-key";
import { authApi } from "../api/auth-api";
import type { MeResponse, UsersQuery } from "../types";
import type { CreateUserValues, UpdateUserValues } from "../schemas/auth-schemas";

export const authKeys = {
  me: ["auth", "me"] as const,
  users: (query: UsersQuery) => ["auth", "users", query] as const,
  allUsers: ["auth", "users"] as const,
  user: (id: string) => ["auth", "users", "detail", id] as const,
  userSessions: (id: string) => ["auth", "users", "sessions", id] as const,
  mySessions: ["auth", "my-sessions"] as const,
  roles: ["auth", "roles"] as const,
  permissions: ["auth", "permissions"] as const,
  roleDefault: (id: string) => ["auth", "roles", "default", id] as const,
  roleHistory: (id: string) => ["auth", "roles", "history", id] as const,
};

export function useMe() {
  return useQuery({ queryKey: authKeys.me, queryFn: authApi.me, staleTime: 5 * 60_000, refetchOnWindowFocus: false, retry: false });
}

// Saves the person's own settings and shows them at once: they ride along in the cached /auth/me.
export function useSavePreferences() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.savePreferences,
    onSuccess: (preferences) => queryClient.setQueryData<MeResponse>(authKeys.me, (me) => (me ? { ...me, preferences } : me)),
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.login,
    onSuccess: () => queryClient.clear(),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.logout,
    // Whatever the API says, this browser is logged out and keeps no patient data in memory.
    onSettled: () => queryClient.clear(),
  });
}

export function useChangePassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: authApi.changePassword,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.me }),
  });
}

export function useUsers(query: UsersQuery, enabled = true) {
  return useQuery({ queryKey: authKeys.users(query), queryFn: () => authApi.listUsers(query), placeholderData: keepPreviousData, enabled });
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  const idem = useIdempotencyKey();
  return useMutation({
    mutationFn: (body: CreateUserValues) => authApi.createUser(body, idem.keyFor(body)),
    onSuccess: () => {
      idem.reset();
      queryClient.invalidateQueries({ queryKey: authKeys.allUsers });
    },
  });
}

export function useUpdateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, values, version }: { id: string; values: UpdateUserValues; version: number }) => authApi.updateUser(id, { ...values, version }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: authKeys.allUsers });
      queryClient.invalidateQueries({ queryKey: authKeys.roles });
    },
  });
}

export function useResetPassword() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, temporaryPassword }: { id: string; temporaryPassword?: string }) => authApi.resetPassword(id, temporaryPassword),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.allUsers }),
  });
}

export function useUser(id: string) {
  return useQuery({ queryKey: authKeys.user(id), queryFn: () => authApi.getUser(id) });
}

export function useLockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, minutes }: { id: string; minutes?: number }) => authApi.lockUser(id, minutes),
    onSuccess: (_data, { id }) => {
      queryClient.invalidateQueries({ queryKey: authKeys.allUsers });
      queryClient.invalidateQueries({ queryKey: authKeys.userSessions(id) });
    },
  });
}

export function useUnlockUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => authApi.unlockUser(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.allUsers }),
  });
}

export function useUserSessions(id: string, enabled = true) {
  return useQuery({ queryKey: authKeys.userSessions(id), queryFn: () => authApi.userSessions(id), enabled });
}

export function useEndUserSession(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => authApi.endUserSession(id, sessionId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.userSessions(id) }),
  });
}

export function useEndAllUserSessions(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => authApi.endAllUserSessions(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.userSessions(id) }),
  });
}

export function useMySessions() {
  return useQuery({ queryKey: authKeys.mySessions, queryFn: authApi.mySessions });
}

export function useEndMySession() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: authApi.endMySession, onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.mySessions }) });
}

export function useEndMyOtherSessions() {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: authApi.endMyOtherSessions, onSuccess: () => queryClient.invalidateQueries({ queryKey: authKeys.mySessions }) });
}

export function useRoles(enabled = true) {
  return useQuery({ queryKey: authKeys.roles, queryFn: authApi.listRoles, enabled });
}

export function usePermissionCatalog() {
  return useQuery({ queryKey: authKeys.permissions, queryFn: authApi.listPermissions, staleTime: Infinity });
}

export function useUpdateRolePermissions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, permissions, version }: { id: string; permissions: string[]; version: number }) => authApi.updateRolePermissions(id, permissions, version),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: authKeys.roles });
      queryClient.invalidateQueries({ queryKey: authKeys.me });
    },
  });
}

function useRoleMutation<V>(fn: (v: V) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: authKeys.roles });
      queryClient.invalidateQueries({ queryKey: authKeys.me });
    },
  });
}

export const useCreateRole = () => useRoleMutation((v: { name: string; description?: string | null; cloneFromId?: string }) => authApi.createRole(v));
export const useRenameRole = () => useRoleMutation((v: { id: string; name: string; description: string | null; version: number }) => authApi.renameRole(v.id, v));
export const useDeleteRole = () => useRoleMutation((id: string) => authApi.deleteRole(id));
export const useResetRole = () => useRoleMutation((v: { id: string; version: number }) => authApi.resetRole(v.id, v.version));

// The built-in bundle of a role (null for a role made in the app), to show what differs.
export function useRoleDefault(id: string) {
  return useQuery({ queryKey: authKeys.roleDefault(id), queryFn: () => authApi.roleDefault(id), staleTime: Infinity });
}

export function useRoleHistory(id: string, enabled: boolean) {
  return useQuery({ queryKey: authKeys.roleHistory(id), queryFn: () => authApi.roleHistory(id), enabled });
}
