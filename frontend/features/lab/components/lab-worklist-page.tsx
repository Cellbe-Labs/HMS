"use client";

import { ScanBarcode } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonClass } from "@/shared/components/button";
import { PageHeader } from "@/shared/components/page-header";
import { usePermission } from "@/shared/hooks/use-permission";
import { labApi } from "../api/lab-api";
import { useLabOrders } from "../hooks/use-lab";
import { Select } from "@/shared/components/field";
import { LAB_ORDER_STATUSES, type LabOrderStatus, type LabOutsourceFilter } from "../types";
import { LabOrdersTable } from "./lab-orders-table";

export function LabWorklistPage() {
  const router = useRouter();
  const canCreate = usePermission("lab.orders.create");
  const canManageTests = usePermission("lab.tests.manage");
  const canManagePackages = usePermission("lab.packages.manage");
  const canCollect = usePermission("lab.samples.collect");
  const canEnter = usePermission("lab.results.enter");
  const canVerify = usePermission("lab.results.verify");
  // Without any lab-work permission (the front desk) this is an order-status view, not the technician screen.
  const statusOnly = !canCollect && !canEnter && !canVerify;

  const [page, setPage] = useState(1);
  const [pageSize] = useState(25);
  const [search, setSearch] = useState("");
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<LabOrderStatus | "ALL" | "PENDING">("PENDING");
  const [outsource, setOutsource] = useState<LabOutsourceFilter | "">("");

  const ordersQuery = useLabOrders({
    page,
    pageSize,
    search: search.trim() || undefined,
    // Default: work still to do, oldest first so nothing waits behind newer orders.
    ...(status === "PENDING" ? { pending: true, sort: "createdAt" as const } : {}),
    status: status === "ALL" || status === "PENDING" ? undefined : status,
    outsource: outsource || undefined,
  });

  const handleBarcodeOpen = async () => {
    const q = search.trim();
    if (!q || scanning) return;
    setScanning(true);
    setScanMessage(null);
    try {
      const res = await labApi.listOrders({ page: 1, pageSize: 5, search: q });
      const exact =
        res.data.find((o) => o.orderNumber.toLowerCase() === q.toLowerCase()) ??
        (res.data.length === 1 ? res.data[0] : undefined);
      if (exact) {
        router.push(`/lab/orders/${exact.id}`);
        return;
      }
      if (res.data.length === 0) {
        setScanMessage(`No lab order or sample barcode matched "${q}".`);
      } else {
        setScanMessage(`Multiple orders matched "${q}" — select from the list below.`);
      }
    } catch (err) {
      setScanMessage(err instanceof Error ? err.message : "Could not look up barcode.");
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={statusOnly ? "Lab order status" : "Lab worklist"}
        description={statusOnly ? "Where each lab order is: ordered, in the lab, or ready. Reports are ready once verified." : "Manage orders, sample collection, result entry, and verified reports."}
        actions={
          <div className="flex items-center gap-2">
            {canManageTests && (
              <Link href="/lab/tests" className={buttonClass("secondary", "md")}>
                Test master
              </Link>
            )}
            {canManagePackages && (
              <Link href="/lab/packages" className={buttonClass("secondary", "md")}>
                Packages
              </Link>
            )}
            {canCreate && (
              <Link href="/lab/orders/new" className={buttonClass("primary", "md")}>
                Walk-in order
              </Link>
            )}
          </div>
        }
      />

      {/* Filters bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 rounded-lg border border-border bg-surface p-4">
        <div className="w-full sm:w-96 flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <input
              type="search"
              aria-label={statusOnly ? "Search lab orders" : "Search or scan lab barcode"}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                if (scanMessage) setScanMessage(null);
                setPage(1);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !statusOnly) {
                  e.preventDefault();
                  void handleBarcodeOpen();
                }
              }}
              placeholder={statusOnly ? "Search by patient or order number…" : "Scan barcode (SMP-/LAB-) or search order…"}
              className="w-full rounded-md border border-border bg-surface px-3 py-2 text-body text-ink placeholder:text-ink-muted focus:border-primary focus:outline-none"
            />
            {!statusOnly && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={!search.trim() || scanning}
                onClick={() => void handleBarcodeOpen()}
              >
                <ScanBarcode size={16} aria-hidden /> Open
              </Button>
            )}
          </div>
          {scanMessage && <p className="text-caption text-warning">{scanMessage}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setStatus("PENDING");
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-full text-label font-medium whitespace-nowrap transition-colors ${
              status === "PENDING"
                ? "bg-primary text-on-primary"
                : "bg-surface-sunken text-ink-muted hover:bg-surface-sunken/80"
            }`}
          >
            {statusOnly ? "Open orders" : "To do"}
          </button>
          <button
            type="button"
            onClick={() => {
              setStatus("ALL");
              setPage(1);
            }}
            className={`px-3 py-1.5 rounded-full text-label font-medium whitespace-nowrap transition-colors ${
              status === "ALL"
                ? "bg-primary text-on-primary"
                : "bg-surface-sunken text-ink-muted hover:bg-surface-sunken/80"
            }`}
          >
            All orders
          </button>
          {LAB_ORDER_STATUSES.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatus(st);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-full text-label font-medium whitespace-nowrap transition-colors ${
                status === st
                  ? "bg-primary text-on-primary"
                  : "bg-surface-sunken text-ink-muted hover:bg-surface-sunken/80"
              }`}
            >
              {st === "RESULT_ENTERED"
                ? "Results entered"
                : st === "COLLECTED"
                  ? "Collected"
                  : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
          <label htmlFor="outsource-filter" className="sr-only">
            Outside lab
          </label>
          <Select
            id="outsource-filter"
            className="w-auto"
            value={outsource}
            onChange={(e) => {
              setOutsource(e.target.value as LabOutsourceFilter | "");
              setPage(1);
            }}
          >
            <option value="">Any lab</option>
            <option value="OUTSOURCED">At outside lab</option>
            <option value="OVERDUE">Outside lab overdue</option>
          </Select>
        </div>
      </div>

      <LabOrdersTable
        statusOnly={statusOnly}
        orders={ordersQuery.data?.data}
        loading={ordersQuery.isPending}
        error={ordersQuery.error?.message}
        pagination={{
          page,
          pageSize,
          total: ordersQuery.data?.meta.total ?? 0,
          onPageChange: setPage,
        }}
      />
    </div>
  );
}
