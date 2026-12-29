"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { useListState } from "@/shared/hooks/use-list-state";
import { SearchInput } from "@/shared/components/search-input";
import { formatDateTime } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useClosePendingItem, usePendingItems } from "../hooks/use-safety";
import { closePendingSchema } from "../schemas/safety-schemas";
import type { PharmacyPendingItem } from "../safety-types";

function CloseDialog({ item, onClose }: { item: PharmacyPendingItem; onClose: () => void }) {
  const close = useClosePendingItem();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<{ reason: string }>({ resolver: zodResolver(closePendingSchema), defaultValues: { reason: "" } });
  const onSubmit = handleSubmit((v) =>
    close.mutate(
      { id: item.id, body: { version: item.version, reason: v.reason } },
      {
        onSuccess: () => {
          toast("Balance closed");
          onClose();
        },
        onError: (e) => setError(e.message),
      },
    ),
  );
  return (
    <Dialog
      open
      onClose={onClose}
      title="Close this balance"
      description={`${item.balanceQuantity} of ${item.medicineName} for ${item.patientName} will not be given.`}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="close-pending" disabled={close.isPending}>
            Close balance
          </Button>
        </>
      }
    >
      <form id="close-pending" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        {error && (
          <Alert tone="critical" title="Not closed">
            {error}
          </Alert>
        )}
        <Field label="Reason" htmlFor="pending-reason" required error={errors.reason?.message}>
          <Input id="pending-reason" invalid={!!errors.reason} placeholder="e.g. Patient bought it elsewhere" {...register("reason")} />
        </Field>
      </form>
    </Dialog>
  );
}

// Prescription lines that were only part-filled: what is still owed to the patient.
export function PendingItemsPanel() {
  const { hospital } = useSessionInfo();
  const list = useListState();
  const items = usePendingItems(list.query);
  const [closing, setClosing] = useState<PharmacyPendingItem | null>(null);
  const columns: Column<PharmacyPendingItem>[] = [
    { key: "patient", header: "Patient", cell: (r) => r.patientName },
    { key: "medicine", header: "Medicine", cell: (r) => r.medicineName },
    { key: "given", header: "Given", numeric: true, cell: (r) => `${r.dispensedQuantity} of ${r.prescribedQuantity}` },
    { key: "balance", header: "Still to give", numeric: true, cell: (r) => <span className="font-semibold">{r.balanceQuantity}</span> },
    { key: "since", header: "Since", cell: (r) => <span className="font-mono text-label whitespace-nowrap">{formatDateTime(r.createdAt, hospital.timezone)}</span> },
  ];
  return (
    <>
      <DataTable
        caption="Balances still to give"
        columns={columns}
        rows={items.data?.data}
        rowKey={(r) => r.id}
        loading={items.isPending}
        busy={items.isPlaceholderData}
        error={items.error?.message}
        pagination={items.data && { ...items.data.meta, onPageChange: list.setPage }}
        emptyMessage="No balances waiting."
        toolbar={<SearchInput label="Search balances" placeholder="Medicine name" value={list.search} onChange={list.setSearch} />}
        actions={(r) => (
          <Button variant="ghost" size="sm" onClick={() => setClosing(r)}>
            Close balance
          </Button>
        )}
      />
      {closing && <CloseDialog item={closing} onClose={() => setClosing(null)} />}
    </>
  );
}
