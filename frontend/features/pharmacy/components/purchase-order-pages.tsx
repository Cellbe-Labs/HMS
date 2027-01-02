"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DatePicker } from "@/shared/components/date-picker";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { SearchInput } from "@/shared/components/search-input";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDate, formatDateTime, formatMoney, minorToInput } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { formErrorOf, saleErrorOf } from "../api/pharmacy-api";
import {
  useApprovePurchaseOrder,
  useCancelPurchaseOrder,
  useCreatePurchaseOrder,
  usePurchaseOrder,
  usePurchaseOrders,
  useSendPurchaseOrder,
  useUpdatePurchaseOrder,
} from "../hooks/use-procurement";
import { orderTotalMinor, purchaseOrderSchema, purchaseOrderToBody, type PurchaseOrderFormInput, type PurchaseOrderValues } from "../schemas/pharmacy-schemas";
import { PURCHASE_ORDER_STATUS, type PharmacyPurchaseOrderDetail, type PharmacyPurchaseOrderSummary, type PurchaseOrderStatus } from "../types";
import { MedicinePicker, SupplierPicker } from "./pickers";

const isStatus = (v: string): v is PurchaseOrderStatus => Object.hasOwn(PURCHASE_ORDER_STATUS, v);
const EMPTY_LINE = { medicineId: "", quantity: "", rate: "" };

