"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDate, formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useBatches } from "../hooks/use-pharmacy";
import type { BatchesQuery, PharmacyBatchSummary } from "../types";
import { AdjustStockDialog } from "./adjust-stock-dialog";
import { BatchStatus } from "./batch-status";
import { StoreSelect } from "./store-select";

const SHOW: Record<string, Pick<BatchesQuery, "inStock" | "expired" | "expiringDays">> = {
  stock: { inStock: true },
  soon: { expiringDays: 30 },
  expired: { expired: true },
  all: {},
};

// Pharmacy stock by batch, first to expire first. Expired stock is never sold.
export function BatchesPage() {
  const { hospital } = useSessionInfo();
  const canAdjust = usePermission("pharmacy.stock.adjust");
  const [adjusting, setAdjusting] = useState<PharmacyBatchSummary | null>(null);
  const list = useListState({ filters: { show: "stock", store: "" } });
  const batches = useBatches({
    page: list.query.page,
    pageSize: list.query.pageSize,
    search: list.query.search,
    ...SHOW[list.filters.show],
    storeId: list.filters.store || undefined,
  });

  const columns: Column<PharmacyBatchSummary>[] = [
    {
      key: "medicine",
      header: "Medicine",
      cell: (b) => (
        <span>
          {b.medicineName}{" "}
          <span className="font-mono text-caption text-ink-muted">{b.medicineCode}</span>
        </span>
      ),
    },
    {
      key: "batch",
      header: "Batch",
      cell: (b) => <span className="font-mono">{b.batchNumber}</span>,
    },
    {
      key: "expiry",
      header: "Expires",
      cell: (b) => (
        <span className="font-mono whitespace-nowrap">{formatDate(b.expiryDate, "UTC")}</span>
      ),
    },
    { key: "qty", header: "In stock", numeric: true, cell: (b) => b.quantity },
    {
      key: "cost",
      header: "Cost",
      numeric: true,
      cell: (b) => (
        <span className="font-mono">{formatMoney(b.unitCostMinor, hospital.currency)}</span>
      ),
    },
    {
      key: "mrp",
      header: "MRP",
      numeric: true,
      cell: (b) => (
        <span className="font-mono">
          {b.mrpMinor > 0 ? formatMoney(b.mrpMinor, hospital.currency) : "—"}
        </span>
      ),
    },
    { key: "status", header: "Status", cell: (b) => <BatchStatus batch={b} /> },
    {
      key: "actions",
      header: "",
      cell: (b: PharmacyBatchSummary) => (
        <div className="flex justify-end gap-1">
          <Link href={`/pharmacy/batches/${b.id}/label`} className={buttonClass("ghost", "sm")}>
            Print label
          </Link>
          {canAdjust && (
            <Button variant="ghost" size="sm" onClick={() => setAdjusting(b)}>
              Adjust
            </Button>
          )}
        </div>
      ),
    } satisfies Column<PharmacyBatchSummary>,
  ];

  return (
    <>
      <PageHeader
        title="Batches"
        description="Pharmacy stock by batch and expiry. Sales take the first to expire."
      />
      <DataTable
        caption="Batches"
        columns={columns}
        rows={batches.data?.data}
        rowKey={(b) => b.id}
        loading={batches.isPending}
        busy={batches.isPlaceholderData}
        error={batches.error?.message}
        pagination={batches.data && { ...batches.data.meta, onPageChange: list.setPage }}
        emptyMessage={
          list.debouncedSearch || list.filters.show !== "stock"
            ? "No batch matches."
            : "No stock yet. Record a purchase to add batches."
        }
        toolbar={
          <>
            <SearchInput
              label="Search batches"
              placeholder="Medicine or batch number"
              value={list.search}
              onChange={list.setSearch}
            />
            <Select
              aria-label="Which batches"
              className="max-w-56"
              value={list.filters.show}
              onChange={(e) => list.setFilter("show", e.target.value)}
            >
              <option value="stock">In stock</option>
              <option value="soon">Expiring in 30 days</option>
              <option value="expired">Expired</option>
              <option value="all">All batches</option>
            </Select>
            <StoreSelect id="batch-store" label="Which store" className="max-w-56" value={list.filters.store} onChange={(v) => list.setFilter("store", v)} emptyLabel="All stores" />
          </>
        }
      />
      {adjusting && (
        <AdjustStockDialog
          key={adjusting.id}
          batch={adjusting}
          onClose={() => setAdjusting(null)}
        />
      )}
    </>
  );
}
