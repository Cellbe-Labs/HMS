"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useSupplierReturn } from "../hooks/use-pharmacy";

const cell = "border border-black/40 px-1.5 py-1";

// The supplier debit note: stock sent back against a GRN, valued at cost.
export function DebitNotePrintPage({ returnId }: { returnId: string }) {
  const { hospital: session } = useSessionInfo();
  const hospital = useHospital();
  const ret = useSupplierReturn(returnId);
  if (ret.isPending || hospital.isPending) return <PageSkeleton />;
  if (ret.isError || hospital.isError) return <Alert tone="critical" title="Debit note could not load">{ret.error?.message ?? hospital.error?.message}</Alert>;
  const r = ret.data;
  const money = (minor: number) => formatMoney(minor, session.currency);
  return (
    <PrintLayout hospital={hospital.data} title="Debit note" subtitle={r.debitNoteNumber ?? r.returnNumber} backHref={`/pharmacy/supplier-returns/${r.id}`} backLabel="Back to return">
      <div className="mb-3 grid grid-cols-2 gap-4 text-[9pt]">
        <div>
          <p className="font-bold">To: {r.supplierName}</p>
          {r.purchaseNumber && <p>Against GRN: <span className="font-mono">{r.purchaseNumber}</span></p>}
        </div>
        <div className="text-right">
          <p>Return no.: <span className="font-mono">{r.returnNumber}</span></p>
          {r.sentAt && <p>Sent: {formatDate(r.sentAt, session.timezone)}</p>}
          <p>Reason: {r.reason}</p>
        </div>
      </div>
      <table className="w-full border-collapse text-[9pt]" aria-label="Stock returned">
        <thead>
          <tr className="text-left">
            <th className={cell}>Medicine</th>
            <th className={cell}>Batch</th>
            <th className={cell}>Expiry</th>
            <th className={`${cell} text-right`}>Qty</th>
            <th className={`${cell} text-right`}>Rate</th>
            <th className={`${cell} text-right`}>Value</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l) => (
            <tr key={l.id}>
              <td className={cell}>{l.medicineName}</td>
              <td className={`${cell} font-mono`}>{l.batchNumber}</td>
              <td className={`${cell} font-mono`}>{formatDate(l.expiryDate, "UTC")}</td>
              <td className={`${cell} text-right font-mono`}>{l.quantity}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.unitCostMinor)}</td>
              <td className={`${cell} text-right font-mono`}>{money(l.lineTotalMinor)}</td>
            </tr>
          ))}
          <tr>
            <td className={`${cell} text-right font-bold`} colSpan={5}>Total debited</td>
            <td className={`${cell} text-right font-mono font-bold`}>{money(r.totalMinor)}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-10 text-[9pt]">Authorised signatory: ______________________ Supplier acknowledgement: ______________________</p>
    </PrintLayout>
  );
}
