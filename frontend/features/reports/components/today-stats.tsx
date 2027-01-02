"use client";

import { Banknote, BedDouble, ReceiptText, Siren, Stethoscope, type LucideIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Alert } from "@/shared/components/alert";
import { CountUp } from "@/shared/components/count-up";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatMoney } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useDashboardSummary } from "../hooks/use-reports";

// One labelled group of cards, left out when the role has none of them.
function Group({ title, help, cards, extra }: { title: string; help: string; cards: Stat[]; extra?: ReactNode }) {
  if (cards.length === 0 && !extra) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div>
        <h2 className="text-section-title">{title}</h2>
        <p className="text-label text-ink-muted">{help}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(({ key, ...card }) => (
          <StatCard key={key} {...card} />
        ))}
        {extra}
      </div>
    </section>
  );
}

type Stat = { key: string; label: string; icon: LucideIcon; href: string; value: ReactNode; meta: string };
const present = (cards: (Stat | false | undefined)[]) => cards.filter((c): c is Stat => Boolean(c));
const people = (n: number) => `${n} patient${n === 1 ? "" : "s"}`;

// Home cards: what is waiting on someone now, then what has happened today. Each appears only when
// the summary carries its number (the API leaves it out for other roles) and opens its list.
export function TodayStats({ extra }: { extra?: ReactNode }) {
  const summary = useDashboardSummary();
  const { hospital } = useSessionInfo();
  const data = summary.data;
  const money = (minor: number) => formatMoney(minor, hospital.currency);
  const waiting = present([
    data?.emergency && {
      key: "emergency",
      label: "Waiting in Emergency",
      icon: Siren,
      href: "/emergency",
      value: <CountUp value={data.emergency.waiting} />,
      meta: data.emergency.overdue > 0 ? `${people(data.emergency.overdue)} waiting too long` : "Nobody past their waiting time",
    },
    data?.toCollect && {
      key: "collect",
      label: "To collect",
      icon: ReceiptText,
      href: "/billing",
      value: money(data.toCollect.dueMinor),
      meta: `Unpaid bills of ${people(data.toCollect.patients)}`,
    },
    data?.admittedNow !== undefined && { key: "admitted", label: "Admitted now", icon: BedDouble, href: "/ipd", value: <CountUp value={data.admittedNow} />, meta: "Patients in a bed" },
  ]);
  const today = present([
    data?.today?.visits !== undefined && { key: "visits", label: "OPD visits", icon: Stethoscope, href: "/opd", value: <CountUp value={data.today.visits} />, meta: "Consultations started today" },
    data?.today?.admissions !== undefined && { key: "admissions", label: "New admissions", icon: BedDouble, href: "/ipd", value: <CountUp value={data.today.admissions} />, meta: "Patients admitted today" },
    data?.today?.collectedMinor !== undefined && { key: "collected", label: "Money received", icon: Banknote, href: "/billing/payments", value: money(data.today.collectedMinor), meta: "Today, less refunds" },
  ]);
  return (
    <>
      <Group title="Waiting on you" help="Open a card to see the list behind it." cards={waiting} extra={extra} />
      <Group title="Today" help="Since midnight." cards={today} />
    </>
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
