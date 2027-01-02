"use client";

import Link from "next/link";
import { DataTable, type Column } from "@/shared/components/data-table";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useDraftBills } from "../hooks/use-reports";
import type { DraftBillRow } from "../types";
import { ReportFrame } from "./report-frame";

// Bills started but never finalised, oldest first. Names patients: each one shown is audited.
export function DraftBillsPage() {
  const { hospital } = useSessionInfo();
  const canOpenBill = usePermission("billing.read");
  const list = useListState({});
  const drafts = useDraftBills({ page: list.query.page, pageSize: list.query.pageSize, search: list.debouncedSearch || undefined });
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const summary = drafts.data?.summary;

  const columns: Column<DraftBillRow>[] = [
    { key: "patient", header: "Patient", cell: (d) => <span>{d.patient.fullName} <span className="font-mono text-ink-muted">{d.patient.mrn}</span></span> },
    { key: "note", header: "Note", cell: (d) => d.note ?? "—" },
    { key: "by", header: "Started by", cell: (d) => d.createdByName ?? "—" },
    { key: "at", header: "Started", cell: (d) => <span className="font-mono whitespace-nowrap">{formatDate(d.createdAt, hospital.timezone)}</span> },
    { key: "total", header: "Total", numeric: true, cell: (d) => <span className="font-mono">{money(d.totalMinor)}</span> },
    {
      key: "age",
      header: "Open for",
      cell: (d) => <StatusPill tone={d.daysOpen > 7 ? "critical" : d.daysOpen > 2 ? "warning" : "neutral"}>{d.daysOpen} day{d.daysOpen === 1 ? "" : "s"}</StatusPill>,
    },
    {
      key: "open",
      header: "",
      cell: (d) => (canOpenBill ? <Link href={`/billing/${d.billId}`} className="text-primary hover:underline">Open bill</Link> : null),
    },
  ];

  return (
    <ReportFrame report="draft-bills">
      {summary && (
        <p className="text-body">
          <span className="font-mono text-section-title">{summary.billCount}</span> draft bill{summary.billCount === 1 ? "" : "s"}, worth <span className="font-mono">{money(summary.totalMinor)}</span>
        </p>
      )}
      <DataTable
        caption="Draft bills"
        columns={columns}
        rows={drafts.data?.data}
        rowKey={(d) => d.billId}
        loading={drafts.isPending}
        busy={drafts.isPlaceholderData}
        error={drafts.error?.message}
        pagination={drafts.data && { ...drafts.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No draft bill matches." : "No draft bills. Every bill is finalised or cancelled."}
        toolbar={<SearchInput label="Search draft bills" placeholder="Text in the note" value={list.search} onChange={list.setSearch} />}
      />
    </ReportFrame>
  );
}
