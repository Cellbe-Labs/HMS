"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { StatCard } from "@/shared/components/stat-card";
import { StatusPill } from "@/shared/components/status-pill";
import { Tabs } from "@/shared/components/tabs";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { useTabParam } from "@/shared/hooks/use-tab-param";
import { formatMoney, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useApprovals, useCollections, useToCollect } from "../hooks/use-billing";
import { BILL_ITEM_CATEGORY_LABELS, type ToCollectBill, type ToCollectRow } from "../types";
import { BillsList } from "./bills-page";
import { ReceiptsPage } from "./receipts-page";

const TABS = ["collect", "bills", "payments"] as const;
type Tab = (typeof TABS)[number];
const noSubscribe = () => () => {};

const whatFor = (bills: ToCollectBill[]) =>
  [...new Set(bills.flatMap((b) => b.categories.map((c) => BILL_ITEM_CATEGORY_LABELS[c as keyof typeof BILL_ITEM_CATEGORY_LABELS] ?? "Other")))].join(", ");

// A bill that can be paid now. A stay still running is not one: it is paid at discharge.
const payable = (row: ToCollectRow) => row.bills.filter((b) => !b.running);
const stayOf = (row: ToCollectRow) => row.bills.find((b) => b.running);

function columnsFor(currency: string): Column<ToCollectRow>[] {
  return [
    {
      key: "patient",
      header: "Patient",
      cell: (row) => (
        <span className="flex flex-col">
          <span className="font-semibold">{row.patient.fullName}</span>
          <span className="font-mono text-caption text-ink-muted">{row.patient.mrn}</span>
        </span>
      ),
    },
    {
      key: "for",
      header: "To pay for",
      cell: (row) => {
        const bills = payable(row);
        if (bills.length === 0) return <span className="text-ink-muted">Nothing yet</span>;
        return (
          <span className="flex flex-col">
            <span>{whatFor(bills) || "Nothing added yet"}</span>
            {bills.length > 1 && <span className="text-caption text-ink-muted">{bills.length} bills</span>}
          </span>
        );
      },
    },
    {
      key: "now",
      header: "Pay now",
      numeric: true,
      cell: (row) => (payable(row).length > 0 ? <span className="font-mono text-section-title">{formatMoney(row.dueMinor, currency)}</span> : <span className="text-ink-muted">-</span>),
    },
    {
      key: "stay",
      header: "Hospital stay",
      cell: (row) => {
        const stay = stayOf(row);
        if (!stay) return <span className="text-ink-muted">-</span>;
        return (
          <span className="flex flex-col items-start gap-0.5">
            <StatusPill tone="info">Admitted</StatusPill>
            <span className="text-caption text-ink-muted">
              <span className="font-mono">{formatMoney(stay.dueMinor, currency)}</span> so far, paid at discharge
            </span>
            <Link href={`/billing/${stay.id}`} className="text-label text-primary hover:underline">
              View stay bill
            </Link>
          </span>
        );
      },
    },
    {
      key: "action",
      header: <span className="sr-only">Action</span>,
      cell: (row) => (
        <span className="flex flex-col items-end gap-1">
          {payable(row).map((b, i) => (
            <Link key={b.id} href={`/billing/${b.id}`} className={buttonClass("secondary", "sm")}>
              {payable(row).length > 1 ? `Open bill ${i + 1}` : "Open bill"}
            </Link>
          ))}
        </span>
      ),
    },
  ];
}

function ApprovalsCard() {
  const approvals = useApprovals();
  const waiting = approvals.data ? approvals.data.refunds.length + approvals.data.discounts.length : 0;
  return <StatCard label="Waiting for approval" loading={approvals.isPending} value={waiting} meta="Refunds and discounts" href="/billing/approvals" />;
}

function CollectedCard({ currency, timezone }: { currency: string; timezone: string }) {
  const today = useSyncExternalStore(noSubscribe, () => todayIn(timezone), () => "");
  const day = useCollections(today);
  return <StatCard label="Collected today" loading={day.isPending} value={formatMoney(day.data?.netMinor ?? 0, currency)} meta="Payments and deposits, less refunds" href="/billing/payments" />;
}

// The billing desk's one screen: who has to pay, every bill, and the money received.
export function BillingHome() {
  const { hospital } = useSessionInfo();
  const canMake = usePermission("billing.bills.create");
  const canApproveRefunds = usePermission("billing.refunds.approve");
  const canApproveDiscounts = usePermission("billing.discount.approve");
  // The whole hospital's day of money is for those who see reports or keep the accounts.
  const reports = usePermission("reports.read");
  const accounts = usePermission("accounts.post");
  const [tab, setTab] = useTabParam<Tab>("collect", TABS);
  const list = useListState({ pageSize: 20 });
  const due = useToCollect({ page: list.page, pageSize: 20, search: list.debouncedSearch || undefined });

  return (
    <>
      <PageHeader
        title="Billing"
        description="Take money, find a bill, see what was received"
        actions={
          canMake && (
            <Link href="/billing/new" className={buttonClass("primary")}>
              <Plus size={18} aria-hidden /> New bill
            </Link>
          )
        }
      />
      <section aria-label="Today" className="grid gap-4 sm:grid-cols-3">
        <StatCard label="To collect" loading={due.isPending} value={formatMoney(due.data?.summary.dueMinor ?? 0, hospital.currency)} meta="Without running stays" />
        {(reports || accounts) && <CollectedCard currency={hospital.currency} timezone={hospital.timezone} />}
        {(canApproveRefunds || canApproveDiscounts) && <ApprovalsCard />}
      </section>
      <Tabs<Tab>
        label="Billing"
        active={tab}
        onChange={setTab}
        tabs={[
          {
            key: "collect",
            label: "To collect",
            content: (
              <DataTable
                caption="To collect"
                columns={columnsFor(hospital.currency)}
                rows={due.data?.data}
                rowKey={(row) => row.patient.id}
                loading={due.isPending}
                busy={due.isPlaceholderData}
                error={due.error?.message}
                pagination={due.data && { ...due.data.meta, onPageChange: list.setPage }}
                emptyMessage={list.debouncedSearch ? "Nothing to collect from anyone matching this." : "Nothing to collect. Every bill is paid."}
                toolbar={<SearchInput label="Search who has to pay" placeholder="Name, MRN, phone or bill number" value={list.search} onChange={list.setSearch} />}
              />
            ),
          },
          { key: "bills", label: "All bills", content: <BillsList /> },
          { key: "payments", label: "Payments", content: <ReceiptsPage embedded /> },
        ]}
      />
    </>
  );
}
