"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill, type Tone } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useMovePantryOrder, usePantryOrders } from "../hooks/use-pantry";
import { cancelReasonSchema } from "../schemas/pantry-schemas";
import { formatTime } from "../time";
import { PANTRY_ORDER_STATUSES, PANTRY_STATUS_LABELS, type PantryOrder, type PantryOrderStatus } from "../types";

const STATUS_TONE: Record<PantryOrderStatus, Tone> = { PLACED: "info", PREPARING: "warning", DELIVERED: "success", CANCELLED: "neutral" };

function CancelDialog({ order, onClose }: { order: PantryOrder; onClose: () => void }) {
  const move = useMovePantryOrder();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ reason: string }>({ resolver: zodResolver(cancelReasonSchema), defaultValues: { reason: "" } });
  const submit = handleSubmit(({ reason }) =>
    move.mutate(
      { order, step: { kind: "cancel", reason } },
      {
        onSuccess: () => {
          toast("Pantry order cancelled");
          onClose();
        },
      },
    ),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Cancel order for bed ${order.bedCode}?`}
      description="A cancelled order is not charged."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep order
          </Button>
          <Button variant="danger" type="submit" form="pantry-cancel-form" disabled={move.isPending}>
            Cancel order
          </Button>
        </>
      }
    >
      <form id="pantry-cancel-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        {move.error && (
          <Alert tone="warning" title="Not cancelled">
            {move.error.message}
          </Alert>
        )}
        <Field label="Reason" htmlFor="pantry-cancel-reason" required error={errors.reason?.message}>
          <Input id="pantry-cancel-reason" invalid={!!errors.reason} {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

export function PantryQueuePage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("diet.pantry.manage");
  const canOrder = usePermission("diet.pantry.order");
  const list = useListState({ filters: { status: "OPEN" } });
  const orders = usePantryOrders({ ...list.query, status: (list.filters.status || undefined) as PantryOrderStatus | "OPEN" | undefined });
  const move = useMovePantryOrder();
  const [cancelling, setCancelling] = useState<PantryOrder | null>(null);

  const step = (order: PantryOrder, kind: "prepare" | "deliver") =>
    move.mutate(
      { order, step: { kind } },
      { onSuccess: (o) => toast(kind === "prepare" ? `Preparing order for bed ${o.bedCode}` : o.billId ? `Delivered to bed ${o.bedCode}, added to the bill` : `Delivered to bed ${o.bedCode}. Not charged: ${o.chargeNote ?? ""}`) },
    );

  const columns: Column<PantryOrder>[] = [
    {
      key: "placed",
      header: "Placed",
      sortKey: "createdAt",
      cell: (o) => (
        <span className="flex flex-col">
          <span className="font-mono">{formatTime(o.placedAt, hospital.timezone)}</span>
          {o.orderNumber && <span className="font-mono text-caption text-ink-muted">{o.orderNumber}</span>}
        </span>
      ),
    },
    {
      key: "bed",
      header: "Ward and bed",
      sortKey: "bedCode",
      cell: (o) => (
        <span className="flex flex-col">
          <span>{o.wardName}</span>
          <span className="font-mono text-caption text-ink-muted">{o.bedCode}</span>
        </span>
      ),
    },
    {
      key: "patient",
      header: "Patient",
      cell: (o) => (
        <span className="flex flex-col">
          <span className="font-medium">
            {o.patientName}
            {o.orderedFor === "ATTENDANT" && <span className="text-ink-muted"> (for attendant)</span>}
          </span>
          <span className="font-mono text-caption text-ink-muted">{o.mrn}</span>
          {o.allergies.length > 0 && <StatusPill tone="critical">Allergies: {o.allergies.join(", ")}</StatusPill>}
        </span>
      ),
    },
    {
      key: "items",
      header: "Items",
      cell: (o) => (
        <span className="flex flex-col">
          <span>{o.lines.map((l) => `${l.quantity} x ${l.name}`).join(", ")}</span>
          {o.notes && <span className="text-caption text-ink-muted">{o.notes}</span>}
          {o.dietOverrideReason && <span className="text-caption">Outside the diet: {o.dietOverrideReason}</span>}
          {o.cancelReason && <span className="text-caption text-ink-muted">Cancelled: {o.cancelReason}</span>}
          {o.status === "DELIVERED" && o.chargeNote && <span className="text-caption">Not charged: {o.chargeNote}</span>}
        </span>
      ),
    },
    { key: "total", header: "Total", numeric: true, cell: (o) => <span className="font-mono">{formatMoney(o.totalMinor)}</span> },
    { key: "status", header: "Status", cell: (o) => <StatusPill tone={STATUS_TONE[o.status]}>{PANTRY_STATUS_LABELS[o.status]}</StatusPill> },
  ];

  const open = (o: PantryOrder) => o.status === "PLACED" || o.status === "PREPARING";

  return (
    <>
      <PageHeader
        title="Pantry orders"
        description="Orders to patients' beds, oldest first. Delivering an order adds it to the running bill."
        actions={
          canOrder && (
            <Link href="/diet/pantry/new" className={buttonClass("primary")}>
              <Plus size={18} aria-hidden /> New pantry order
            </Link>
          )
        }
      />
      {move.error && !cancelling && (
        <div className="mb-4">
          <Alert tone="warning" title="Not done">
            {move.error.message}
          </Alert>
        </div>
      )}
      <DataTable
        caption="Pantry orders"
        columns={columns}
        rows={orders.data?.data}
        rowKey={(o) => o.id}
        loading={orders.isPending}
        busy={orders.isPlaceholderData}
        error={orders.error?.message}
        emptyMessage="No pantry orders here."
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <div className="flex flex-wrap items-end gap-3">
            <SearchInput label="Find an order" placeholder="Order number, ward or bed" value={list.search} onChange={list.setSearch} />
            <Field label="Status" htmlFor="pantry-filter-status">
              <Select id="pantry-filter-status" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
                <option value="">All</option>
                <option value="OPEN">Open (placed and preparing)</option>
                {PANTRY_ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {PANTRY_STATUS_LABELS[s]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        }
        actions={(o) =>
          open(o) && (canManage || canOrder) ? (
            <span className="flex flex-wrap justify-end gap-2">
              {canManage && o.status === "PLACED" && (
                <Button size="sm" variant="secondary" disabled={move.isPending} onClick={() => step(o, "prepare")}>
                  Start preparing
                </Button>
              )}
              {canManage && (
                <Button size="sm" disabled={move.isPending} onClick={() => step(o, "deliver")}>
                  Mark delivered
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setCancelling(o)}>
                Cancel
              </Button>
            </span>
          ) : null
        }
        pagination={orders.data && { ...orders.data.meta, onPageChange: list.setPage }}
      />
      {cancelling && <CancelDialog order={cancelling} onClose={() => setCancelling(null)} />}
    </>
  );
}
