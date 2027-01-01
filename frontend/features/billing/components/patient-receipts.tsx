"use client";

import { useListState } from "@/shared/hooks/use-list-state";
import { usePayments } from "../hooks/use-billing";
import { PaymentsTable } from "./payments-table";

// Every receipt of a patient, newest first: deposits and payments taken on any day, and refunds. Each row
// prints its own receipt, so the patient can be given a copy again later.
export function PatientReceipts({ patientId }: { patientId: string }) {
  const list = useListState({ pageSize: 10 });
  const receipts = usePayments({ ...list.query, patientId });
  return (
    <PaymentsTable
      caption="Receipts of this patient"
      payments={receipts.data?.data}
      showBill
      emptyMessage="No money taken yet. Use Record payment to take a deposit."
      loading={receipts.isPending}
      busy={receipts.isPlaceholderData}
      error={receipts.error?.message}
      sort={list.sort}
      onSortChange={list.setSort}
      pagination={receipts.data && { ...receipts.data.meta, onPageChange: list.setPage }}
    />
  );
}
