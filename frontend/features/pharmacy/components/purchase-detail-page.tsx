"use client";

import Link from "next/link";
import { useState } from "react";
import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { ConfirmDialog } from "@/shared/components/confirm-dialog";
import { DataTable } from "@/shared/components/data-table";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { ApiError } from "@/shared/lib/api-client";
import { formatDate, formatDateTime, formatMoney, minorToInput, parseMoneyToMinor } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { saleErrorOf } from "../api/pharmacy-api";
import { usePurchase, useReversePurchase, useUpdatePurchase } from "../hooks/use-procurement";

export function PurchaseDetailPage({ purchaseId }: { purchaseId: string }) {
  const { hospital } = useSessionInfo();
  const canReceive = usePermission("pharmacy.purchases.create");
  const canReturn = usePermission("pharmacy.supplier_returns.manage");
  const purchase = usePurchase(purchaseId);
  const reverse = useReversePurchase(purchaseId);
  const update = useUpdatePurchase(purchaseId);
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceTotal, setInvoiceTotal] = useState("");
  const money = (minor: number) => formatMoney(minor, hospital.currency);

  if (purchase.isPending) return <PageSkeleton />;
  if (purchase.isError) {
    const missing = purchase.error instanceof ApiError && purchase.error.status === 404;
    return <Alert tone={missing ? "warning" : "critical"} title={missing ? "GRN not found" : "GRN could not load"}>{purchase.error.message}</Alert>;
  }
  const p = purchase.data;
  const reversed = p.status === "REVERSED";

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={`GRN ${p.purchaseNumber}`}
        description={`From ${p.supplierName}`}
        actions={
          <>
            <Link href="/pharmacy/purchases" className={buttonClass("secondary")}>Back to purchases</Link>
            <Link href={`/pharmacy/purchases/${p.id}/print`} className={buttonClass("secondary")}>Print GRN</Link>
          </>
        }
      />
      {error && <Alert tone="critical" title={error.title}>{error.message}</Alert>}
      {reversed && <Alert tone="warning" title="Reversed">This GRN was reversed{p.reverseReason ? `: ${p.reverseReason}` : ""}. Its stock is out and it is no longer owed.</Alert>}
      {p.mismatchMinor !== null && Math.abs(p.mismatchMinor) > 100 && (
        <Alert tone="warning" title="Invoice total differs">The supplier&apos;s invoice says {money(p.invoiceTotalMinor ?? 0)}; the lines come to {money(p.totalMinor)} ({p.mismatchMinor > 0 ? "+" : "-"}{money(Math.abs(p.mismatchMinor))}).</Alert>
      )}
      <Card title="Details">
        <DetailList>
          <DetailRow label="Status"><StatusPill tone={reversed ? "neutral" : "success"}>{reversed ? "Reversed" : "Received"}</StatusPill></DetailRow>
          <DetailRow label="Received">{formatDateTime(p.receivedAt, hospital.timezone)}</DetailRow>
          <DetailRow label="Supplier invoice">{p.supplierInvoiceNumber ? `${p.supplierInvoiceNumber}${p.invoiceDate ? `, ${formatDate(p.invoiceDate, "UTC")}` : ""}` : null}</DetailRow>
          <DetailRow label="Purchase order">{p.purchaseOrderId ? <Link className="text-primary underline" href={`/pharmacy/purchase-orders/${p.purchaseOrderId}`}>{p.purchaseOrderNumber}</Link> : null}</DetailRow>
          <DetailRow label="Discount">{money(p.discountMinor)}</DetailRow>
          <DetailRow label="GST">{money(p.taxMinor)}</DetailRow>
          <DetailRow label="Freight">{money(p.freightMinor)}</DetailRow>
          <DetailRow label="Total owed">{money(p.totalMinor)}</DetailRow>
          <DetailRow label="Invoice total">{p.invoiceTotalMinor == null ? null : money(p.invoiceTotalMinor)}</DetailRow>
          <DetailRow label="Note">{p.note}</DetailRow>
        </DetailList>
      </Card>
      <DataTable
        caption="Medicines received"
        rows={p.lines}
        rowKey={(l) => l.id}
        columns={[
          { key: "medicine", header: "Medicine", cell: (l) => l.medicineName },
          { key: "batch", header: "Batch", cell: (l) => <span><span className="font-mono">{l.batchNumber}</span>{l.batchId && <> <Link href={`/pharmacy/batches/${l.batchId}/label`} className="text-primary underline">Print label</Link></>}</span> },
          { key: "expiry", header: "Expires", cell: (l) => <span className="font-mono">{formatDate(l.expiryDate, "UTC")}</span> },
          { key: "qty", header: "Qty", numeric: true, cell: (l) => (l.freeQuantity ? `${l.quantity} + ${l.freeQuantity} free` : l.quantity) },
          { key: "cost", header: "Unit cost", numeric: true, cell: (l) => money(l.unitCostMinor) },
          { key: "disc", header: "Discount", numeric: true, cell: (l) => money(l.discountMinor) },
          { key: "gst", header: "GST", numeric: true, cell: (l) => `${l.taxPercent}%` },
          { key: "total", header: "Total", numeric: true, cell: (l) => money(l.lineTotalMinor) },
        ]}
      />
      {!reversed && (
        <div className="flex flex-wrap gap-2">
          {canReceive && <Button variant="secondary" onClick={() => { setInvoiceNo(p.supplierInvoiceNumber ?? ""); setInvoiceTotal(p.invoiceTotalMinor == null ? "" : minorToInput(p.invoiceTotalMinor)); setEditing(true); }}>Correct invoice details</Button>}
          {canReturn && <Link href={`/pharmacy/supplier-returns/new?purchaseId=${p.id}`} className={buttonClass("secondary")}>Return stock to supplier</Link>}
          {canReceive && <Button variant="danger" onClick={() => setReversing(true)}>Reverse GRN</Button>}
        </div>
      )}
      <ConfirmDialog
        open={editing}
        onClose={() => setEditing(false)}
        title="Correct invoice details"
        confirmLabel="Save details"
        pending={update.isPending}
        onConfirm={() =>
          update.mutate(
            { version: p.version, supplierInvoiceNumber: invoiceNo.trim() || null, invoiceTotalMinor: invoiceTotal.trim() ? parseMoneyToMinor(invoiceTotal) : null },
            { onSuccess: () => { setEditing(false); toast("Invoice details saved"); }, onError: (e) => { setEditing(false); setError(saleErrorOf(e)); } },
          )
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Supplier invoice number" htmlFor="grn-edit-no"><Input id="grn-edit-no" className="font-mono" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} /></Field>
          <Field label="Invoice total (₹)" htmlFor="grn-edit-total"><Input id="grn-edit-total" inputMode="decimal" className="font-mono" value={invoiceTotal} onChange={(e) => setInvoiceTotal(e.target.value)} /></Field>
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={reversing}
        onClose={() => setReversing(false)}
        title={`Reverse ${p.purchaseNumber}?`}
        confirmLabel="Reverse GRN"
        tone="danger"
        pending={reverse.isPending}
        onConfirm={() => {
          if (!reason.trim()) { setReversing(false); return setError({ title: "Reason needed", message: "Say why the GRN is reversed." }); }
          reverse.mutate({ version: p.version, reason: reason.trim() }, { onSuccess: () => { setReversing(false); toast(`${p.purchaseNumber} reversed`); }, onError: (e) => { setReversing(false); setError(saleErrorOf(e)); } });
        }}
      >
        The stock it brought in is taken out again. This only works while none of it has been sold or moved.
        <Field label="Reason" htmlFor="grn-reverse-reason" required><Input id="grn-reverse-reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </ConfirmDialog>
    </div>
  );
}

