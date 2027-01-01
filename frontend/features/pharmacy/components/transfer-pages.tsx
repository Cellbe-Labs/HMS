"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useHospital } from "@/features/settings";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useBatches } from "../hooks/use-pharmacy";
import { useCreateTransfer, useTransfer, useTransferAction, useTransfers } from "../hooks/use-stock-control";
import { TRANSFER_STATUS, type PharmacyTransferLine, type PharmacyTransferSummary } from "../stock-control-types";
import { StoreSelect } from "./stores-page";

export function TransfersPage() {
  const { hospital } = useSessionInfo();
  const list = useListState();
  const transfers = useTransfers(list.query);
  const columns: Column<PharmacyTransferSummary>[] = [
    { key: "no", header: "Transfer no.", cell: (t) => <span className="font-mono font-medium">{t.transferNumber}</span> },
    { key: "from", header: "From", cell: (t) => t.fromStoreName ?? "Main store" },
    { key: "to", header: "To", cell: (t) => t.toStoreName ?? "Main store" },
    { key: "lines", header: "Lines", numeric: true, cell: (t) => t.lineCount },
    { key: "status", header: "Status", cell: (t) => <StatusPill tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</StatusPill> },
    { key: "date", header: "Requested", cell: (t) => <span className="font-mono">{formatDateTime(t.createdAt, hospital.timezone)}</span> },
  ];
  return (
    <>
      <PageHeader title="Stock transfers" description="Move stock between the main store, counters and ward stores" actions={<Link href="/pharmacy/transfers/new" className={buttonClass("primary")}>Request transfer</Link>} />
      <DataTable
        caption="Transfers"
        columns={columns}
        rows={transfers.data?.data}
        rowKey={(t) => t.id}
        rowHref={(t) => `/pharmacy/transfers/${t.id}`}
        loading={transfers.isPending}
        busy={transfers.isPlaceholderData}
        error={transfers.error?.message}
        pagination={transfers.data && { ...transfers.data.meta, onPageChange: list.setPage }}
        emptyMessage="No stock has been transferred."
      />
    </>
  );
}

