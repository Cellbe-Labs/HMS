"use client";

import { AlertTriangle, BedDouble, BadgeCheck, CalendarPlus, ConciergeBell, ListOrdered, PhoneCall, UserPlus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { DoctorsTodayList, useAppointments, useAppointmentSummary } from "@/features/appointments";
import { FindPatientButton } from "@/features/patients";
import { buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { PageHeader } from "@/shared/components/page-header";
import { SkeletonList } from "@/shared/components/skeleton";
import { StatCard } from "@/shared/components/stat-card";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";

const noSubscribe = () => () => {};

const ACTIONS: { href: string; label: string; permission: string; icon: LucideIcon; primary?: boolean }[] = [
  { href: "/patients/new", label: "Register patient", permission: "patients.create", icon: UserPlus, primary: true },
  { href: "/appointments/new", label: "Book visit", permission: "appointments.book", icon: CalendarPlus },
  { href: "/appointments", label: "Today's queue", permission: "appointments.read", icon: ListOrdered },
  { href: "/ipd/admit", label: "Admit patient", permission: "ipd.admit", icon: BedDouble },
  { href: "/frontdesk/visitors", label: "Visitor pass", permission: "frontdesk.visitors.manage", icon: BadgeCheck },
  { href: "/frontdesk/enquiry", label: "Enquiry desk", permission: "frontdesk.enquiry.read", icon: ConciergeBell },
  { href: "/crm", label: "Log enquiry", permission: "crm.enquiries.manage", icon: PhoneCall },
];

function QuickAction({ action }: { action: (typeof ACTIONS)[number] }) {
  const allowed = usePermission(action.permission);
  if (!allowed) return null;
  const Icon = action.icon;
  return (
    <Link href={action.href} className={buttonClass(action.primary ? "primary" : "secondary")}>
      <Icon size={18} aria-hidden /> {action.label}
    </Link>
  );
}

// Reception's starting page: today's counts, what needs doing now, and the jobs done most.
export function FrontdeskHomePage() {
  const { hospital } = useSessionInfo();
  const canRead = usePermission("appointments.read");
  const canFindPatient = usePermission("patients.read");
  const today = useSyncExternalStore(noSubscribe, () => todayIn(hospital.timezone), () => "");
  const enabled = canRead && today !== "";
  const counts = useAppointmentSummary({ date: today }, { live: true, enabled });
  // The "needs action" list shows the first few only; the count above is the real number.
  const all = useAppointments({ page: 1, pageSize: 8, date: today, status: "BOOKED", sort: "tokenNumber" }, { live: true, enabled });
  const waiting = all.data?.data ?? [];

  return (
    <>
      <PageHeader title="Front desk" description={today ? `${formatDay(today)}. Counts refresh every 30 seconds.` : undefined} />
      <section aria-label="Quick actions" className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <QuickAction key={a.href} action={a} />
        ))}
        {canFindPatient && <FindPatientButton />}
      </section>
      {canRead && (
        <>
          <section aria-label="Today's appointments" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard label="Still to come" loading={counts.isPending} value={counts.data?.booked ?? 0} meta="Booked, not checked in" />
            <StatCard label="Waiting" loading={counts.isPending} value={counts.data?.checkedIn ?? 0} meta="Checked in, not yet called" />
            <StatCard label="With doctor" loading={counts.isPending} value={counts.data?.inConsultation ?? 0} meta="In consultation now" />
            <StatCard label="Seen" loading={counts.isPending} value={counts.data?.completed ?? 0} meta="Visit completed" />
            <StatCard label="Did not come" loading={counts.isPending} value={counts.data?.noShow ?? 0} meta="Marked no-show" />
          </section>
          {today && <DoctorsTodayList date={today} />}
          <Card title="Needs action" description="Booked today and not yet checked in">
            {all.isError ? (
              <p className="text-ink-muted">Appointments could not load. {all.error.message}</p>
            ) : all.isPending ? (
              <SkeletonList rows={3} label="Checking today's bookings" />
            ) : waiting.length === 0 ? (
              <p className="text-ink-muted">Everyone booked today has checked in.</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {waiting.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="flex items-center gap-2">
                      <AlertTriangle size={16} aria-hidden className="text-ink-muted" />
                      <span className="font-mono">Token {a.tokenNumber}</span>
                      <span className="font-medium">{a.patient.fullName}</span>
                      <span className="text-ink-muted">with {a.doctor.name}</span>
                    </span>
                    <span className="font-mono text-ink-muted">{a.time ?? "Walk-in"}</span>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <Link href="/appointments" className={buttonClass("secondary", "sm")}>
                Open today&apos;s queue
              </Link>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
