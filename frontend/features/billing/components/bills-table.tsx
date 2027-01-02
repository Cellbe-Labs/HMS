"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable, type Column, type DataTableProps } from "@/shared/components/data-table";
import { StatusPill } from "@/shared/components/status-pill";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { billSourceLabel, BILL_STATUS, PAYER_KIND_LABELS, type BillSummary } from "../types";

// How long a draft has been open, in words: "today", "1 day", "5 days".
export function draftAge(createdAt: string, now: number = Date.now()) {
  const days = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 86_400_000));
  return days === 0 ? "today" : days === 1 ? "1 day" : `${days} days`;
}

// Bills in a table: number (or "Draft"), when, total, paid, what is due, and the state in words.
// Rows open the bill. `showPatient` adds the patient for lists across patients.
export function BillsTable({
  bills,
  caption,
  showPatient = false,
  emptyMessage = "No bills yet.",
  ...table
}: {
  bills: BillSummary[] | undefined;
  caption: string;
  showPatient?: boolean;
  emptyMessage?: string;
  toolbar?: ReactNode;
} & Pick<DataTableProps<BillSummary>, "loading" | "busy" | "error" | "sort" | "onSortChange" | "pagination">) {
  const { hospital } = useSessionInfo();
  const columns: Column<BillSummary>[] = [
    {
      key: "number",
      header: "Bill",
      sortKey: "billNumber",
      cell: (b) => (
        <Link href={`/billing/${b.id}`} className="font-mono whitespace-nowrap text-primary hover:underline">
          {b.billNumber ?? "Not numbered yet"}
        </Link>
      ),
    },
    { key: "at", header: "Started", sortKey: "createdAt", cell: (b) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(b.createdAt, hospital.timezone)}</span> },
    { key: "source", header: "Source", cell: (b) => <span className="whitespace-nowrap text-ink-muted">{billSourceLabel(b)}</span> },
    ...(showPatient
      ? [
          {
            key: "patient",
            header: "Patient",
            cell: (b: BillSummary) => (
              <span>
                {b.patient.fullName}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "total",
      header: "Total",
      numeric: true,
      sortKey: "totalMinor",
      cell: (b) => (
        <span className="flex flex-col items-end">
          <span className="font-mono">{formatMoney(b.stayEstimate?.totalMinor ?? b.totalMinor, hospital.currency)}</span>
          {b.stayEstimate && <span className="text-caption text-ink-muted">So far, with room charges</span>}
          {b.payer.kind !== "SELF" && b.payer.shareMinor > 0 && (
            <span className="text-caption text-ink-muted">
              {b.payer.name ?? PAYER_KIND_LABELS[b.payer.kind]} {formatMoney(b.payer.shareMinor, hospital.currency)}
            </span>
          )}
        </span>
      ),
    },
    { key: "paid", header: "Paid", numeric: true, cell: (b) => <span className="font-mono">{formatMoney(b.paidMinor, hospital.currency)}</span> },
    {
      key: "due",
      header: "Due",
      numeric: true,
      cell: (b) =>
        b.status === "CANCELLED" ? <span className="text-ink-muted">-</span> : <span className="font-mono">{formatMoney(b.stayEstimate?.dueMinor ?? b.dueMinor, hospital.currency)}</span>,
    },
    {
      key: "status",
      header: "Status",
      cell: (b) =>
        b.status === "FINAL" && b.dueMinor > 0 ? (
          <StatusPill tone="warning">Due</StatusPill>
        ) : b.status === "FINAL" ? (
          <StatusPill tone="success">Paid</StatusPill>
        ) : b.source === "IPD" && b.status === "DRAFT" ? (
          <StatusPill tone="info">Running</StatusPill>
        ) : (
          <span className="flex flex-col items-start gap-0.5">
            <StatusPill tone={BILL_STATUS[b.status].tone}>{BILL_STATUS[b.status].label}</StatusPill>
            {b.status === "DRAFT" && <span className="text-caption text-ink-muted">Open {draftAge(b.createdAt)}</span>}
          </span>
        ),
    },
  ];
  return <DataTable caption={caption} columns={columns} rows={bills} rowKey={(b) => b.id} rowHref={(b) => `/billing/${b.id}`} emptyMessage={emptyMessage} {...table} />;
}
