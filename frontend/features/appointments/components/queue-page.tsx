"use client";

import { CalendarPlus, Megaphone, MonitorPlay } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useOwnDoctor } from "@/features/staff";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Combobox } from "@/shared/components/combobox";
import { Field, Select } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { PageHeader } from "@/shared/components/page-header";
import { StatCard } from "@/shared/components/stat-card";
import { useListState } from "@/shared/hooks/use-list-state";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useAppointments, useAppointmentSummary, useCallNext, useDoctorDays } from "../hooks/use-appointments";
import { APPOINTMENT_STATUS, APPOINTMENT_STATUSES, type AppointmentStatus } from "../types";
import { AppointmentsTable } from "./appointments-table";
import { DOCTOR_PRESENCE } from "./doctor-presence-pill";
import { DoctorsTodayList } from "./doctors-today";
import { MyOpdCard } from "./opd-session-controls";
import { OPD_SESSION } from "./opd-session-pill";

// The filter value for "All doctors": an empty value means "not chosen yet", which a doctor reads as "mine".
const ALL_DOCTORS = "all";

const noSubscribe = () => () => {};
const dayFromUrl = () => new URLSearchParams(window.location.search).get("date") ?? "";

// The day's appointments and walk-ins in token order, for the front desk and the doctors. Today
// refreshes itself so everyone sees the same queue.
export function QueuePage() {
  const { hospital } = useSessionInfo();
  const canBook = usePermission("appointments.book");
  const canConsult = usePermission("appointments.consult");
  const canDisplay = usePermission("appointments.queue.display");
  const callNext = useCallNext();
  // Today and ?date= are only known in the browser (Cache Components keep render free of them).
  const today = useSyncExternalStore(
    noSubscribe,
    () => todayIn(hospital.timezone),
    () => "",
  );
  const linked = useSyncExternalStore(noSubscribe, dayFromUrl, () => "");
  const queue = useListState({ pageSize: 50, filters: { date: "", doctorId: "", status: "" } });
  const { status } = queue.filters;
  // A doctor's login opens on their own queue; they pick "All doctors" or a colleague to see more.
  // The front desk (which can book) keeps seeing everyone.
  const own = useOwnDoctor(canConsult && !canBook);
  const chosen = queue.filters.doctorId || own.doctorId || "";
  const doctorId = chosen === ALL_DOCTORS ? "" : chosen;
  const date = queue.filters.date || linked || today;
  const isToday = date === today;
  const doctors = useDoctorDays(date, undefined, { live: isToday });
  const canRunOwn = usePermission("appointments.session.run");
  const list = useAppointments(
    { page: queue.page, pageSize: 50, date, doctorId: doctorId || undefined, status: (status || undefined) as AppointmentStatus | undefined },
    { live: isToday, enabled: date !== "" && !own.isPending },
  );
  const summary = useAppointmentSummary({ date, doctorId: doctorId || undefined }, { live: isToday, enabled: date !== "" && !own.isPending });
  const counts: Record<string, number> = summary.data
    ? {
        BOOKED: summary.data.booked,
        CHECKED_IN: summary.data.checkedIn,
        IN_CONSULTATION: summary.data.inConsultation,
        COMPLETED: summary.data.completed,
        NO_SHOW: summary.data.noShow,
        CANCELLED: summary.data.cancelled,
      }
    : {};
  const count = (s: AppointmentStatus) => counts[s] ?? 0;

  return (
    <>
      <PageHeader
        title={isToday ? "Today's queue" : "Appointments"}
        description={date ? `${formatDay(date)}, in token order${isToday ? ". Updates every 30 seconds." : ""}` : undefined}
        actions={
          <>
            {isToday && doctorId && canConsult && (
              <Button
                variant="secondary"
                disabled={callNext.isPending}
                onClick={() => callNext.mutate(doctorId, { onSuccess: (a) => toast(`Token ${a.tokenNumber} called in`) })}
              >
                <Megaphone size={18} aria-hidden /> Call next
              </Button>
            )}
            {canDisplay && (
              <a href="/queue-display" target="_blank" rel="noopener" className={buttonClass("secondary")}>
                <MonitorPlay size={18} aria-hidden /> Waiting-room screen
              </a>
            )}
            {canBook && (
              <Link href="/appointments/new" className={buttonClass("primary")}>
                <CalendarPlus size={18} aria-hidden /> Book appointment
              </Link>
            )}
          </>
        }
      />
      {callNext.error && (
        <Alert tone="warning" title="Nobody called in">
          {callNext.error.message}
        </Alert>
      )}
      <section aria-label="The day at a glance" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Waiting" loading={summary.isPending} value={count("CHECKED_IN")} meta="Checked in, not yet called" />
        <StatCard label="With doctor" loading={summary.isPending} value={count("IN_CONSULTATION")} meta="In consultation now" />
        <StatCard label="Still to come" loading={summary.isPending} value={count("BOOKED")} meta="Booked, not checked in" />
        <StatCard label="Seen" loading={summary.isPending} value={count("COMPLETED")} meta={`${count("NO_SHOW")} did not come`} />
      </section>
      {isToday && canRunOwn && <MyOpdCard />}
      {isToday && <DoctorsTodayList date={date} />}
      <AppointmentsTable
        caption="Appointments"
        appointments={list.data?.data}
        loading={list.isPending}
        busy={list.isPlaceholderData}
        error={list.error?.message}
        pagination={list.data && { ...list.data.meta, onPageChange: queue.setPage }}
        emptyMessage={doctorId || status ? "No appointment matches." : "No appointments on this day."}
        toolbar={
          <>
            <Field label="Day" htmlFor="queue-date">
              <DatePicker id="queue-date" className="max-w-48" value={date} onChange={(e) => queue.setFilter("date", e.target.value)} />
            </Field>
            <Field label="Doctor" htmlFor="queue-doctor">
              <Combobox
                id="queue-doctor"
                className="max-w-64"
                value={chosen}
                onChange={(v) => queue.setFilter("doctorId", v)}
                loading={doctors.isPending}
                placeholder="All doctors"
                emptyMessage="No doctor matches."
                options={[
                  { value: ALL_DOCTORS, label: "All doctors" },
                  ...(doctors.data ?? []).map((d) => ({
                    value: d.id,
                    label: d.fullName,
                    caption:
                      [
                        d.department?.name ?? d.specialty,
                        d.onLeave ? "On leave" : d.presence ? DOCTOR_PRESENCE[d.presence].label : null,
                        isToday && d.sessionStatus && d.sessionStatus !== "NOT_STARTED" ? OPD_SESSION[d.sessionStatus].label : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || undefined,
                  })),
                ]}
              />
            </Field>
            <Field label="Status" htmlFor="queue-status">
              <Select id="queue-status" className="max-w-44" value={status} onChange={(e) => queue.setFilter("status", e.target.value)}>
                <option value="">Any status</option>
                {APPOINTMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {APPOINTMENT_STATUS[s].label}
                  </option>
                ))}
              </Select>
            </Field>
          </>
        }
      />
    </>
  );
}