export function PurchaseOrdersPage() {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.purchase_orders.manage");
  const list = useListState({ filters: { status: "" } });
  const orders = usePurchaseOrders({ ...list.query, status: isStatus(list.filters.status) ? list.filters.status : undefined });

  const columns: Column<PharmacyPurchaseOrderSummary>[] = [
    { key: "no", header: "Order no.", cell: (o) => <span className="font-mono font-medium">{o.orderNumber}</span> },
    { key: "supplier", header: "Supplier", cell: (o) => o.supplierName },
    { key: "status", header: "Status", cell: (o) => <StatusPill tone={PURCHASE_ORDER_STATUS[o.status].tone}>{PURCHASE_ORDER_STATUS[o.status].label}</StatusPill> },
    { key: "date", header: "Made", cell: (o) => <span className="font-mono">{formatDateTime(o.createdAt, hospital.timezone)}</span> },
    { key: "expected", header: "Expected", cell: (o) => (o.expectedDate ? <span className="font-mono">{formatDate(o.expectedDate, "UTC")}</span> : "—") },
    { key: "lines", header: "Lines", numeric: true, cell: (o) => o.lineCount },
    { key: "total", header: "Value", numeric: true, cell: (o) => formatMoney(o.totalMinor, hospital.currency) },
  ];

  return (
    <>
      <PageHeader
        title="Purchase orders"
        description="Medicines ordered from suppliers"
        actions={
          canManage && (
            <Link href="/pharmacy/purchase-orders/new" className={buttonClass("primary")}>
              <Plus size={18} aria-hidden /> New purchase order
            </Link>
          )
        }
      />
      <DataTable
        caption="Purchase orders"
        columns={columns}
        rows={orders.data?.data}
        rowKey={(o) => o.id}
        rowHref={(o) => `/pharmacy/purchase-orders/${o.id}`}
        loading={orders.isPending}
        busy={orders.isPlaceholderData}
        error={orders.error?.message}
        pagination={orders.data && { ...orders.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No order matches." : "No purchase orders yet."}
        toolbar={
          <div className="flex flex-wrap gap-3">
            <SearchInput label="Search orders" placeholder="Order number" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Status" className="max-w-56" value={list.filters.status} onChange={(e) => list.setFilter("status", e.target.value)}>
              <option value="">All statuses</option>
              {(Object.keys(PURCHASE_ORDER_STATUS) as PurchaseOrderStatus[]).map((s) => (
                <option key={s} value={s}>
                  {PURCHASE_ORDER_STATUS[s].label}
                </option>
              ))}
            </Select>
          </div>
        }
      />
    </>
  );
}

// A new order, or the edit of a draft (`order` given).
export function PurchaseOrderFormPage({ order }: { order?: PharmacyPurchaseOrderDetail }) {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const create = useCreatePurchaseOrder();
  const update = useUpdatePurchaseOrder(order?.id ?? "");
  const [formError, setFormError] = useState<{ title: string; message: string } | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PurchaseOrderFormInput, unknown, PurchaseOrderValues>({
    resolver: zodResolver(purchaseOrderSchema),
    defaultValues: {
      supplierId: order?.supplierId ?? "",
      expectedDate: order?.expectedDate ?? "",
      note: order?.note ?? "",
      lines: order ? order.lines.map((l) => ({ medicineId: l.medicineId, quantity: String(l.quantity), rate: minorToInput(l.expectedRateMinor) })) : [EMPTY_LINE],
    },
  });
  const lines = useFieldArray({ control, name: "lines" });
  const watched = useWatch({ control, name: "lines" });
  const total = orderTotalMinor(watched ?? []);

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    const body = purchaseOrderToBody(values);
    const fail = (error: unknown) => setFormError(formErrorOf(error, setError, ["supplierId", "expectedDate", "note"]));
    if (order) {
      update.mutate({ ...body, version: order.version }, { onSuccess: () => { toast(`${order.orderNumber} saved`); router.push(`/pharmacy/purchase-orders/${order.id}`); }, onError: fail });
    } else {
      create.mutate(body, { onSuccess: (o) => { toast(`${o.orderNumber} drafted`); router.push(`/pharmacy/purchase-orders/${o.id}`); }, onError: fail });
    }
  });
  const pending = create.isPending || update.isPending;

  return (
    <>
      <PageHeader title={order ? `Change ${order.orderNumber}` : "New purchase order"} description="Saved as a draft; it needs approval before it is sent" />
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6 rounded-md border border-border bg-surface p-4 sm:p-6">
        {formError && (
          <Alert tone="critical" title={formError.title}>
            {formError.message}
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Supplier" htmlFor="po-supplier" required error={errors.supplierId?.message}>
            <Controller control={control} name="supplierId" render={({ field }) => <SupplierPicker id="po-supplier" invalid={!!errors.supplierId} selectedLabel={order?.supplierName} {...field} />} />
          </Field>
          <Field label="Expected on" htmlFor="po-expected" error={errors.expectedDate?.message}>
            <DatePicker id="po-expected" invalid={!!errors.expectedDate} {...register("expectedDate")} />
          </Field>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="text-section-title">Medicines</legend>
          {errors.lines?.root?.message && <p className="text-label font-medium text-critical">{errors.lines.root.message}</p>}
          {errors.lines?.message && <p className="text-label font-medium text-critical">{errors.lines.message}</p>}
          {lines.fields.map((field, index) => {
            const e = errors.lines?.[index];
            return (
              <div key={field.id} className="grid items-start gap-3 rounded-md border border-border bg-ground p-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
                <Field label="Medicine" htmlFor={`po-${index}-medicine`} required error={e?.medicineId?.message}>
                  <Controller
                    control={control}
                    name={`lines.${index}.medicineId`}
                    render={({ field: f }) => <MedicinePicker id={`po-${index}-medicine`} invalid={!!e?.medicineId} selectedLabel={order?.lines.find((l) => l.medicineId === f.value)?.medicineName} {...f} />}
                  />
                </Field>
                <Field label="Quantity" htmlFor={`po-${index}-qty`} required error={e?.quantity?.message}>
                  <Input id={`po-${index}-qty`} inputMode="numeric" className="font-mono" invalid={!!e?.quantity} {...register(`lines.${index}.quantity`)} />
                </Field>
                <Field label="Expected rate (₹)" htmlFor={`po-${index}-rate`} error={e?.rate?.message}>
                  <Input id={`po-${index}-rate`} inputMode="decimal" className="font-mono" invalid={!!e?.rate} {...register(`lines.${index}.rate`)} />
                </Field>
                <div className="flex h-full items-end">
                  <Button variant="ghost" size="sm" disabled={lines.fields.length === 1} onClick={() => lines.remove(index)} aria-label={`Remove line ${index + 1}`}>
                    <Trash2 size={16} aria-hidden /> Remove
                  </Button>
                </div>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button variant="secondary" size="sm" onClick={() => lines.append(EMPTY_LINE)}>
              <Plus size={16} aria-hidden /> Add another medicine
            </Button>
            <p className="text-ink-muted">
              Value before tax <span className="font-mono text-section-title text-ink">{formatMoney(total, hospital.currency)}</span>
            </p>
          </div>
        </fieldset>
        <Field label="Note (optional)" htmlFor="po-note" error={errors.note?.message}>
          <Input id="po-note" invalid={!!errors.note} {...register("note")} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : "Save draft order"}
          </Button>
          <Link href={order ? `/pharmacy/purchase-orders/${order.id}` : "/pharmacy/purchase-orders"} className={buttonClass("secondary")}>
            Cancel
          </Link>
        </div>
      </form>
    </>
  );
}

export function PurchaseOrderEditPage({ orderId }: { orderId: string }) {
  const order = usePurchaseOrder(orderId);
  if (order.isPending) return <PageSkeleton />;
  if (order.isError) return <Alert tone="critical" title="Order could not load">{order.error.message}</Alert>;
  if (order.data.status !== "DRAFT") return <Alert tone="warning" title="Cannot change">Only a draft order can be changed.</Alert>;
  return <PurchaseOrderFormPage order={order.data} />;
}

export function PurchaseOrderDetailPage({ orderId }: { orderId: string }) {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.purchase_orders.manage");
  const canApprove = usePermission("pharmacy.purchase_orders.approve");
  const canReceive = usePermission("pharmacy.purchases.create");
  const order = usePurchaseOrder(orderId);
  const approve = useApprovePurchaseOrder(orderId);
  const send = useSendPurchaseOrder(orderId);
  const cancel = useCancelPurchaseOrder(orderId);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const money = (minor: number) => formatMoney(minor, hospital.currency);

  if (order.isPending) return <PageSkeleton />;
  if (order.isError) {
    const missing = order.error instanceof ApiError && order.error.status === 404;
    return <Alert tone={missing ? "warning" : "critical"} title={missing ? "Order not found" : "Order could not load"}>{order.error.message}</Alert>;
  }
  const o = order.data;
  const run = (mutate: typeof approve.mutate, message: string) => {
    setError(null);
    mutate(o.version, { onSuccess: () => toast(message), onError: (e) => setError(saleErrorOf(e)) });
  };
  const open = ["APPROVED", "SENT", "PARTLY_RECEIVED"].includes(o.status);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`Order ${o.orderNumber}`}
        description={`To ${o.supplierName}`}
        actions={
          <>
            <Link href="/pharmacy/purchase-orders" className={buttonClass("secondary")}>Back to orders</Link>
            <Link href={`/pharmacy/purchase-orders/${o.id}/print`} className={buttonClass("secondary")}>Print order</Link>
          </>
        }
      />
      {error && <Alert tone="critical" title={error.title}>{error.message}</Alert>}
      <Card title="Details">
        <DetailList>
          <DetailRow label="Status"><StatusPill tone={PURCHASE_ORDER_STATUS[o.status].tone}>{PURCHASE_ORDER_STATUS[o.status].label}</StatusPill></DetailRow>
          <DetailRow label="Expected on">{o.expectedDate ? formatDate(o.expectedDate, "UTC") : null}</DetailRow>
          <DetailRow label="Value before tax">{money(o.totalMinor)}</DetailRow>
          <DetailRow label="Made">{`${formatDateTime(o.createdAt, hospital.timezone)}${o.createdByName ? ` by ${o.createdByName}` : ""}`}</DetailRow>
          <DetailRow label="Approved">{o.approvedAt ? `${formatDateTime(o.approvedAt, hospital.timezone)}${o.approvedByName ? ` by ${o.approvedByName}` : ""}` : null}</DetailRow>
          <DetailRow label="Sent">{o.sentAt ? formatDateTime(o.sentAt, hospital.timezone) : null}</DetailRow>
          <DetailRow label="Cancelled because">{o.cancelReason}</DetailRow>
          <DetailRow label="Note">{o.note}</DetailRow>
        </DetailList>
      </Card>
      <DataTable
        caption="Medicines ordered"
        rows={o.lines}
        rowKey={(l) => l.id}
        columns={[
          { key: "medicine", header: "Medicine", cell: (l) => l.medicineName },
          { key: "qty", header: "Ordered", numeric: true, cell: (l) => `${l.quantity} ${l.unit}` },
          { key: "recv", header: "Received", numeric: true, cell: (l) => l.receivedQuantity },
          { key: "rate", header: "Rate", numeric: true, cell: (l) => money(l.expectedRateMinor) },
          { key: "total", header: "Value", numeric: true, cell: (l) => money(l.lineTotalMinor) },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        {canManage && o.status === "DRAFT" && <Link href={`/pharmacy/purchase-orders/${o.id}/edit`} className={buttonClass("secondary")}>Change order</Link>}
        {canApprove && o.status === "DRAFT" && <Button disabled={approve.isPending} onClick={() => run(approve.mutate, `${o.orderNumber} approved`)}>{approve.isPending ? "Approving…" : "Approve order"}</Button>}
        {canManage && o.status === "APPROVED" && <Button disabled={send.isPending} onClick={() => run(send.mutate, `${o.orderNumber} marked sent`)}>{send.isPending ? "Saving…" : "Mark sent to supplier"}</Button>}
        {canReceive && open && <Link href={`/pharmacy/purchases/new?orderId=${o.id}`} className={buttonClass("primary")}>Receive against this order</Link>}
        {canManage && ["DRAFT", "APPROVED", "SENT"].includes(o.status) && !o.lines.some((l) => l.receivedQuantity > 0) && (
          <Button variant="danger" onClick={() => setCancelling(true)}>Cancel order</Button>
        )}
      </div>
      <ConfirmDialog
        open={cancelling}
        onClose={() => setCancelling(false)}
        title={`Cancel ${o.orderNumber}?`}
        confirmLabel="Cancel order"
        tone="danger"
        pending={cancel.isPending}
        onConfirm={() => {
          if (!reason.trim()) return setError({ title: "Reason needed", message: "Say why the order is cancelled." });
          cancel.mutate({ version: o.version, reason: reason.trim() }, { onSuccess: () => { setCancelling(false); toast(`${o.orderNumber} cancelled`); }, onError: (e) => { setCancelling(false); setError(saleErrorOf(e)); } });
        }}
      >
        <Field label="Reason" htmlFor="po-cancel-reason" required>
          <Input id="po-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </ConfirmDialog>
    </div>
  );
}

const cell = "border border-black/40 px-1.5 py-1";

// The order as sent to the supplier.
export function PurchaseOrderPrintPage({ orderId }: { orderId: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const order = usePurchaseOrder(orderId);
  if (order.isPending || hospital.isPending) return <PageSkeleton />;
  if (order.isError || hospital.isError) return <Alert tone="critical" title="Order could not load">{order.error?.message ?? hospital.error?.message}</Alert>;
  const o = order.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  return (
    <PrintLayout hospital={hospital.data} title="Purchase order" subtitle={o.orderNumber} backHref={`/pharmacy/purchase-orders/${o.id}`} backLabel="Back to order">
      <div className="mb-3 grid grid-cols-2 gap-4 text-[9pt]">
        <div>
          <p className="font-semibold">To: {o.supplierName}</p>
          {o.supplierGstin && <p>GSTIN: <span className="font-mono">{o.supplierGstin}</span></p>}
          {o.supplierDrugLicenceNumber && <p>Drug licence: <span className="font-mono">{o.supplierDrugLicenceNumber}</span></p>}
        </div>
        <div className="text-right">
          <p>Order date: {formatDate(o.createdAt, session.timezone)}</p>
          {o.expectedDate && <p>Needed by: {formatDate(o.expectedDate, "UTC")}</p>}
        </div>
      </div>
      <table className="w-full border-collapse text-[9pt]" aria-label="Medicines ordered">
        <thead>
          <tr className="text-left">
            <th className={cell}>#</th>
            <th className={cell}>Medicine</th>
            <th className={`${cell} text-right`}>Quantity</th>
            <th className={`${cell} text-right`}>Expected rate</th>
            <th className={`${cell} text-right`}>Value</th>
          </tr>
        </thead>
        <tbody>
          {o.lines.map((l, i) => (
            <tr key={l.id}>
              <td className={cell}>{i + 1}</td>
              <td className={cell}>{l.medicineName} <span className="font-mono">({l.medicineCode})</span></td>
              <td className={`${cell} text-right font-mono`}>{l.quantity} {l.unit}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.expectedRateMinor)}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.lineTotalMinor)}</td>
            </tr>
          ))}
          <tr>
            <td className={`${cell} text-right font-semibold`} colSpan={4}>Total before tax</td>
            <td className={`${cell} text-right font-mono font-semibold`}>{money(o.totalMinor)}</td>
          </tr>
        </tbody>
      </table>
      {o.note && <p className="mt-3 text-[9pt]">Note: {o.note}</p>}
      <p className="mt-10 text-[9pt]">Prepared by: {o.createdByName ?? "—"} &nbsp;&nbsp; Approved by: {o.approvedByName ?? "______________"} &nbsp;&nbsp; Signature and stamp: ______________________</p>
    </PrintLayout>
  );
}
