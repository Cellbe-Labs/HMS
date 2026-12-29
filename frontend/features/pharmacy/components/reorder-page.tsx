"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Dialog } from "@/shared/components/dialog";
import { Field } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { saleErrorOf } from "../api/pharmacy-api";
import { useCreatePurchaseOrder, useReorderSuggestions } from "../hooks/use-procurement";
import type { PharmacyReorderSuggestion } from "../types";
import { SupplierPicker } from "./pickers";

// Medicines at or below their reorder level, counting what is already on order. Ticked lines
// become a draft purchase order to one supplier.
export function ReorderPage() {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const canOrder = usePermission("pharmacy.purchase_orders.manage");
  const list = useListState();
  const suggestions = useReorderSuggestions(list.query);
  const create = useCreatePurchaseOrder();
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [choosing, setChoosing] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [error, setError] = useState<{ title: string; message: string } | null>(null);
  const rows = suggestions.data?.data;
  const chosen = Object.keys(picked);

  const toggle = (r: PharmacyReorderSuggestion) =>
    setPicked((p) => {
      const next = { ...p };
      if (r.medicineId in next) delete next[r.medicineId];
      else next[r.medicineId] = r.suggestedQuantity;
      return next;
    });

  const columns: Column<PharmacyReorderSuggestion>[] = [
    ...(canOrder
      ? [{ key: "pick", header: "Order", cell: (r: PharmacyReorderSuggestion) => <input type="checkbox" aria-label={`Order ${r.name}`} checked={r.medicineId in picked} onChange={() => toggle(r)} /> }]
      : []),
    { key: "name", header: "Medicine", cell: (r) => <span><span className="font-medium">{r.name}</span> <span className="font-mono text-label text-ink-muted">{r.code}</span></span> },
    { key: "hand", header: "On hand", numeric: true, cell: (r) => r.quantityOnHand },
    { key: "order", header: "On order", numeric: true, cell: (r) => r.onOrder },
    { key: "min", header: "Reorder at", numeric: true, cell: (r) => r.reorderLevel },
    { key: "max", header: "Fill up to", numeric: true, cell: (r) => r.maxLevel },
    {
      key: "qty",
      header: "To order",
      numeric: true,
      cell: (r) =>
        r.medicineId in picked ? (
          <input
            aria-label={`Quantity of ${r.name}`}
            inputMode="numeric"
            className="h-8 w-20 rounded-sm border border-border-strong bg-surface px-2 text-right font-mono"
            value={picked[r.medicineId]}
            onChange={(e) => setPicked((p) => ({ ...p, [r.medicineId]: Number(e.target.value.replace(/\D/g, "")) || 0 }))}
          />
        ) : (
          <span className="font-mono">{r.suggestedQuantity}</span>
        ),
    },
    { key: "cost", header: "Last cost", numeric: true, cell: (r) => (r.lastCostMinor == null ? "—" : formatMoney(r.lastCostMinor, hospital.currency)) },
    { key: "lead", header: "Lead time", numeric: true, cell: (r) => (r.leadTimeDays == null ? "—" : `${r.leadTimeDays} d`) },
  ];

  const make = () => {
    setError(null);
    const lines = (rows ?? []).filter((r) => r.medicineId in picked && picked[r.medicineId]! > 0).map((r) => ({ medicineId: r.medicineId, quantity: picked[r.medicineId]!, expectedRateMinor: r.lastCostMinor ?? 0 }));
    create.mutate(
      { supplierId, expectedDate: null, note: "From reorder suggestions", lines },
      { onSuccess: (o) => { toast(`${o.orderNumber} drafted`); router.push(`/pharmacy/purchase-orders/${o.id}`); }, onError: (e) => { setChoosing(false); setError(saleErrorOf(e)); } },
    );
  };

  return (
    <>
      <PageHeader
        title="Reorder"
        description="Medicines running low, counting what is already on order"
        actions={canOrder && <Button disabled={chosen.length === 0} onClick={() => setChoosing(true)}>Make purchase order ({chosen.length})</Button>}
      />
      {error && <Alert tone="critical" title={error.title}>{error.message}</Alert>}
      <DataTable
        caption="Reorder suggestions"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.medicineId}
        loading={suggestions.isPending}
        busy={suggestions.isPlaceholderData}
        error={suggestions.error?.message}
        pagination={suggestions.data && { ...suggestions.data.meta, onPageChange: list.setPage }}
        emptyMessage="Nothing needs ordering. Set a reorder level on a medicine to see it here."
        toolbar={<SearchInput label="Search medicines" placeholder="Name or code" value={list.search} onChange={list.setSearch} />}
      />
      <Dialog open={choosing} onClose={() => setChoosing(false)} title="Order from which supplier?" description="Rates start at the last cost; change them on the draft."
        footer={<><Button variant="secondary" onClick={() => setChoosing(false)}>Cancel</Button><Button disabled={!supplierId || create.isPending} onClick={make}>{create.isPending ? "Saving…" : "Save draft order"}</Button></>}>
        <Field label="Supplier" htmlFor="reorder-supplier" required>
          <SupplierPicker id="reorder-supplier" value={supplierId} onChange={setSupplierId} />
        </Field>
      </Dialog>
    </>
  );
}
