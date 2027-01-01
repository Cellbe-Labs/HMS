"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatCard } from "@/shared/components/stat-card";
import { StatusPill } from "@/shared/components/status-pill";
import { useHospital } from "@/features/settings";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useCount, useCountAction, useCounts, useCreateCount, useEnterCounts } from "../hooks/use-stock-control";
import { COUNT_STATUS, type PharmacyStockCountLine, type PharmacyStockCountSummary } from "../stock-control-types";
import { StoreSelect } from "./stores-page";

// Physical stock counts: make a sheet for a store, enter what was counted, submit, then approve.
export function StockCountsPage() {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const canCount = usePermission("pharmacy.stock.count");
  const list = useListState();
  const counts = useCounts(list.query);
  const create = useCreateCount();
  const [open, setOpen] = useState(false);
  const [storeId, setStoreId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const start = () => {
    setError(null);
    create.mutate({ storeId: storeId || null }, { onSuccess: (c) => (toast(`${c.countNumber} started`), setOpen(false), router.push(`/pharmacy/stock-counts/${c.id}`)), onError: (e) => setError(e.message) });
  };
  const columns: Column<PharmacyStockCountSummary>[] = [
    { key: "no", header: "Count no.", cell: (c) => <span className="font-mono font-medium">{c.countNumber}</span> },
    { key: "store", header: "Store", cell: (c) => c.storeName ?? "Main store" },
    { key: "lines", header: "Batches", numeric: true, cell: (c) => c.lineCount },
    { key: "status", header: "Status", cell: (c) => <StatusPill tone={COUNT_STATUS[c.status].tone}>{COUNT_STATUS[c.status].label}</StatusPill> },
    { key: "date", header: "Started", cell: (c) => <span className="font-mono">{formatDateTime(c.createdAt, hospital.timezone)}</span> },
  ];
  return (
    <>
      <PageHeader title="Stock counts" description="Count the shelves, compare with the system, and correct the stock once approved" actions={canCount && <Button onClick={() => setOpen(true)}>Start stock count</Button>} />
      <DataTable
        caption="Stock counts"
        columns={columns}
        rows={counts.data?.data}
        rowKey={(c) => c.id}
        rowHref={(c) => `/pharmacy/stock-counts/${c.id}`}
        loading={counts.isPending}
        busy={counts.isPlaceholderData}
        error={counts.error?.message}
        pagination={counts.data && { ...counts.data.meta, onPageChange: list.setPage }}
        emptyMessage="No stock count has been made."
      />
      <Dialog open={open} onClose={() => setOpen(false)} title="Start a stock count" description="A sheet of every batch in stock in the store is made as it stands now." footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={create.isPending} onClick={start}>Start stock count</Button></>}>
        <div className="flex flex-col gap-4">
          {error && <Alert tone="critical" title="Not started">{error}</Alert>}
          <Field label="Store" htmlFor="sc-store"><StoreSelect id="sc-store" label="Store" value={storeId} onChange={setStoreId} /></Field>
        </div>
      </Dialog>
    </>
  );
}

