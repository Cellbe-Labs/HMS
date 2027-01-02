"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { buttonClass } from "@/shared/components/button";
import { DataTable, type Column, type DataTableProps } from "@/shared/components/data-table";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { PAYMENT_KIND_LABELS, PAYMENT_MODE_LABELS, type Payment } from "../types";

// Receipts in a table: number, when, payment / deposit / refund (in words), how, and the amount;
// refunds show with a minus. `showBill` and `showPatient` add those columns for wider lists.
export function PaymentsTable({
  payments,
  caption,
  showBill = false,
  showPatient = false,
  emptyMessage = "No money taken yet.",
  ...table
}: {
  payments: Payment[] | undefined;
  caption: string;
  showBill?: boolean;
  showPatient?: boolean;
  emptyMessage?: string;
  toolbar?: ReactNode;
} & Pick<DataTableProps<Payment>, "loading" | "busy" | "error" | "sort" | "onSortChange" | "pagination">) {
  const { hospital } = useSessionInfo();
  const canSeePatient = usePermission("patients.read");
  const columns: Column<Payment>[] = [
    {
      key: "receipt",
      header: "Receipt",
      sortKey: "receivedAt",
      cell: (p) => (
        <span className="flex flex-col">
          <span className="font-mono whitespace-nowrap">{p.receiptNumber}</span>
          <span className="font-mono text-caption whitespace-nowrap text-ink-muted">{formatDateTime(p.receivedAt, hospital.timezone)}</span>
        </span>
      ),
    },
    ...(showPatient
      ? [
          {
            key: "patient",
            header: "Patient",
            cell: (p: Payment) => (
              <span className="flex flex-col">
                {canSeePatient ? (
                  <Link href={`/patients/${p.patient.id}`} className="text-primary hover:underline">
                    {p.patient.fullName}
                  </Link>
                ) : (
                  <span>{p.patient.fullName}</span>
                )}
                <span className="font-mono text-caption text-ink-muted">{p.patient.mrn}</span>
              </span>
            ),
          },
        ]
      : []),
    ...(showBill
      ? [
          {
            key: "bill",
            header: "For bill",
            cell: (p: Payment) =>
              p.bill ? (
                <Link href={`/billing/${p.bill.id}`} className="font-mono whitespace-nowrap text-primary hover:underline">
                  {p.bill.billNumber}
                </Link>
              ) : (
                <span className="text-ink-muted">Deposit</span>
              ),
          },
        ]
      : []),
    {
      key: "kind",
      header: "Type",
      cell: (p) => <StatusPill tone={p.kind === "REFUND" ? "warning" : p.kind === "DEPOSIT" ? "info" : "success"}>{PAYMENT_KIND_LABELS[p.kind]}</StatusPill>,
    },
    {
      key: "mode",
      header: "Paid by",
      cell: (p) => (
        <span className="flex flex-col">
          <span>{`${PAYMENT_MODE_LABELS[p.mode]}${p.reference ? ` · ${p.reference}` : ""}`}</span>
          {p.receivedBy?.name && <span className="text-caption text-ink-muted">Taken by {p.receivedBy.name}</span>}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Amount",
      numeric: true,
      sortKey: "amountMinor",
      cell: (p) => (
        <span className="font-mono text-section-title whitespace-nowrap">
          {p.kind === "REFUND" ? "−" : ""}
          {formatMoney(p.amountMinor, hospital.currency)}
        </span>
      ),
    },
    {
      key: "print",
      header: <span className="sr-only">Print</span>,
      cell: (p) => (
        <Link href={`/billing/payments/${p.id}/print`} className={buttonClass("secondary", "sm")} aria-label={`Print receipt ${p.receiptNumber}`}>
          <Printer size={16} aria-hidden /> Print
        </Link>
      ),
    },
  ];
  return <DataTable caption={caption} columns={columns} rows={payments} rowKey={(p) => p.id} emptyMessage={emptyMessage} {...table} />;
}
