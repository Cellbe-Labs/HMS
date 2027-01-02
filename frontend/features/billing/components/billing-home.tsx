"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Alert } from "@/shared/components/alert";
import { buttonClass } from "@/shared/components/button";
import { PageHeader } from "@/shared/components/page-header";
import { Pagination } from "@/shared/components/pagination";
import { SearchInput } from "@/shared/components/search-input";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatCard } from "@/shared/components/stat-card";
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
  [...new Set(bills.flatMap((b) => b.categories.map((c) => BILL_ITEM_CATEGORY_LABELS[c as keyof typeof BILL_ITEM_CATEGORY_LABELS] ?? "Other")))].join(", ") || "Nothing added yet";

// One patient who still has money to pay.
function PatientRow({ row, currency }: { row: ToCollectRow; currency: string }) {
  const stay = row.bills.find((b) => b.running);
  const others = row.bills.filter((b) => !b.running);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="flex min-w-48 flex-1 flex-col">
        <span className="font-semibold">{row.patient.fullName}</span>
        <span className="font-mono text-caption text-ink-muted">{row.patient.mrn}</span>
      </span>
      <span className="flex min-w-56 flex-2 flex-col text-label">
        <span>{whatFor(row.bills)}</span>
        <span className="text-ink-muted">
          {[others.length > 0 && `${others.length} bill${others.length === 1 ? "" : "s"}`, stay && "Admitted, bill still running"].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="flex w-40 flex-col items-end">
        {(others.length > 0 || !stay) && <span className="font-mono text-section-title">{formatMoney(row.dueMinor, currency)}</span>}
        {stay && <span className="text-caption text-ink-muted">Stay so far {formatMoney(stay.dueMinor, currency)}</span>}
      </span>
      <span className="flex flex-wrap justify-end gap-2">
        {row.bills.map((b) => (
          <Link key={b.id} href={`/billing/${b.id}`} className={buttonClass("secondary", "sm")}>
            {b.running ? "Open stay bill" : row.bills.length > 1 ? `Open ${b.billNumber ?? "draft"}` : "Open bill"}
          </Link>
        ))}
      </span>
    </li>
  );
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
              <div className="flex flex-col gap-3">
                <SearchInput label="Search who has to pay" placeholder="Name, MRN, phone or bill number" value={list.search} onChange={list.setSearch} />
                {due.isPending ? (
                  <SkeletonList rows={4} label="Finding unpaid bills" />
                ) : due.isError ? (
                  <Alert tone="critical" title="Could not load who has to pay">
                    {due.error.message}
                  </Alert>
                ) : due.data.data.length === 0 ? (
                  <p className="rounded-md border border-border bg-surface px-4 py-8 text-center text-ink-muted">
                    {list.debouncedSearch ? "Nothing to collect from anyone matching this." : "Nothing to collect. Every bill is paid."}
                  </p>
                ) : (
                  <>
                    <ul aria-label="To collect" className="divide-y divide-border rounded-md border border-border bg-surface">
                      {due.data.data.map((row) => (
                        <PatientRow key={row.patient.id} row={row} currency={hospital.currency} />
                      ))}
                    </ul>
                    {due.data.meta.total > due.data.meta.pageSize && <Pagination {...due.data.meta} onPageChange={list.setPage} />}
                  </>
                )}
              </div>
            ),
          },
          { key: "bills", label: "All bills", content: <BillsList /> },
          { key: "payments", label: "Payments", content: <ReceiptsPage embedded /> },
        ]}
      />
    </>
  );
}
