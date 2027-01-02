"use client";

import { useState } from "react";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { Tabs } from "@/shared/components/tabs";
import { usePrescriptions } from "../hooks/use-pharmacy";
import { useWorklistSummary } from "../hooks/use-safety";
import { PendingItemsPanel } from "./pending-items-panel";
import { PRESCRIPTION_STATUS_INFO, type PharmacyPrescriptionSummary } from "../types";
import { DispenseFormDialog } from "./dispense-form-dialog";
import { useTabParam } from "@/shared/hooks/use-tab-param";

// Prescriptions from completed OPD visits, waiting at the pharmacy counter.
export function DispenseWorklistPage() {
  const { hospital } = useSessionInfo();
  const list = useListState();
  const prescriptions = usePrescriptions(list.query);
  // Polled: a prescription finished in a consulting room shows up here without a reload.
  const summary = useWorklistSummary();
  const [tab, setTab] = useTabParam<"prescriptions" | "balances">("prescriptions", ["prescriptions",  "balances"]);
  const waiting = summary.data?.waitingPrescriptions ?? 0;
  const balances = summary.data?.openBalances ?? 0;
  const [visitId, setVisitId] = useState<string | null>(null);
  const [refill, setRefill] = useState(false);
  // Opened from "View medicines" on a dispensed prescription: read only.
  const [viewing, setViewing] = useState(false);

  const columns: Column<PharmacyPrescriptionSummary>[] = [
    { key: "patient", header: "Patient", cell: (p) => p.patientName },
    { key: "doctor", header: "Doctor", cell: (p) => p.doctorName },
    { key: "at", header: "Seen", cell: (p) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(p.completedAt, hospital.timezone)}</span> },
    { key: "items", header: "Medicines", numeric: true, cell: (p) => p.itemCount },
    {
      key: "status",
      header: "Status",
      cell: (p) => <StatusPill tone={PRESCRIPTION_STATUS_INFO[p.status].tone}>{PRESCRIPTION_STATUS_INFO[p.status].label}</StatusPill>,
    },
  ];

  const prescriptionsTable = (
    <>
      <DataTable
        caption="Prescriptions to dispense"
        columns={columns}
        rows={prescriptions.data?.data}
        rowKey={(p) => p.visitId}
        loading={prescriptions.isPending}
        busy={prescriptions.isPlaceholderData}
        error={prescriptions.error?.message}
        pagination={prescriptions.data && { ...prescriptions.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No prescription matches." : "No prescriptions waiting."}
        toolbar={<SearchInput label="Search prescriptions" placeholder="Patient, MRN or visit number" value={list.search} onChange={list.setSearch} />}
        actions={(p) => (
          <span className="flex gap-1">
            <Button size="sm" variant={p.status === "DISPENSED" ? "ghost" : "secondary"} onClick={() => { setRefill(false); setViewing(p.status === "DISPENSED"); setVisitId(p.visitId); }}>
              {p.status === "DISPENSED" ? "View medicines" : "Dispense medicines"}
            </Button>
            {p.status === "DISPENSED" && (
              <Button size="sm" variant="secondary" onClick={() => { setRefill(true); setViewing(false); setVisitId(p.visitId); }}>
                Refill
              </Button>
            )}
          </span>
        )}
      />
      <DispenseFormDialog visitId={visitId} refill={refill} viewOnly={viewing} onClose={() => setVisitId(null)} />
    </>
  );

  return (
    <>
      <PageHeader title="Dispense" description="Prescriptions from completed OPD visits, waiting for medicines" actions={waiting > 0 && <StatusPill tone="primary">{waiting} waiting</StatusPill>} />
      <Tabs
        label="Dispense"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "prescriptions", label: waiting > 0 ? `Prescriptions (${waiting})` : "Prescriptions", content: prescriptionsTable },
          { key: "balances", label: balances > 0 ? `Balances to give (${balances})` : "Balances to give", content: <PendingItemsPanel /> },
        ]}
      />
    </>
  );
}