const cell = "border border-black/40 px-1.5 py-1";

export function PurchasePrintPage({ purchaseId }: { purchaseId: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const purchase = usePurchase(purchaseId);
  if (purchase.isPending || hospital.isPending) return <PageSkeleton />;
  if (purchase.isError || hospital.isError) return <Alert tone="critical" title="GRN could not load">{purchase.error?.message ?? hospital.error?.message}</Alert>;
  const p = purchase.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  return (
    <PrintLayout hospital={hospital.data} title="Goods received note" subtitle={p.purchaseNumber} backHref={`/pharmacy/purchases/${p.id}`} backLabel="Back to GRN">
      <div className="mb-3 grid grid-cols-2 gap-4 text-[9pt]">
        <div>
          <p className="font-semibold">Supplier: {p.supplierName}</p>
          {p.supplierDrugLicenceNumber && <p>Drug licence: <span className="font-mono">{p.supplierDrugLicenceNumber}</span></p>}
          {p.supplierInvoiceNumber && <p>Invoice: <span className="font-mono">{p.supplierInvoiceNumber}</span>{p.invoiceDate ? `, ${formatDate(p.invoiceDate, "UTC")}` : ""}</p>}
        </div>
        <div className="text-right">
          <p>Received: {formatDateTime(p.receivedAt, session.timezone)}</p>
          {p.purchaseOrderNumber && <p>Order: <span className="font-mono">{p.purchaseOrderNumber}</span></p>}
        </div>
      </div>
      <table className="w-full border-collapse text-[8.5pt]" aria-label="Medicines received">
        <thead>
          <tr className="text-left">
            <th className={cell}>Medicine</th>
            <th className={cell}>Batch</th>
            <th className={cell}>Expiry</th>
            <th className={`${cell} text-right`}>Qty</th>
            <th className={`${cell} text-right`}>Free</th>
            <th className={`${cell} text-right`}>Cost</th>
            <th className={`${cell} text-right`}>MRP</th>
            <th className={`${cell} text-right`}>Disc.</th>
            <th className={`${cell} text-right`}>GST</th>
            <th className={`${cell} text-right`}>Total</th>
          </tr>
        </thead>
        <tbody>
          {p.lines.map((l) => (
            <tr key={l.id}>
              <td className={cell}>{l.medicineName}</td>
              <td className={`${cell} font-mono`}>{l.batchNumber}</td>
              <td className={`${cell} font-mono`}>{formatDate(l.expiryDate, "UTC")}</td>
              <td className={`${cell} text-right font-mono`}>{l.quantity}</td>
              <td className={`${cell} text-right font-mono`}>{l.freeQuantity}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.unitCostMinor)}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.mrpMinor)}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.discountMinor)}</td>
              <td className={`${cell} text-right font-mono`}>{l.taxPercent}%</td>
              <td className={`${cell} text-right font-mono`}>{money(l.lineTotalMinor)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 ml-auto w-64 text-[9pt]">
        <p className="flex justify-between"><span>GST included</span><span className="font-mono">{money(p.taxMinor)}</span></p>
        <p className="flex justify-between"><span>Freight</span><span className="font-mono">{money(p.freightMinor)}</span></p>
        <p className="flex justify-between font-semibold"><span>Total</span><span className="font-mono">{money(p.totalMinor)}</span></p>
        {p.invoiceTotalMinor != null && <p className="flex justify-between"><span>Invoice total</span><span className="font-mono">{money(p.invoiceTotalMinor)}</span></p>}
      </div>
      <p className="mt-10 text-[9pt]">Received by: ______________________ Pharmacist signature and date: ______________________</p>
    </PrintLayout>
  );
}
