"use client";

import Link from "next/link";
import { DataTable, type Column } from "@/shared/components/data-table";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useDischargesUnpaid } from "../hooks/use-reports";
import type { DischargeUnpaid } from "../types";
import { DateRangeFields, ReportFrame, useDateRange } from "./report-frame";

// Discharged patients whose bill still has a balance. Names patients: each one shown is audited.
export function DischargesUnpaidPage() {
  const { hospital } = useSessionInfo();
  const canOpenBill = usePermission("billing.read");
  const list = useListState({});
  const { range, set } = useDateRange();
  const report = useDischargesUnpaid({ ...range, page: list.query.page, pageSize: list.query.pageSize });
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const summary = report.data?.summary;

  const columns: Column<DischargeUnpaid>[] = [
    { key: "patient", header: "Patient", cell: (d) => <span>{d.patient.fullName} <span className="font-mono text-ink-muted">{d.patient.mrn}</span></span> },
    { key: "admission", header: "Admission", cell: (d) => <span className="font-mono">{d.admissionNumber}</span> },
    { key: "at", header: "Discharged", cell: (d) => <span className="font-mono whitespace-nowrap">{formatDate(d.dischargedAt, hospital.timezone)}</span> },
    {
      key: "bill",
      header: "Bill",
      cell: (d) => {
        const label = d.billNumber ?? "Draft";
        return canOpenBill ? (
          <Link href={`/billing/${d.billId}`} className="font-mono text-primary hover:underline">{label}</Link>
        ) : (
          <span className="font-mono">{label}</span>
        );
      },
    },
    { key: "total", header: "Total", numeric: true, cell: (d) => <span className="font-mono">{money(d.totalMinor)}</span> },
    { key: "paid", header: "Paid", numeric: true, cell: (d) => <span className="font-mono">{money(d.paidMinor)}</span> },
    { key: "due", header: "Due", numeric: true, cell: (d) => <span className="font-mono font-semibold">{money(d.dueMinor)}</span> },
  ];

  return (
    <ReportFrame report="discharges-unpaid" filters={<DateRangeFields range={range} onChange={(patch) => { set(patch); list.setPage(1); }} />}>
      {summary && (
        <p className="text-body">
          <span className="font-mono text-section-title">{money(summary.dueMinor)}</span> due on {summary.billCount} discharged patient{summary.billCount === 1 ? "" : "s"}
        </p>
      )}
      <DataTable
        caption="Discharges with unpaid bills"
        columns={columns}
        rows={report.data?.data}
        rowKey={(d) => d.admissionId}
        loading={report.isPending}
        busy={report.isPlaceholderData}
        error={report.error?.message}
        pagination={report.data && { ...report.data.meta, onPageChange: list.setPage }}
        emptyMessage="No discharged patient in this range has a balance."
      />
    </ReportFrame>
  );
}