// One count: enter quantities while counting, then see the variance, submit, approve.
export function StockCountDetailPage({ id }: { id: string }) {
  const { hospital } = useSessionInfo();
  const canCount = usePermission("pharmacy.stock.count");
  const canApprove = usePermission("pharmacy.stock.count.approve");
  const count = useCount(id);
  const enter = useEnterCounts(id);
  const submit = useCountAction(id, "submit");
  const approve = useCountAction(id, "approve");
  const [entered, setEntered] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  if (count.isPending) return <PageSkeleton />;
  if (count.isError) return <Alert tone="critical" title="Count could not load">{count.error.message}</Alert>;
  const c = count.data;
  const editable = c.status === "DRAFT" || c.status === "COUNTING";
  const money = (m: number) => formatMoney(m, hospital.currency);
  const fail = (e: Error) => setError(e.message);

  const save = (then?: (version: number) => void) => {
    setError(null);
    const lines = Object.entries(entered).map(([lineId, v]) => ({ lineId, countedQuantity: v.trim() === "" ? null : Number(v) }));
    if (lines.some((l) => l.countedQuantity !== null && !Number.isInteger(l.countedQuantity))) return setError("Counted quantities must be whole numbers.");
    if (lines.some((l) => l.countedQuantity !== null && l.countedQuantity < 0)) return setError("Counted quantities cannot be negative.");
    if (lines.length === 0) return then?.(c.version);
    enter.mutate({ version: c.version, lines }, { onSuccess: (d) => (setEntered({}), toast("Counts saved"), then?.(d.version)), onError: fail });
  };

  const columns: Column<PharmacyStockCountLine>[] = [
    { key: "medicine", header: "Medicine", cell: (l) => <span>{l.medicineName} <span className="font-mono text-caption text-ink-muted">{l.medicineCode}</span></span> },
    { key: "batch", header: "Batch", cell: (l) => <span className="font-mono">{l.batchNumber}</span> },
    { key: "expiry", header: "Expires", cell: (l) => <span className="font-mono">{formatDate(l.expiryDate, "UTC")}</span> },
    { key: "system", header: "System", numeric: true, cell: (l) => l.systemQuantity },
    {
      key: "counted",
      header: "Counted",
      numeric: true,
      cell: (l) =>
        editable && canCount ? (
          <Input aria-label={`Counted quantity of ${l.medicineName} batch ${l.batchNumber}`} inputMode="numeric" className="w-24 text-right font-mono" value={entered[l.id] ?? (l.countedQuantity ?? "").toString()} onChange={(e) => setEntered((m) => ({ ...m, [l.id]: e.target.value }))} />
        ) : (
          (l.countedQuantity ?? "—")
        ),
    },
    { key: "var", header: "Variance", numeric: true, cell: (l) => (l.variance === null ? "—" : l.variance > 0 ? `+${l.variance}` : l.variance) },
    { key: "val", header: "Value at cost", numeric: true, cell: (l) => (l.varianceValueMinor === null ? "—" : money(l.varianceValueMinor)) },
  ];

  return (
    <>
      <PageHeader
        title={`Stock count ${c.countNumber}`}
        description={`${c.storeName ?? "Main store"} · ${COUNT_STATUS[c.status].label}`}
        actions={
          <>
            <Link href={`/pharmacy/stock-counts/${id}/sheet`} className={buttonClass("secondary")}>Print count sheet</Link>
            {editable && canCount && <Button variant="secondary" disabled={enter.isPending} onClick={() => save()}>Save counts</Button>}
            {editable && canCount && <Button disabled={enter.isPending || submit.isPending} onClick={() => save((version) => submit.mutate(version, { onSuccess: () => toast("Submitted for approval"), onError: fail }))}>Submit for approval</Button>}
            {c.status === "SUBMITTED" && canApprove && <Button disabled={approve.isPending} onClick={() => approve.mutate(c.version, { onSuccess: () => toast("Stock corrected"), onError: fail })}>Approve and correct stock</Button>}
          </>
        }
      />
      <div className="flex flex-col gap-4">
        {error && <Alert tone="critical" title="Not done">{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard label="Batches counted" value={`${c.summary.countedLines} of ${c.summary.lineCount}`} />
          <StatCard label="Shortage at cost" value={money(c.summary.shortageValueMinor)} />
          <StatCard label="Surplus at cost" value={money(c.summary.surplusValueMinor)} />
        </div>
        <DataTable caption="Count sheet" columns={columns} rows={c.lines} rowKey={(l) => l.id} emptyMessage="No batches on this sheet." />
      </div>
    </>
  );
}

// The sheet to take to the shelves: system quantity, blank counted column.
export function StockCountSheetPrintPage({ id }: { id: string }) {
  const hospital = useHospital();
  const count = useCount(id);
  if (count.isPending || hospital.isPending) return <PageSkeleton />;
  if (count.isError || hospital.isError) return <Alert tone="critical" title="Sheet could not load">{count.error?.message ?? hospital.error?.message}</Alert>;
  const c = count.data;
  const cell = "border border-border p-1 text-left";
  return (
    <PrintLayout hospital={hospital.data} title="Stock count sheet" subtitle={`${c.countNumber} · ${c.storeName ?? "Main store"}`} backHref={`/pharmacy/stock-counts/${id}`} backLabel="Back to count">
      <table className="w-full border-collapse text-[8.5pt]" aria-label="Count sheet">
        <thead>
          <tr><th className={cell}>Medicine</th><th className={cell}>Batch</th><th className={cell}>Expires</th><th className={`${cell} text-right`}>System qty</th><th className={`${cell} w-28`}>Counted</th></tr>
        </thead>
        <tbody>
          {c.lines.map((l) => (
            <tr key={l.id}>
              <td className={cell}>{l.medicineName}</td>
              <td className={`${cell} font-mono`}>{l.batchNumber}</td>
              <td className={`${cell} font-mono`}>{formatDate(l.expiryDate, "UTC")}</td>
              <td className={`${cell} text-right font-mono`}>{l.systemQuantity}</td>
              <td className={cell}>&nbsp;</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-6 text-[9pt]">Counted by: ____________________ Checked by: ____________________</p>
    </PrintLayout>
  );
}
