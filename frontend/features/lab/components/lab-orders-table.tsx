"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable, type Column, type DataTableProps } from "@/shared/components/data-table";
import { buttonClass } from "@/shared/components/button";
import { StatusPill } from "@/shared/components/status-pill";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import {
  LAB_ORDER_STATUS_INFO,
  type LabOrderSummary,
} from "../types";

// The one next step for an order, by status; nothing when the user cannot do it.
export function nextAction(
  o: Pick<LabOrderSummary, "id" | "status">,
  can: { collect: boolean; enter: boolean; verify: boolean },
): { label: string; href: string } | null {
  if (o.status === "ORDERED" && can.collect) return { label: "Collect sample", href: `/lab/orders/${o.id}` };
  if (o.status === "COLLECTED" && can.enter) return { label: "Enter results", href: `/lab/orders/${o.id}/results` };
  if (o.status === "RESULT_ENTERED" && can.verify) return { label: "Verify", href: `/lab/orders/${o.id}` };
  return null;
}

export function LabOrdersTable({
  orders,
  caption = "Lab orders",
  emptyMessage = "No lab orders found.",
  showPatient = true,
  statusOnly = false,
  ...table
}: {
  orders: LabOrderSummary[] | undefined;
  caption?: string;
  emptyMessage?: string;
  showPatient?: boolean;
  // Front-desk view: where each order is (ordered, ready, billed), with no technician actions.
  statusOnly?: boolean;
  toolbar?: ReactNode;
} & Pick<DataTableProps<LabOrderSummary>, "loading" | "busy" | "error" | "sort" | "onSortChange" | "pagination">) {
  const { hospital } = useSessionInfo();
  const canRead = usePermission("lab.read");
  const canReadPatients = usePermission("patients.read");
  const canReadBills = usePermission("billing.read");
  const canCollect = usePermission("lab.samples.collect");
  const canEnter = usePermission("lab.results.enter");
  const canVerify = usePermission("lab.results.verify");

  const columns: Column<LabOrderSummary>[] = [
    {
      key: "createdAt",
      header: "When",
      // The order opens from its date; the order number is on the order and the report.
      cell: (o) =>
        canRead ? (
          <Link href={`/lab/orders/${o.id}`} className="font-mono text-label whitespace-nowrap text-primary hover:underline">
            {formatDateTime(o.createdAt, hospital.timezone)}
          </Link>
        ) : (
          <span className="font-mono text-label whitespace-nowrap">{formatDateTime(o.createdAt, hospital.timezone)}</span>
        ),
    },
    ...(showPatient
      ? [
          {
            key: "patient",
            header: "Patient",
            cell: (o: LabOrderSummary) =>
              canReadPatients ? (
                <Link href={`/patients/${o.patientId}`} className="font-medium text-primary hover:underline">
                  {o.patientName}
                </Link>
              ) : (
                <span className="font-medium">{o.patientName}</span>
              ),
          },
        ]
      : []),
    {
      key: "source",
      header: "Source",
      cell: (o) => {
        const labels: Record<string, string> = {
          WALK_IN: "Walk-in",
          OPD: "OPD",
          IPD: "IPD",
        };
        return <span className="text-label text-ink-muted">{labels[o.source] ?? o.source}</span>;
      },
    },
    {
      key: "doctor",
      header: "Doctor",
      cell: (o) => o.orderingDoctorName ?? <span className="text-ink-muted">—</span>,
    },
    {
      key: "status",
      header: "Status",
      cell: (o) => {
        const conf = LAB_ORDER_STATUS_INFO[o.status];
        if (statusOnly && o.status === "VERIFIED") return <StatusPill tone="success">Ready</StatusPill>;
        return <StatusPill tone={conf.tone}>{statusOnly && o.status !== "ORDERED" && o.status !== "CANCELLED" ? "In the lab" : conf.label}</StatusPill>;
      },
    },
    {
      key: "flags",
      header: "Alerts",
      cell: (o) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          {o.hasCritical && (
            <StatusPill tone="critical">Critical</StatusPill>
          )}
          {o.hasAbnormal && !o.hasCritical && (
            <StatusPill tone="warning">Abnormal</StatusPill>
          )}
          {!o.hasAbnormal && !o.hasCritical && o.status === "VERIFIED" && (
            <span className="text-caption text-ink-muted">All normal</span>
          )}
          {o.outsourceOverdue ? (
            <StatusPill tone="critical">Outside lab overdue</StatusPill>
          ) : (
            o.outsourcedCount > 0 && <StatusPill tone="warning">At outside lab</StatusPill>
          )}
          {o.status !== "VERIFIED" && !o.outsourcedCount && (
            <span className="text-ink-muted">—</span>
          )}
        </div>
      ),
    },
    {
      key: "bill",
      header: "Bill",
      cell: (o) => {
        if (o.billId && !canReadBills) return <span className="text-label">Billed</span>;
        if (o.billId) {
          return (
            <Link href={`/billing/${o.billId}`} className="font-mono text-label text-primary hover:underline">
              Billed
            </Link>
          );
        }
        return <span className="text-ink-muted">—</span>;
      },
    },
    {
      key: "actions",
      header: "",
      cell: (o) => (
        <div className="flex items-center justify-end gap-2">
          {!statusOnly && nextAction(o, { collect: canCollect, enter: canEnter, verify: canVerify }) && (
            <Link
              href={nextAction(o, { collect: canCollect, enter: canEnter, verify: canVerify })!.href}
              className={buttonClass("primary", "sm")}
            >
              {nextAction(o, { collect: canCollect, enter: canEnter, verify: canVerify })!.label}
            </Link>
          )}
          {o.status === "VERIFIED" && (
            <Link href={`/lab/orders/${o.id}/report`} className={buttonClass("secondary", "sm")}>
              Report
            </Link>
          )}
          <Link href={`/lab/orders/${o.id}`} className={buttonClass("ghost", "sm")}>
            View
          </Link>
        </div>
      ),
    },
  ];

  const shown = statusOnly ? columns.filter((c) => c.key !== "doctor" && c.key !== "flags") : columns;
  return (
    <DataTable
      rows={orders}
      columns={shown}
      rowKey={(o) => o.id}
      caption={caption}
      emptyMessage={emptyMessage}
      {...table}
    />
  );
}

