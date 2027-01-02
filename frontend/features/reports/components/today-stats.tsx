"use client";

import { Banknote, BedDouble, ReceiptText, Stethoscope } from "lucide-react";
import Link from "next/link";
import { Alert } from "@/shared/components/alert";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useDashboardSummary } from "../hooks/use-reports";

// Home cards for today's work. Each appears only when the summary carries its number (the API
// leaves it out for roles that may not see it) and opens the page where the numbers come from.
export function TodayStats() {
  const summary = useDashboardSummary();
  const { hospital } = useSessionInfo();
  const data = summary.data;
  const cards = [
    data?.today?.visits !== undefined && { key: "visits", label: "Visits today", icon: Stethoscope, href: "/opd", value: <CountUp value={data.today.visits} />, meta: "OPD visits started" },
    data?.today?.admissions !== undefined && { key: "admissions", label: "Admissions today", icon: BedDouble, href: "/ipd", value: <CountUp value={data.today.admissions} />, meta: "Patients admitted" },
    data?.today?.collectedMinor !== undefined && { key: "collected", label: "Collected today", icon: Banknote, href: "/billing/payments", value: formatMoney(data.today.collectedMinor, hospital.currency), meta: "Payments less refunds" },
    data?.unpaidBills && {
      key: "unpaid",
      label: "Unpaid bills",
      icon: ReceiptText,
      href: "/reports/pending-dues",
      value: <CountUp value={data.unpaidBills.count} />,
      meta: `${formatMoney(data.unpaidBills.dueMinor, hospital.currency)} still to collect`,
    },
  ].filter((c): c is Exclude<typeof c, false | undefined> => Boolean(c));
  if (cards.length === 0) return null;
  return (
    <section aria-label="Today" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((c) => (
        <StatCard key={c.key} label={c.label} icon={c.icon} href={c.href} value={c.value} meta={c.meta} />
      ))}
    </section>
  );
}

// For whoever can read system status: no backup, or the last one is overdue.
export function BackupWarning() {
  const summary = useDashboardSummary();
  const allowed = usePermission("sysadmin.read");
  const backup = summary.data?.backup;
  if (!allowed || !backup || !backup.stale) return null;
  return (
    <Alert tone="warning" title={backup.lastSuccessfulAt ? "The last backup is more than a day old" : "No backup recorded"}>
      <Link href="/sysadmin/backups" className="text-primary hover:underline">Open backups</Link> to record a run, or <Link href="/sysadmin" className="text-primary hover:underline">check System status</Link>.
    </Alert>
  );
}
