"use client";

import { DataTable, type Column } from "@/shared/components/data-table";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useBloodRequests } from "../hooks/use-bloodbank";
import { COMPONENT_LABELS, GROUP_LABELS, REQUEST_STATUS, URGENCY, type BloodComponent, type BloodRequest } from "../types";

// Read-only list of a patient's blood requests on the patient record: what was asked for, the bags
// issued and any transfusion reaction. Open a request in the blood bank to act on it.
export function PatientBloodTab({ patientId }: { patientId: string }) {
  const { hospital } = useSessionInfo();
  const list = useListState({ sort: { key: "createdAt", direction: "desc" } });
  const requests = useBloodRequests({ ...list.query, patientId });

  const columns: Column<BloodRequest>[] = [
    { key: "number", header: "Request", sortKey: "requestNumber", cell: (r) => <span className="font-mono">{r.requestNumber}</span> },
    {
      key: "what",
      header: "Asked for",
      cell: (r) => (
        <span>
          <span className="font-mono font-semibold">{GROUP_LABELS[r.bloodGroup]}</span> {COMPONENT_LABELS[r.component as BloodComponent]}
        </span>
      ),
    },
    {
      key: "bags",
      header: "Bags issued",
      cell: (r) => (
        <span className="flex flex-col">
          <span>
            {r.unitsIssued} of {r.unitsRequested}
          </span>
          {r.issuedUnits.length > 0 && <span className="font-mono text-caption text-ink-muted">{r.issuedUnits.map((u) => u.bagNumber).join(", ")}</span>}
        </span>
      ),
    },
    { key: "urgency", header: "Urgency", sortKey: "urgency", cell: (r) => <StatusPill tone={URGENCY[r.urgency].tone}>{URGENCY[r.urgency].label}</StatusPill> },
    { key: "created", header: "Asked at", sortKey: "createdAt", cell: (r) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(r.createdAt, hospital.timezone)}</span> },
    {
      key: "status",
      header: "Status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <StatusPill tone={REQUEST_STATUS[r.status].tone}>{REQUEST_STATUS[r.status].label}</StatusPill>
          {r.reactions.length > 0 && <StatusPill tone="critical">{r.reactions.length === 1 ? "1 reaction" : `${r.reactions.length} reactions`}</StatusPill>}
        </span>
      ),
    },
  ];

  return (
    <DataTable
      caption="Blood requests"
      columns={columns}
      rows={requests.data?.data}
      rowKey={(r) => r.id}
      rowHref={(r) => `/bloodbank/requests/${r.id}`}
      loading={requests.isPending}
      busy={requests.isPlaceholderData}
      error={requests.error?.message}
      emptyMessage="No blood requests for this patient yet."
      sort={list.sort}
      onSortChange={list.setSort}
      pagination={requests.data && { ...requests.data.meta, onPageChange: list.setPage }}
    />
  );
}
