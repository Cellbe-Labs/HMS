"use client";

import { DataTable, type Column } from "@/shared/components/data-table";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useCollectionByUser } from "../hooks/use-reports";
import { PAYMENT_MODE_LABELS, type CollectionByUserRow } from "../types";
import { DateRangeFields, ReportFrame, useDateRange } from "./report-frame";

// Money each person took in the range, for shift handover. No patient data.
export function CollectionByUserPage() {
  const { hospital } = useSessionInfo();
  const { range, set } = useDateRange();
  const report = useCollectionByUser(range);
  const money = (minor: number) => formatMoney(minor, hospital.currency);

  const columns: Column<CollectionByUserRow>[] = [
    { key: "user", header: "Taken by", cell: (u) => u.userName },
    { key: "count", header: "Payments", numeric: true, cell: (u) => <span className="font-mono">{u.count}</span> },
    {
      key: "modes",
      header: "By mode",
      cell: (u) => u.byMode.map((m) => `${PAYMENT_MODE_LABELS[m.mode] ?? m.mode} ${money(m.netMinor)}`).join(", "),
    },
    { key: "received", header: "Received", numeric: true, cell: (u) => <span className="font-mono">{money(u.receivedMinor)}</span> },
    { key: "refunded", header: "Refunded", numeric: true, cell: (u) => <span className="font-mono">{money(u.refundedMinor)}</span> },
    { key: "net", header: "Net", numeric: true, cell: (u) => <span className="font-mono font-semibold">{money(u.netMinor)}</span> },
  ];

  return (
    <ReportFrame report="collection-by-user" exportQuery={{ from: range.from, to: range.to }} filters={<DateRangeFields range={range} onChange={set} />}>
      {report.data && (
        <p className="text-body">
          <span className="font-mono text-section-title">{money(report.data.netMinor)}</span> collected by {report.data.byUser.length} {report.data.byUser.length === 1 ? "person" : "people"}
        </p>
      )}
      <DataTable
        caption="Collection by user"
        columns={columns}
        rows={report.data?.byUser}
        rowKey={(u) => u.userId ?? "system"}
        loading={report.isPending}
        busy={report.isPlaceholderData}
        error={report.error?.message}
        emptyMessage="No payments in this range."
      />
    </ReportFrame>
  );
}
