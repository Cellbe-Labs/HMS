"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useRadiologyOrders } from "../hooks/use-radiology";
import { MODALITY_LABELS, PRIORITY_INFO, STATUS_INFO, type RadiologyOrderSummary } from "../types";

// Read-only list of a patient's imaging studies on the patient record. A released study opens
// its report; drafts stay inside radiology (the API hides them).
export function PatientImagingTab({ patientId }: { patientId: string }) {
  const { hospital } = useSessionInfo();
  const list = useListState({ sort: { key: "createdAt", direction: "desc" } });
  const orders = useRadiologyOrders({ ...list.query, patientId });

  const columns: Column<RadiologyOrderSummary>[] = [
    {
      key: "accession",
      header: "Accession",
      sortKey: "accessionNumber",
      cell: (o) => (
        <Link href={`/radiology/orders/${o.id}`} className="font-mono text-label text-primary hover:underline">
          {o.accessionNumber}
        </Link>
      ),
    },
    {
      key: "study",
      header: "Study",
      cell: (o) => (
        <span className="flex flex-col">
          <span>{o.studyName}</span>
          <span className="text-caption text-ink-muted">
            {MODALITY_LABELS[o.modality]}
            {o.bodyPart ? ` · ${o.bodyPart}` : ""}
            {o.orderingDoctorName ? ` · ${o.orderingDoctorName}` : ""}
          </span>
        </span>
      ),
    },
    { key: "priority", header: "Priority", sortKey: "priority", cell: (o) => <StatusPill tone={PRIORITY_INFO[o.priority].tone}>{PRIORITY_INFO[o.priority].label}</StatusPill> },
    { key: "ordered", header: "Ordered", sortKey: "createdAt", cell: (o) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(o.createdAt, hospital.timezone)}</span> },
    { key: "status", header: "Status", cell: (o) => <StatusPill tone={STATUS_INFO[o.status].tone}>{STATUS_INFO[o.status].label}</StatusPill> },
  ];

  return (
    <DataTable
      caption="Imaging studies"
      columns={columns}
      rows={orders.data?.data}
      rowKey={(o) => o.id}
      rowHref={(o) => `/radiology/orders/${o.id}`}
      loading={orders.isPending}
      busy={orders.isPlaceholderData}
      error={orders.error?.message}
      emptyMessage="No imaging studies for this patient yet."
      sort={list.sort}
      onSortChange={list.setSort}
      actions={(o) =>
        o.viewerUrl ? (
          <a href={o.viewerUrl} target="_blank" rel="noreferrer" className={buttonClass("ghost", "sm")}>
            <ExternalLink size={16} aria-hidden /> Open images
          </a>
        ) : null
      }
      pagination={orders.data && { ...orders.data.meta, onPageChange: list.setPage }}
    />
  );
}
