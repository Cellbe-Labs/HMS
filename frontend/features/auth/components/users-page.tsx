"use client";

import { Lock, LockOpen, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { usePermission } from "@/shared/hooks/use-permission";
import { useListState } from "@/shared/hooks/use-list-state";
import { ApiError } from "@/shared/lib/api-client";
import { formatDateTime, formatPhone } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useLockUser, useRoles, useUnlockUser, useUsers } from "../hooks/use-auth";
import { roleNames, type UserSummary, type UserStatus as Status } from "../types";
import { UserFormDialog } from "./user-form-dialog";
import { UserStatus } from "./user-status";

const STATUS_FILTERS: { value: Status | ""; label: string }[] = [
  { value: "", label: "All accounts" },
  { value: "active", label: "Active" },
  { value: "locked", label: "Locked" },
  { value: "password_pending", label: "Still on initial password" },
  { value: "never_logged_in", label: "Never logged in" },
  { value: "deactivated", label: "Deactivated" },
];

// Every login account. Actions on one account are on its own page (UserDetailPage).
export function UsersPage() {
  const { hospital, userId: myId } = useSessionInfo();
  const canCreate = usePermission("users.create");
  const canUpdate = usePermission("users.update");
  const [adding, setAdding] = useState(false);
  const [locking, setLocking] = useState<UserSummary | null>(null);
  const list = useListState({ filters: { roleId: "", status: "" } });
  const users = useUsers({ ...list.query, roleId: list.filters.roleId || undefined, status: (list.filters.status as Status) || undefined });
  const roles = useRoles();
  const lock = useLockUser();
  const unlock = useUnlockUser();
  const actionError = [lock.error, unlock.error].find((e) => e instanceof ApiError) as ApiError | undefined;

  const columns: Column<UserSummary>[] = [
    {
      key: "name",
      header: "Name",
      sortKey: "fullName",
      cell: (u) => (
        <div>
          <Link href={`/settings/users/${u.id}`} className="font-semibold text-ink hover:text-primary hover:underline">
            {u.fullName}
          </Link>
          <div className="text-caption text-ink-muted">{u.email}</div>
        </div>
      ),
    },
    { key: "roles", header: "Roles", cell: (u) => roleNames(u.roles) },
    { key: "phone", header: "Phone", cell: (u) => <span className="font-mono">{u.phone ? formatPhone(u.phone) : "—"}</span> },
    { key: "status", header: "Status", cell: (u) => <UserStatus user={u} /> },
    {
      key: "lastLogin",
      header: "Last login",
      sortKey: "lastLoginAt",
      cell: (u) => (u.lastLoginAt ? <span className="font-mono text-label">{formatDateTime(u.lastLoginAt, hospital.timezone)}</span> : <span className="text-ink-muted">Never</span>),
    },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description="Every login account and what it can do"
        actions={
          canCreate && (
            <Button onClick={() => setAdding(true)}>
              <Plus size={18} aria-hidden /> Add user
            </Button>
          )
        }
      />
      {actionError && <Alert tone="critical" title="Could not update lock">{actionError.message}</Alert>}
      <DataTable
        caption="Users"
        columns={columns}
        rows={users.data?.data}
        rowKey={(u) => u.id}
        rowHref={(u) => `/settings/users/${u.id}`}
        loading={users.isPending}
        busy={users.isPlaceholderData}
        error={users.error?.message}
        sort={list.sort}
        onSortChange={list.setSort}
        pagination={users.data && { ...users.data.meta, onPageChange: list.setPage }}
        emptyMessage="No users match these filters."
        actions={
          canUpdate
            ? (u) => {
                if (!u.isActive || u.id === myId) return null;
                const isLocked = !!u.lockedUntil && new Date(u.lockedUntil) > new Date();
                return isLocked ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={unlock.isPending}
                    onClick={() => unlock.mutate(u.id, { onSuccess: () => toast(`Unlocked ${u.fullName}`) })}
                  >
                    <LockOpen size={15} aria-hidden /> Unlock
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" disabled={lock.isPending} onClick={() => setLocking(u)}>
                    <Lock size={15} aria-hidden /> Lock
                  </Button>
                );
              }
            : undefined
        }
        toolbar={
          <>
            <SearchInput label="Search users" placeholder="Search by name, email or phone" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Filter by role" className="max-w-48" value={list.filters.roleId} onChange={(e) => list.setFilter("roleId", e.target.value)}>
              <option value="">All roles</option>
              {roles.data?.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter by status" className="max-w-52" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
              {STATUS_FILTERS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </>
        }
      />
      {canCreate && <UserFormDialog user={null} open={adding} onClose={() => setAdding(false)} />}
      <ConfirmDialog
        open={locking !== null}
        onClose={() => setLocking(null)}
        title={locking ? `Lock ${locking.fullName}?` : "Lock account?"}
        confirmLabel="Lock account"
        tone="danger"
        pending={lock.isPending}
        onConfirm={() => {
          if (!locking) return;
          lock.mutate(
            { id: locking.id },
            {
              onSuccess: () => {
                toast(`Locked ${locking.fullName}`);
                setLocking(null);
              },
            },
          );
        }}
      >
        <p>They are logged out at once and cannot log in for 24 hours unless unlocked earlier. Their password stays the same.</p>
      </ConfirmDialog>
    </>
  );
}
