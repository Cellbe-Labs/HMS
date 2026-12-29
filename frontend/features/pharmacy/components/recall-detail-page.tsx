"use client";

import Link from "next/link";
import { Alert } from "@/shared/components/alert";
import { buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { DataTable, type Column } from "@/shared/components/data-table";
import { DetailList, DetailRow } from "@/shared/components/detail-list";
import { PageHeader } from "@/shared/components/page-header";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { StatusPill } from "@/shared/components/status-pill";
import { useHospital } from "@/features/settings";
import { formatDate, formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useRecall, useRecallPatients } from "../hooks/use-stock-control";
import { RECALL_SOURCE_LABEL, type PharmacyRecallTraceRow } from "../stock-control-types";

// One recall, with the trace of every sale or dispense of the batch and what is still on the shelf.
export function RecallDetailPage({ id }: { id: string }) {
  const { hospital } = useSessionInfo();
  const recall = useRecall(id);
  if (recall.isPending) return <PageSkeleton />;
  if (recall.isError) return <Alert tone="critical" title="Recall could not load">{recall.error.message}</Alert>;
  const r = recall.data;

  const columns: Column<PharmacyRecallTraceRow>[] = [
    { key: "date", header: "Date", cell: (t) => <span className="font-mono whitespace-nowrap">{formatDateTime(t.date, hospital.timezone)}</span> },
    { key: "sale", header: "Sale", cell: (t) => <span className="font-mono">{t.saleNumber}</span> },
    { key: "patient", header: "Patient", cell: (t) => (t.patientName ? <span>{t.patientName} <span className="font-mono text-caption text-ink-muted">{t.uhid}</span></span> : "Walk-in") },
    { key: "qty", header: "Qty", numeric: true, cell: (t) => t.quantity },
    { key: "ret", header: "Returned", numeric: true, cell: (t) => t.returnedQuantity },
  ];

  return (
    <>
      <PageHeader
        title={`${r.recallNumber}: ${r.medicineName}`}
        description={`Batch ${r.batchNumber}, recalled ${formatDate(r.recallDate, "UTC")} by ${RECALL_SOURCE_LABEL[r.source].toLowerCase()}`}
        actions={
          <>
            <Link href={`/pharmacy/recalls/${id}/notice`} className={buttonClass("secondary")}>
              Print supplier notice
            </Link>
            <Link href={`/pharmacy/recalls/${id}/patients`} className={buttonClass("secondary")}>
              Print patient contact list
            </Link>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <Card title="Where the batch is now">
          <DetailList>
            <DetailRow label="Status"><StatusPill tone="critical">Recalled</StatusPill></DetailRow>
            <DetailRow label="Reason">{r.reason}</DetailRow>
            <DetailRow label="In stock when recalled"><span className="font-mono">{r.quantityAtRecall}</span></DetailRow>
            <DetailRow label="Still in the hospital"><span className="font-mono">{r.quantityInHospital}</span></DetailRow>
            <DetailRow label="Sold or dispensed, not returned"><span className="font-mono">{r.quantitySold}</span> to {r.patientCount} patients</DetailRow>
          </DetailList>
        </Card>
        <DataTable caption="Sales and dispenses of this batch" columns={columns} rows={r.trace} rowKey={(t) => `${t.saleId}-${t.date}-${t.quantity}`} emptyMessage="This batch was never sold or dispensed." />
      </div>
    </>
  );
}

// The notice to send the supplier.
export function RecallNoticePrintPage({ id }: { id: string }) {
  const hospital = useHospital();
  const recall = useRecall(id);
  if (recall.isPending || hospital.isPending) return <PageSkeleton />;
  if (recall.isError || hospital.isError) return <Alert tone="critical" title="Notice could not load">{recall.error?.message ?? hospital.error?.message}</Alert>;
  const r = recall.data;
  return (
    <PrintLayout hospital={hospital.data} title="Recall notice to supplier" subtitle={r.recallNumber} backHref={`/pharmacy/recalls/${id}`} backLabel="Back to recall">
      <div className="flex flex-col gap-3 text-[10pt]">
        <p>To: <strong>{r.supplierName ?? "The supplier"}</strong></p>
        <p>
          We are recalling <strong>{r.medicineName}</strong>, batch <span className="font-mono">{r.batchNumber}</span> (expires {formatDate(r.expiryDate, "UTC")}), called by the {RECALL_SOURCE_LABEL[r.source].toLowerCase()} on {formatDate(r.recallDate, "UTC")}.
        </p>
        <p>Reason: {r.reason}</p>
        {r.noticeText && <p className="whitespace-pre-wrap">{r.noticeText}</p>}
        <table className="w-full border-collapse text-[9pt]" aria-label="Quantities">
          <tbody>
            <tr><td className="border border-border p-1">In stock when recalled</td><td className="border border-border p-1 text-right font-mono">{r.quantityAtRecall}</td></tr>
            <tr><td className="border border-border p-1">Still held by us (to return)</td><td className="border border-border p-1 text-right font-mono">{r.quantityInHospital}</td></tr>
            <tr><td className="border border-border p-1">Sold or dispensed to patients</td><td className="border border-border p-1 text-right font-mono">{r.quantitySold}</td></tr>
          </tbody>
        </table>
        <p className="mt-8">Please arrange collection and credit. Signed: ______________________</p>
      </div>
    </PrintLayout>
  );
}

// Patients who still hold units of the batch, with phone numbers.
export function RecallPatientsPrintPage({ id }: { id: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const recall = useRecall(id);
  const patients = useRecallPatients(id);
  if (recall.isPending || patients.isPending || hospital.isPending) return <PageSkeleton />;
  if (recall.isError || patients.isError || hospital.isError) {
    return <Alert tone="critical" title="Contact list could not load">{recall.error?.message ?? patients.error?.message ?? hospital.error?.message}</Alert>;
  }
  const r = recall.data;
  const cell = "border border-border p-1 text-left";
  return (
    <PrintLayout hospital={hospital.data} title="Recalled medicine: patients to contact" subtitle={`${r.recallNumber} · ${r.medicineName} batch ${r.batchNumber}`} backHref={`/pharmacy/recalls/${id}`} backLabel="Back to recall">
      <table className="w-full border-collapse text-[9pt]" aria-label="Patients to contact">
        <thead>
          <tr>
            <th className={cell}>Patient</th>
            <th className={cell}>UHID</th>
            <th className={cell}>Phone</th>
            <th className={`${cell} text-right`}>Units held</th>
            <th className={cell}>Last supplied</th>
            <th className={cell}>Contacted (tick)</th>
          </tr>
        </thead>
        <tbody>
          {patients.data.map((p) => (
            <tr key={p.patientId}>
              <td className={cell}>{p.patientName ?? "—"}</td>
              <td className={`${cell} font-mono`}>{p.uhid ?? "—"}</td>
              <td className={`${cell} font-mono`}>{p.phone ?? "—"}</td>
              <td className={`${cell} text-right font-mono`}>{p.quantity}</td>
              <td className={`${cell} font-mono`}>{formatDateTime(p.lastSaleDate, session.timezone)}</td>
              <td className={cell}>&nbsp;</td>
            </tr>
          ))}
          {patients.data.length === 0 && (
            <tr>
              <td className={cell} colSpan={6}>No patient holds units of this batch.</td>
            </tr>
          )}
        </tbody>
      </table>
    </PrintLayout>
  );
}
