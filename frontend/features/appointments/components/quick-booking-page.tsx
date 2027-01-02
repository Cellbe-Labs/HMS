"use client";

import { Phone, UserCheck } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { PatientPicker } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button } from "@/shared/components/button";
import { Combobox } from "@/shared/components/combobox";
import { DatePicker } from "@/shared/components/date-picker";
import { Dialog } from "@/shared/components/dialog";
import { Field, Input } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { formatDay, todayIn } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { ApiError } from "@/shared/lib/api-client";
import { toast } from "@/shared/lib/toast";
import { useAppointments, useBookAppointment, useDoctorDays, useLinkPatient } from "../hooks/use-appointments";
import { guestSchema, type BookingBody } from "../schemas/appointment-schemas";
import type { Appointment } from "../types";
import { AppointmentsTable } from "./appointments-table";
import { DOCTOR_PRESENCE } from "./doctor-presence-pill";
import { SlotPicker } from "./slot-picker";

const noSubscribe = () => () => {};

// "They are here and already have a record": pick the patient, link, check in at the front.
function LinkExistingDialog({ appointment, onClose }: { appointment: Appointment | null; onClose: () => void }) {
  const link = useLinkPatient();
  return (
    <Dialog
      open={appointment !== null}
      onClose={onClose}
      title={appointment ? `Find ${appointment.patient.fullName}'s record` : ""}
      description="Pick the patient. They are checked in and join the front of the line."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      }
    >
      {link.error && (
        <Alert tone="critical" title="Not linked">
          {link.error.message}
        </Alert>
      )}
      {appointment && (
        <PatientPicker
          title="Search the record"
          onPick={(p) =>
            link.mutate(
              { id: appointment.id, patientId: p.id, checkIn: true, version: appointment.version },
              {
                onSuccess: () => {
                  toast(`${p.fullName} checked in, token ${appointment.tokenNumber}`);
                  onClose();
                },
              },
            )
          }
        />
      )}
    </Dialog>
  );
}

// Phone bookings in one place: take a name, number, doctor and day at the top; the list below shows
// who phoned. When they arrive, register them (new) or pick their record (old); either way the
// booking is checked in at the front of the line.
export function QuickBookingPage() {
  const { hospital } = useSessionInfo();
  const today = useSyncExternalStore(noSubscribe, () => todayIn(hospital.timezone), () => "");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [doctorId, setDoctorId] = useState("");
  const [picked, setPicked] = useState("");
  const [time, setTime] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState<Appointment | null>(null);
  const date = picked || today;
  const doctors = useDoctorDays(date, undefined, { live: date === today });
  const book = useBookAppointment();
  const list = useAppointments({ page: 1, pageSize: 100, date, sort: "tokenNumber", phoned: true }, { live: true, enabled: date !== "" });
  const phoned = list.data?.data ?? [];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const who = guestSchema.safeParse({ guestName: name, guestPhone: phone });
    if (!who.success) return setError(who.error.issues[0]?.message ?? "Check the details");
    if (doctorId && !time) return setError("Choose a time, or leave the doctor for the desk to decide");
    setError(null);
    const body: BookingBody = {
      ...who.data,
      ...(doctorId ? { doctorId } : {}),
      date,
      time: doctorId ? time : null,
      kind: "SCHEDULED",
      visitType: "NEW",
      reason: reason.trim() || null,
      note: null,
      channel: "PHONE",
      mode: "IN_PERSON",
      videoLink: null,
      notifyPatient: true,
    };
    book.mutate(body, {
      onSuccess: (a) => {
        toast(`Booked ${a.patient.fullName}: ${formatDay(a.date)} at ${a.time}, token ${a.tokenNumber}`);
        if (a.warning) toast(a.warning, "info");
        setName("");
        setPhone("");
        setTime("");
        setReason("");
      },
      onError: (err) => {
        const fields = err instanceof ApiError ? Object.values(err.fieldErrors()) : [];
        setError(fields.length ? fields.join(". ") : err.message);
      },
    });
  };

  return (
    <>
      <PageHeader title="Quick booking" description="For people who phone in. No record is needed until they arrive." />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-5">
        {error && (
          <Alert tone="critical" title="Not booked">
            {error}
          </Alert>
        )}
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1.2fr_11rem]">
          <Field label="Caller's name" htmlFor="qb-name" required>
            <Input id="qb-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Phone number" htmlFor="qb-phone" required>
            <Input id="qb-phone" placeholder="10-digit mobile number" type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
          <Field label="Doctor (optional)" htmlFor="qb-doctor" hint="Leave empty if the desk will decide on arrival">
            <Combobox
              id="qb-doctor"
              value={doctorId}
              onChange={(v) => {
                setDoctorId(v);
                setTime("");
              }}
              loading={doctors.isPending} error={doctors.error?.message}
              placeholder="Decide later, or type a name"
              emptyMessage="No doctor matches."
              options={(doctors.data ?? []).map((d) => ({
                value: d.id,
                label: d.fullName,
                caption: [d.department?.name ?? d.specialty, d.presence && d.presence !== "ON_LEAVE" ? DOCTOR_PRESENCE[d.presence].label : null].filter(Boolean).join(" · ") || undefined,
                disabled: d.onLeave || d.sessions.length === 0,
              }))}
            />
          </Field>
          <Field label="Day" htmlFor="qb-date" required>
            <DatePicker
              id="qb-date"
              min={today}
              value={date}
              onChange={(e) => {
                setPicked(e.target.value);
                setTime("");
              }}
            />
          </Field>
        </div>
        {doctorId && date ? (
          <Field label="Time" htmlFor="qb-time" required>
            <SlotPicker doctorId={doctorId} date={date} value={time} onChange={setTime} />
          </Field>
        ) : (
          <p className="rounded-sm border border-dashed border-border px-4 py-3 text-label text-ink-muted">Time slot (optional): choose a doctor above to give the caller a time.</p>
        )}
        <Field label="Reason (optional)" htmlFor="qb-reason">
          <Input id="qb-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div>
          <Button type="submit" disabled={book.isPending}>
            <Phone size={18} aria-hidden /> {book.isPending ? "Saving…" : "Save phone booking"}
          </Button>
        </div>
      </form>
      <AppointmentsTable
        caption="Phone bookings"
        appointments={phoned}
        loading={list.isPending}
        error={list.error?.message}
        emptyMessage={`No phone bookings on ${date ? formatDay(date) : "this day"}.`}
        onHasRecord={setLinking}
      />
      <LinkExistingDialog appointment={linking} onClose={() => setLinking(null)} />
      <p className="flex items-center gap-2 text-label text-ink-muted">
        <UserCheck size={16} aria-hidden /> When they arrive: Register and check in for a new patient, or Has a record for an old one.
      </p>
    </>
  );
}
