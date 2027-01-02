"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Combobox, type ComboboxOption } from "@/shared/components/combobox";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input, Select, Textarea } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatusPill } from "@/shared/components/status-pill";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useBatches } from "../hooks/use-pharmacy";
import { useCreateRecall, useHoldBatch, useRecalls } from "../hooks/use-stock-control";
import { RECALL_SOURCE_LABEL, type PharmacyRecallSummary, type RecallSource } from "../stock-control-types";

// A searchable list of batches in stock, for holding or recalling one.
function BatchPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const batches = useBatches({ page: 1, pageSize: 20, search: term || undefined, inStock: true });
  const options: ComboboxOption[] = (batches.data?.data ?? []).map((b) => ({
    value: b.id,
    label: `${b.medicineName} · batch ${b.batchNumber}`,
    caption: `${b.quantity} in stock · expires ${formatDate(b.expiryDate, "UTC")}${b.status !== "ACTIVE" ? ` · ${b.status === "RECALLED" ? "recalled" : "on hold"}` : ""}`,
  }));
  return (
    <Combobox id="rc-batch" value={value} onChange={onChange} options={options} loading={batches.isPending} error={batches.error?.message} onSearchChange={setSearch} placeholder="Type a medicine name or batch number" emptyMessage="No batch matches." />
  );
}

// Recalls: each one marks a batch RECALLED and records where it went. A batch can also be put on hold first.
export function RecallsPage() {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const [mode, setMode] = useState<"recall" | "hold" | null>(null);
  const list = useListState();
  const recalls = useRecalls(list.query);
  const create = useCreateRecall();
  const hold = useHoldBatch();
  const canManage = usePermission("pharmacy.recall.manage");
  const [batchId, setBatchId] = useState("");
  const [source, setSource] = useState<RecallSource>("MANUFACTURER");
  const [reason, setReason] = useState("");
  const [supplier, setSupplier] = useState("");
  const [notice, setNotice] = useState("");
  const [recallDate, setRecallDate] = useState(() => todayIn(hospital.timezone));
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setMode(null);
    setBatchId("");
    setReason("");
    setError(null);
  };
  const submit = () => {
    setError(null);
    if (!batchId || !reason.trim()) return setError("Choose a batch and give the reason.");
    if (mode === "recall" && !recallDate) return setError("Enter the recall date.");
    const fail = (e: Error) => setError(e.message);
    if (mode === "hold") {
      hold.mutate({ id: batchId, reason: reason.trim() }, { onSuccess: () => (toast("Batch put on hold"), close()), onError: fail });
      return;
    }
    create.mutate(
      { batchId, source, reason: reason.trim(), recallDate, supplierName: supplier.trim() || null, noticeText: notice.trim() || null },
      { onSuccess: (r) => (toast(`${r.recallNumber} recorded`), close(), router.push(`/pharmacy/recalls/${r.id}`)), onError: fail },
    );
  };

  const columns: Column<PharmacyRecallSummary>[] = [
    { key: "no", header: "Recall no.", cell: (r) => <span className="font-mono font-medium">{r.recallNumber}</span> },
    { key: "medicine", header: "Medicine", cell: (r) => r.medicineName },
    { key: "batch", header: "Batch", cell: (r) => <span className="font-mono">{r.batchNumber}</span> },
    { key: "source", header: "Source", cell: (r) => RECALL_SOURCE_LABEL[r.source] },
    { key: "date", header: "Recalled on", cell: (r) => <span className="font-mono">{formatDate(r.recallDate, "UTC")}</span> },
    { key: "qty", header: "In stock then", numeric: true, cell: (r) => r.quantityAtRecall },
    { key: "status", header: "Status", cell: () => <StatusPill tone="critical">Recalled</StatusPill> },
  ];

  return (
    <>
      <PageHeader
        title="Batch recalls"
        description="Held and recalled batches are never sold or dispensed. Open a recall to see where the batch went."
        actions={
          canManage && (
            <>
              <Button variant="secondary" onClick={() => setMode("hold")}>
                Put batch on hold
              </Button>
              <Button onClick={() => setMode("recall")}>Recall batch</Button>
            </>
          )
        }
      />
      <DataTable
        caption="Recalls"
        columns={columns}
        rows={recalls.data?.data}
        rowKey={(r) => r.id}
        rowHref={(r) => `/pharmacy/recalls/${r.id}`}
        loading={recalls.isPending}
        busy={recalls.isPlaceholderData}
        error={recalls.error?.message}
        pagination={recalls.data && { ...recalls.data.meta, onPageChange: list.setPage }}
        emptyMessage="No batch has been recalled."
        toolbar={<SearchInput label="Search recalls" placeholder="Recall number, medicine or batch" value={list.search} onChange={list.setSearch} />}
      />
      <Dialog
        open={mode !== null}
        onClose={close}
        title={mode === "hold" ? "Put a batch on hold" : "Recall a batch"}
        description={mode === "hold" ? "A held batch cannot be sold until you release it." : "A recalled batch can never be sold or dispensed again."}
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button variant={mode === "hold" ? "primary" : "danger"} disabled={create.isPending || hold.isPending} onClick={submit}>
              {mode === "hold" ? "Put batch on hold" : "Recall batch"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          {error && (
            <Alert tone="critical" title="Not saved">
              {error}
            </Alert>
          )}
          <Field label="Batch" htmlFor="rc-batch" required>
            <BatchPicker value={batchId} onChange={setBatchId} />
          </Field>
          {mode === "recall" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who called the recall" htmlFor="rc-source" required>
                <Select id="rc-source" value={source} onChange={(e) => setSource(e.target.value as RecallSource)}>
                  <option value="MANUFACTURER">Manufacturer</option>
                  <option value="REGULATOR">Regulator</option>
                  <option value="INTERNAL">Internal (our own finding)</option>
                </Select>
              </Field>
              <Field label="Recall date" htmlFor="rc-date" required>
                <Input id="rc-date" type="date" value={recallDate} onChange={(e) => setRecallDate(e.target.value)} />
              </Field>
              <Field label="Supplier (optional)" htmlFor="rc-supplier">
                <Input id="rc-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} />
              </Field>
            </div>
          )}
          <Field label="Reason" htmlFor="rc-reason" required>
            <Input id="rc-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {mode === "recall" && (
            <Field label="Supplier notice text (optional)" htmlFor="rc-notice" hint="Printed on the notice to the supplier.">
              <Textarea id="rc-notice" rows={3} value={notice} onChange={(e) => setNotice(e.target.value)} />
            </Field>
          )}
          <Link href="/pharmacy/near-expiry" className="text-label text-primary underline">
            Looking for expiring stock? Open near-expiry stock
          </Link>
        </div>
      </Dialog>
    </>
  );
}