// Pick the sending and receiving store, then the batches and quantities to move.
export function NewTransferPage() {
  const router = useRouter();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [qty, setQty] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const batches = useBatches({ page: 1, pageSize: 100, inStock: true });
  const create = useCreateTransfer();
  const rows = (batches.data?.data ?? []).filter((b) => b.status === "ACTIVE" && !b.isExpired);

  const submit = () => {
    setError(null);
    if (from === to) return setError("Choose two different stores to move stock between.");
    const lines = rows.map((b) => ({ batchId: b.id, quantity: Number(qty[b.id] ?? 0) })).filter((l) => l.quantity > 0);
    if (lines.length === 0) return setError("Enter a quantity for at least one batch.");
    if (lines.some((l) => !Number.isInteger(l.quantity))) return setError("Quantities must be whole numbers.");
    const over = rows.find((b) => Number(qty[b.id] ?? 0) > b.quantity);
    if (over) return setError(`Only ${over.quantity} of ${over.medicineName} batch ${over.batchNumber} is in stock.`);
    create.mutate({ fromStoreId: from || null, toStoreId: to || null, note: note.trim() || null, lines }, { onSuccess: (t) => (toast(`${t.transferNumber} requested`), router.push(`/pharmacy/transfers/${t.id}`)), onError: (e) => setError(e.message) });
  };
  return (
    <>
      <PageHeader title="Request a stock transfer" description="No stock moves until the transfer is issued." />
      <div className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-6">
        {error && <Alert tone="critical" title="Not saved">{error}</Alert>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From" htmlFor="tr-from"><StoreSelect id="tr-from" label="From store" value={from} onChange={setFrom} /></Field>
          <Field label="To" htmlFor="tr-to"><StoreSelect id="tr-to" label="To store" value={to} onChange={setTo} /></Field>
          <Field label="Note (optional)" htmlFor="tr-note"><Input id="tr-note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <p className="text-label text-ink-muted">Batches in the sending store that can be moved. Held, recalled and expired batches are not listed. Showing up to 100 batches.</p>
        {batches.isPending && <PageSkeleton />}
        {rows.map((b) => (
          <div key={b.id} className="grid items-end gap-3 rounded-md border border-border bg-ground p-3 sm:grid-cols-[3fr_1fr_1fr]">
            <div>
              <p className="font-medium text-ink">{b.medicineName}</p>
              <p className="text-label text-ink-muted">Batch <span className="font-mono">{b.batchNumber}</span> · expires <span className="font-mono">{formatDate(b.expiryDate, "UTC")}</span></p>
            </div>
            <p className="text-label text-ink-muted">{b.quantity} in stock</p>
            <Field label="Quantity to move" htmlFor={`tr-${b.id}`}>
              <Input id={`tr-${b.id}`} inputMode="numeric" className="font-mono" value={qty[b.id] ?? ""} onChange={(e) => setQty((m) => ({ ...m, [b.id]: e.target.value }))} />
            </Field>
          </div>
        ))}
        <div className="flex gap-2">
          <Button disabled={create.isPending} onClick={submit}>Request transfer</Button>
          <Link href="/pharmacy/transfers" className={buttonClass("secondary")}>Cancel</Link>
        </div>
      </div>
    </>
  );
}

export function TransferDetailPage({ id }: { id: string }) {
  const { hospital } = useSessionInfo();
  const canManage = usePermission("pharmacy.transfers.manage");
  const transfer = useTransfer(id);
  const act = useTransferAction(id);
  const [error, setError] = useState<string | null>(null);
  if (transfer.isPending) return <PageSkeleton />;
  if (transfer.isError) return <Alert tone="critical" title="Transfer could not load">{transfer.error.message}</Alert>;
  const t = transfer.data;
  const run = (action: "issue" | "receive" | "cancel", done: string) => {
    setError(null);
    act.mutate({ action, version: t.version }, { onSuccess: () => toast(done), onError: (e) => setError(e.message) });
  };
  const columns: Column<PharmacyTransferLine>[] = [
    { key: "medicine", header: "Medicine", cell: (l) => l.medicineName },
    { key: "batch", header: "Batch", cell: (l) => <span className="font-mono">{l.batchNumber}</span> },
    { key: "expiry", header: "Expires", cell: (l) => <span className="font-mono">{formatDate(l.expiryDate, "UTC")}</span> },
    { key: "qty", header: "Quantity", numeric: true, cell: (l) => l.quantity },
  ];
  return (
    <>
      <PageHeader
        title={`Transfer ${t.transferNumber}`}
        description={`${t.fromStoreName ?? "Main store"} to ${t.toStoreName ?? "Main store"}`}
        actions={
          <>
            <Link href={`/pharmacy/transfers/${id}/note`} className={buttonClass("secondary")}>Print transfer note</Link>
            {canManage && t.status === "REQUESTED" && <Button variant="secondary" disabled={act.isPending} onClick={() => run("cancel", "Transfer cancelled")}>Cancel transfer</Button>}
            {canManage && t.status === "REQUESTED" && <Button disabled={act.isPending} onClick={() => run("issue", "Issued, now in transit")}>Issue stock</Button>}
            {canManage && t.status === "IN_TRANSIT" && <Button disabled={act.isPending} onClick={() => run("receive", "Stock received")}>Receive stock</Button>}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {error && <Alert tone="critical" title="Not done">{error}</Alert>}
        <Card title="Details">
          <DetailList>
            <DetailRow label="Status"><StatusPill tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</StatusPill></DetailRow>
            <DetailRow label="Requested">{formatDateTime(t.createdAt, hospital.timezone)} by {t.createdByName ?? "—"}</DetailRow>
            <DetailRow label="Issued">{t.issuedAt ? `${formatDateTime(t.issuedAt, hospital.timezone)} by ${t.issuedByName ?? "—"}` : "—"}</DetailRow>
            <DetailRow label="Received">{t.receivedAt ? `${formatDateTime(t.receivedAt, hospital.timezone)} by ${t.receivedByName ?? "—"}` : "—"}</DetailRow>
            {t.note && <DetailRow label="Note">{t.note}</DetailRow>}
          </DetailList>
        </Card>
        <DataTable caption="Transfer lines" columns={columns} rows={t.lines} rowKey={(l) => l.id} />
      </div>
    </>
  );
}

export function TransferNotePrintPage({ id }: { id: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const transfer = useTransfer(id);
  if (transfer.isPending || hospital.isPending) return <PageSkeleton />;
  if (transfer.isError || hospital.isError) return <Alert tone="critical" title="Note could not load">{transfer.error?.message ?? hospital.error?.message}</Alert>;
  const t = transfer.data;
  const cell = "border border-border p-1 text-left";
  return (
    <PrintLayout hospital={hospital.data} title="Stock transfer note" subtitle={`${t.transferNumber} · ${TRANSFER_STATUS[t.status].label}`} backHref={`/pharmacy/transfers/${id}`} backLabel="Back to transfer">
      <p className="mb-3 text-[10pt]">From <strong>{t.fromStoreName ?? "Main store"}</strong> to <strong>{t.toStoreName ?? "Main store"}</strong>, requested {formatDateTime(t.createdAt, session.timezone)}.</p>
      <table className="w-full border-collapse text-[9pt]" aria-label="Transfer lines">
        <thead><tr><th className={cell}>Medicine</th><th className={cell}>Batch</th><th className={cell}>Expires</th><th className={`${cell} text-right`}>Quantity</th></tr></thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.id}><td className={cell}>{l.medicineName}</td><td className={`${cell} font-mono`}>{l.batchNumber}</td><td className={`${cell} font-mono`}>{formatDate(l.expiryDate, "UTC")}</td><td className={`${cell} text-right font-mono`}>{l.quantity}</td></tr>
          ))}
        </tbody>
      </table>
      {t.note && <p className="mt-3 text-[9pt]">Note: {t.note}</p>}
      <p className="mt-8 text-[9pt]">Issued by: {t.issuedByName ?? "____________________"} &nbsp; Received by: {t.receivedByName ?? "____________________"}</p>
    </PrintLayout>
  );
}
