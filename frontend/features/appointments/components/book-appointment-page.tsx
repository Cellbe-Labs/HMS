"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarPlus, Check, Phone, Search, UserRound, UserRoundCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { PatientPicker, usePatient, type PickedPatient } from "@/features/patients";
import { useStaffMember } from "@/features/staff";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Checkbox, Field, Input, Select } from "@/shared/components/field";
import { DatePicker } from "@/shared/components/date-picker";
import { PageHeader } from "@/shared/components/page-header";
import { ContentSkeleton, SkeletonList } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDay, formatMoney, todayIn } from "@/shared/lib/format";
import { applyApiErrors } from "@/shared/lib/forms";
import { EASE_OUT } from "@/shared/lib/motion";
import { useSessionInfo } from "@/shared/lib/session-context";
import { toast } from "@/shared/lib/toast";
import { useBookAppointment, useCollectFee, useDoctorDays } from "../hooks/use-appointments";
import { bookingSchema, bookingToBody, guestSchema, type BookingFormInput, type BookingFormValues } from "../schemas/appointment-schemas";
import { APPOINTMENT_CHANNELS, CHANNEL_LABELS, VISIT_TYPE_LABELS, type Appointment, type DoctorDay, type VisitType } from "../types";
import { bookedLine, DoctorPresencePill } from "./doctor-presence-pill";
import { OpdSessionPill } from "./opd-session-pill";
import { SlotPicker } from "./slot-picker";

const noSubscribe = () => () => {};
const STRIP_DAYS = 14;
const VISIT_TYPES: VisitType[] = ["NEW", "FOLLOW_UP"];

type Guest = { guestName: string; guestPhone: string };
type Who = string | Guest;

// Date-only arithmetic on "YYYY-MM-DD" in UTC, so no time zone can shift the day.
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayPart = (day: string, part: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...part, timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

// Why a doctor cannot be booked on the day, or null when they can.
function unavailable(d: DoctorDay) {
  if (d.onLeave) return "On leave";
  if (d.sessions.length === 0) return "Not working this day";
  if (d.sessionStatus === "ENDED") return "OPD ended for today";
  return null;
}

// True once the hospital's clock is past the end of the doctor's last OPD session today, so a
// walk-in cannot join the queue (the API refuses it too).
function opdOver(d: DoctorDay, timeZone: string) {
  if (d.sessions.length === 0) return false;
  const now = new Intl.DateTimeFormat("en-GB", { timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).format(new Date());
  return now >= d.sessions.map((s) => s.end).reduce((a, b) => (a > b ? a : b));
}

// One numbered step of the booking. The heading takes focus when the step before it is done, so
// the keyboard and a screen reader follow the flow.
function Step({ n, title, hint, done, headingRef, children }: { n: number; title: string; hint?: ReactNode; done: boolean; headingRef?: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  const id = `book-step-${n}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`grid size-7 shrink-0 place-items-center rounded-pill font-mono text-label font-semibold ${done ? "bg-primary text-on-primary" : "border border-border-strong text-ink-muted"}`}
        >
          {done ? <Check size={16} /> : n}
        </span>
        <div className="flex min-w-0 flex-col">
          <h2 id={id} ref={headingRef} tabIndex={-1} className="text-section-title outline-offset-2">
            {title}
            {done && <span className="sr-only"> (done)</span>}
          </h2>
          {hint && <p className="text-label text-ink-muted">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

// Someone phoned and has no record yet: a name and number are enough to hold the slot. They are
// registered when they arrive, and then go to the front of the line.
function CallerFields({ onDone }: { onDone: (c: Guest) => void }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    const r = guestSchema.safeParse({ guestName: name, guestPhone: phone });
    if (!r.success) return setError(r.error.issues[0]?.message ?? "Check the details");
    setError(null);
    onDone(r.data);
  };
  return (
    <div
      role="group"
      aria-label="Phone booking without a record"
      className="flex flex-col gap-4"
      onKeyDown={(e) => {
        // Enter here confirms the caller, not the whole booking.
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
          e.preventDefault();
          done();
        }
      }}
    >
      <p className="text-label text-ink-muted">No record needed yet. Register them when they arrive and they join the front of the line.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Caller's name" htmlFor="caller-name" required>
          <Input id="caller-name" autoFocus autoComplete="off" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Phone number" htmlFor="caller-phone" required error={error ?? undefined}>
          <Input id="caller-phone" placeholder="10-digit mobile number" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
      </div>
      <div>
        <Button variant="secondary" onClick={done}>
          <Phone size={18} aria-hidden /> Use this caller
        </Button>
      </div>
    </div>
  );
}

// The chosen patient, with a way back to the search.
function ChosenPatient({ name, detail, onChange }: { name: string; detail: ReactNode; onChange?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-sm border border-primary bg-primary-soft px-3 py-2">
      <UserRound size={20} aria-hidden className="text-primary" />
      <span className="font-semibold">{name}</span>
      <span className="font-mono text-label text-ink-muted">{detail}</span>
      {onChange && (
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onChange}>
          Change patient
        </Button>
      )}
    </div>
  );
}

// Doctors in the hospital and bookable first; then bookable ones not in yet or already left;
// then those off or finished for the day; OPD over at the very end.
export function sortDoctors(doctors: DoctorDay[], reasonOf: (d: DoctorDay) => string | null) {
  const rank = (d: DoctorDay) => {
    const reason = reasonOf(d);
    if (reason) return reason.startsWith("OPD") ? 3 : 2;
    return d.presence === "NOT_IN_YET" || d.presence === "LEFT" || d.presence === "ON_LEAVE" ? 1 : 0;
  };
  return doctors
    .map((d, i) => [d, i] as const)
    .sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1])
    .map(([d]) => d);
}

function DoctorList({ doctors, value, onChoose, isToday, timeZone }: { doctors: DoctorDay[]; value: string; onChoose: (id: string) => void; isToday: boolean; timeZone: string }) {
  const reasonOf = (d: DoctorDay) => unavailable(d) ?? (isToday && opdOver(d, timeZone) ? "OPD over" : null);
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("");
  const departments = [...new Set(doctors.map((d) => d.department?.name ?? d.specialty).filter((n): n is string => !!n))].sort();
  const q = search.trim().toLowerCase();
  const shown = sortDoctors(doctors, reasonOf).filter(
    (d) =>
      (!department || (d.department?.name ?? d.specialty) === department) &&
      (!q || [d.fullName, d.specialty, d.department?.name].some((t) => t?.toLowerCase().includes(q))),
  );
  if (doctors.length === 0) return <p className="text-ink-muted">No doctors set up. Add their schedules under Staff first.</p>;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_14rem]">
        <div className="relative">
          <Search size={20} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
          <Input type="search" aria-label="Find a doctor" placeholder="Doctor's name or specialty" className="pl-10" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
      </div>
      {shown.length === 0 ? (
        <p className="rounded-sm border border-dashed border-border px-4 py-4 text-center text-label text-ink-muted">No doctor matches. Clear the search or pick another department.</p>
      ) : (
        <ul aria-label="Doctors" className="flex max-h-[min(40rem,70vh)] flex-col gap-2 overflow-y-auto">
          {shown.map((d) => {
            const reason = reasonOf(d);
            const chosen = d.id === value;
            return (
              <li key={d.id}>
                <button
                  type="button"
                  aria-pressed={chosen}
                  onClick={() => onChoose(d.id)}
                  className={`flex w-full flex-col gap-1.5 rounded-sm border px-3 py-2.5 text-left transition-colors ${
                    chosen
                      ? "border-primary bg-primary-soft"
                      : reason
                        ? "border-border bg-surface-sunken text-ink-muted hover:border-primary"
                        : "border-border bg-surface hover:border-primary"
                  }`}
                >
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-semibold">{d.fullName}</span>
                    <span className="text-label text-ink-muted">{d.department?.name ?? d.specialty}</span>
                    <span className="ml-auto flex flex-wrap gap-1.5">
                      {reason ? (
                        <span className="text-label font-medium">{reason}</span>
                      ) : (
                        <>
                          <DoctorPresencePill presence={d.presence} />
                          {d.sessionStatus !== "NOT_STARTED" && <OpdSessionPill status={d.sessionStatus} />}
                        </>
                      )}
                    </span>
                  </span>
                  {!reason && (
                    <span className="flex flex-wrap gap-x-3 text-label text-ink-muted">
                      <span className="font-mono">{d.sessions.map((s) => `${s.start}–${s.end}`).join(", ")}</span>
                      <span>
                        {bookedLine(d)} of {d.slots} slots
                      </span>
                      {d.sessions[0]?.room && <span>{d.sessions[0].room}</span>}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SummaryRow({ label, value, children }: { label: string; value: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border py-2.5 last:border-b-0">
      <dt className="text-label text-ink-muted">{label}</dt>
      <dd>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={value} className="block" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: EASE_OUT }}>
            {children}
          </motion.span>
        </AnimatePresence>
      </dd>
    </div>
  );
}

type Booked = Appointment & { warning?: string | null };

// Shown once the visit is booked: the next steps the desk needs without searching for them.
export function BookedNext({ appointment: a, feeMinor, onAnother }: { appointment: Booked; feeMinor: number | undefined; onAnother: () => void }) {
  const canCollect = usePermission("billing.bills.create");
  const canPrint = usePermission("appointments.read");
  const collectFee = useCollectFee();
  const router = useRouter();
  return (
    <section aria-label="Booked" className="flex flex-col gap-4 rounded-md border border-primary bg-primary-soft p-4 sm:p-5">
      <div className="flex flex-col gap-1">
        <h2 className="text-section-title">{a.kind === "WALK_IN" ? `Token ${a.tokenNumber} with ${a.doctor.name}` : `Booked ${formatDay(a.date)}${a.time ? ` at ${a.time}` : ""}, token ${a.tokenNumber}`}</h2>
        <p className="text-ink-muted">
          {a.patient.fullName}
          {a.doctor.name && a.kind !== "WALK_IN" ? ` with ${a.doctor.name}` : ""}
          {feeMinor !== undefined && (
            <>
              {" "}
              · Fee <span className="font-mono">{formatMoney(feeMinor)}</span>
            </>
          )}
        </p>
        {a.warning && <p className="text-label">{a.warning}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {canCollect && (
          <Button
            variant="primary"
            disabled={collectFee.isPending}
            onClick={() =>
              collectFee.mutate(a.id, {
                onSuccess: ({ billId }) => router.push(`/billing/${billId}`),
                onError: (error) => toast(error.message, "info"),
              })
            }
          >
            {feeMinor !== undefined ? `Collect ${formatMoney(feeMinor)}` : "Collect fee"}
          </Button>
        )}
        {canPrint && (
          <Link href={`/appointments/${a.id}/slip`} className={buttonClass("secondary")}>
            Print slip
          </Link>
        )}
        <Link href={`/appointments?date=${a.date}`} className={buttonClass("secondary")}>
          Go to queue
        </Link>
        <Button variant="ghost" onClick={onAnother}>
          Book another
        </Button>
      </div>
    </section>
  );
}

function BookingForm({ patientId, today, onAnother }: { patientId?: string; today: string; onAnother: () => void }) {
  const book = useBookAppointment();
  const [formError, setFormError] = useState<string | null>(null);
  const [booked, setBooked] = useState<{ appointment: Booked; feeMinor: number | undefined } | null>(null);
  const [picked, setPicked] = useState<PickedPatient | null>(null);
  const [entry, setEntry] = useState<"record" | "phone">("record");
  const [caller, setCaller] = useState<Guest | null>(null);
  const canOverride = usePermission("appointments.session.manage");
  const [afterHoursReason, setAfterHoursReason] = useState("");
  const fromRecord = usePatient(patientId ?? "");
  const who: Who | null = patientId ?? picked?.id ?? caller;
  const guest = caller !== null && !patientId && !picked;
  const doctorHeading = useRef<HTMLHeadingElement>(null);
  const dateHeading = useRef<HTMLHeadingElement>(null);
  const visitHeading = useRef<HTMLHeadingElement>(null);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<BookingFormInput, unknown, BookingFormValues>({
    resolver: zodResolver(bookingSchema),
    defaultValues: {
      kind: "SCHEDULED",
      date: today,
      doctorId: "",
      time: "",
      visitType: "NEW",
      reason: "",
      note: "",
      channel: "FRONT_DESK",
      mode: "IN_PERSON",
      videoLink: "",
      notifyPatient: true,
    },
  });
  const [kind, date, doctorId, time, visitType, mode] = useWatch({ control, name: ["kind", "date", "doctorId", "time", "visitType", "mode"] });
  const doctors = useDoctorDays(date, undefined, { live: date === today });
  const walkIn = kind === "WALK_IN" && !guest;
  const chosen = doctors.data?.find((d) => d.id === doctorId);
  const { hospital } = useSessionInfo();
  const opdIsOver = !!chosen && walkIn && !unavailable(chosen) && opdOver(chosen, hospital.timezone);
  // A supervisor may add a walk-in after OPD hours by giving a reason; everyone else is blocked.
  const overriding = opdIsOver && canOverride && afterHoursReason.trim() !== "";
  const blocked = chosen ? (unavailable(chosen) ?? (opdIsOver && !overriding ? "OPD is over for today" : null)) : null;
  const canSeeFees = usePermission("staff.read");
  const staff = useStaffMember(canSeeFees ? doctorId : "");
  const feeFor = (t: VisitType) => staff.data?.fees.find((f) => f.visitType === t)?.feeMinor;
  const fee = feeFor(visitType);

  const chooseCaller = (c: Guest | null) => {
    setCaller(c);
    setValue("channel", c ? "PHONE" : "FRONT_DESK");
    if (c) {
      setValue("kind", "SCHEDULED");
      doctorHeading.current?.focus();
    }
  };

  const submit = handleSubmit((values) => {
    if (!who) return setFormError("Choose the patient first.");
    setFormError(null);
    book.mutate({ ...bookingToBody(values, who), ...(overriding ? { afterHoursReason: afterHoursReason.trim() } : {}) }, {
      onSuccess: (a) => {
        toast(a.kind === "WALK_IN" ? `Token ${a.tokenNumber} with ${a.doctor.name}` : `Booked ${formatDay(a.date)} at ${a.time}, token ${a.tokenNumber}`);
        // Booked anyway; the desk still needs to tell the patient.
        if (a.warning) toast(a.warning, "info");
        setBooked({ appointment: a, feeMinor: fee });
      },
      onError: (error) => setFormError(applyApiErrors(error, setError, ["doctorId", "date", "time", "visitType", "reason", "mode", "videoLink"])),
    });
  });

  const patientName = patientId ? fromRecord.data?.fullName : (picked?.fullName ?? caller?.guestName);
  const strip = Array.from({ length: STRIP_DAYS }, (_, i) => addDays(today, i));
  const when = walkIn ? `Walk-in today, ${formatDay(today)}` : time ? `${formatDay(date)}, ${time}` : `${formatDay(date)}, time not chosen`;

  if (booked) return <BookedNext appointment={booked.appointment} feeMinor={booked.feeMinor} onAnother={onAnother} />;

  return (
    <form
      onSubmit={submit}
      noValidate
      // Enter books, except in a search box, where it only searches.
      onKeyDown={(e) => e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.type === "search" && e.preventDefault()}
      className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <Step n={1} title="Patient" done={!!who} hint={who ? undefined : "Find them by name, MRN or phone, or take a phone caller's details."}>
          {patientId ? (
            <ChosenPatient name={fromRecord.data?.fullName ?? "This patient"} detail={fromRecord.data?.mrn} />
          ) : picked ? (
            <ChosenPatient name={picked.fullName} detail={picked.mrn} onChange={() => setPicked(null)} />
          ) : caller ? (
            <ChosenPatient name={caller.guestName} detail={`Phone booking · ${caller.guestPhone}`} onChange={() => chooseCaller(null)} />
          ) : (
            <>
              <div role="group" aria-label="Who is booking" className="flex gap-1 rounded-md border border-border bg-surface-sunken p-1">
                {(
                  [
                    ["record", "Registered patient"],
                    ["phone", "Phoned in, no record yet"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={entry === m}
                    onClick={() => setEntry(m)}
                    className={`flex-1 rounded-sm px-3 py-2 text-label font-medium ${entry === m ? "bg-surface text-primary ring-1 ring-border-strong" : "text-ink-muted hover:text-primary"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {entry === "record" ? (
                <PatientPicker
                  title="Who is the appointment for?"
                  onPick={(p) => {
                    setPicked(p);
                    doctorHeading.current?.focus();
                  }}
                />
              ) : (
                <CallerFields onDone={chooseCaller} />
              )}
            </>
          )}
        </Step>

        <Step n={2} title="Doctor" done={!!chosen} headingRef={doctorHeading} hint={`Who works on ${formatDay(date)}, whether they are in, and their OPD. A doctor off that day can still be chosen for another day.`}>
          {doctors.isPending ? (
            <SkeletonList rows={3} label="Finding doctors" />
          ) : doctors.isError ? (
            <p className="text-ink-muted">Doctors could not load. {doctors.error.message}</p>
          ) : (
            <DoctorList
              doctors={doctors.data}
              isToday={date === today}
              timeZone={hospital.timezone}
              value={doctorId}
              onChoose={(id) => {
                setValue("doctorId", id, { shouldValidate: !!errors.doctorId });
                setValue("time", "");
                dateHeading.current?.focus();
              }}
            />
          )}
          {errors.doctorId && <p className="text-label text-critical">{errors.doctorId.message}</p>}
          {chosen && opdIsOver && canOverride && (
            <Field label="Reason to add after OPD hours (supervisor)" htmlFor="after-hours-reason" hint="Only a supervisor can do this. The reason is kept in the audit log.">
              <Input id="after-hours-reason" value={afterHoursReason} onChange={(e) => setAfterHoursReason(e.target.value)} />
            </Field>
          )}
          {chosen && blocked && (
            <Alert tone="warning" title={`${chosen.fullName}: ${blocked.toLowerCase()}`}>
              Choose another day below to book a future visit with them.
            </Alert>
          )}
          {chosen?.presence === "NOT_IN_YET" && !blocked && (
            <Alert tone="warning" title={`${chosen.fullName} is not in yet`}>
              You can still book. Tell the patient the doctor may start late.
            </Alert>
          )}
        </Step>

        <Step n={3} title="Day and time" done={walkIn ? !!chosen : !!time} headingRef={dateHeading}>
          {!guest && (
            <div role="group" aria-label="What kind of visit" className="flex flex-wrap gap-2">
              <Button variant={!walkIn ? "primary" : "secondary"} aria-pressed={!walkIn} onClick={() => setValue("kind", "SCHEDULED")}>
                <CalendarPlus size={20} aria-hidden /> Book a time
              </Button>
              <Button
                variant={walkIn ? "primary" : "secondary"}
                aria-pressed={walkIn}
                onClick={() => {
                  setValue("kind", "WALK_IN");
                  setValue("date", today);
                  setValue("time", "");
                }}
              >
                <UserRoundCheck size={20} aria-hidden /> Walk-in now
              </Button>
            </div>
          )}
          {walkIn ? (
            <p className="text-ink-muted">
              Joins today&apos;s queue ({formatDay(today)}) and gets the next token{chosen ? `. ${chosen.walkIns} walk-in${chosen.walkIns === 1 ? "" : "s"} with ${chosen.fullName} so far` : ""}.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2">
                <div role="group" aria-label="Day" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                  {strip.map((d, i) => {
                    const on = d === date;
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        aria-label={formatDay(d)}
                        onClick={() => {
                          setValue("date", d);
                          setValue("time", "");
                        }}
                        className={`flex w-14 shrink-0 flex-col items-center rounded-sm border py-1.5 transition-colors ${
                          on ? "border-primary bg-primary text-on-primary" : "border-border bg-surface hover:border-primary hover:bg-primary-soft"
                        }`}
                      >
                        <span className="text-caption">{i === 0 ? "Today" : dayPart(d, { weekday: "short" })}</span>
                        <span className="font-mono text-body font-semibold">{dayPart(d, { day: "numeric" })}</span>
                        <span className="text-caption">{dayPart(d, { month: "short" })}</span>
                      </button>
                    );
                  })}
                </div>
                <Field label="Or another day" htmlFor="appt-date" required error={errors.date?.message} className="max-w-56">
                  <DatePicker id="appt-date" min={today} invalid={!!errors.date} {...register("date", { onChange: () => setValue("time", "") })} />
                </Field>
              </div>
              {doctorId && date ? (
                <Field label="Time" htmlFor="appt-time" required error={errors.time?.message}>
                  <Controller
                    control={control}
                    name="time"
                    render={({ field }) => (
                      <SlotPicker
                        doctorId={doctorId}
                        date={date}
                        value={field.value}
                        onChange={(t) => {
                          field.onChange(t);
                          visitHeading.current?.focus();
                        }}
                      />
                    )}
                  />
                </Field>
              ) : (
                <p className="rounded-sm border border-dashed border-border px-4 py-4 text-center text-label text-ink-muted">Choose a doctor to see free times.</p>
              )}
            </>
          )}
        </Step>

        <Step n={4} title="Visit" done={false} headingRef={visitHeading}>
          <Controller
            control={control}
            name="visitType"
            render={({ field }) => (
              <div role="group" aria-label="Visit type" className="grid grid-cols-2 gap-2 sm:max-w-md">
                {VISIT_TYPES.map((t) => {
                  const on = field.value === t;
                  const minor = feeFor(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      aria-pressed={on}
                      onClick={() => field.onChange(t)}
                      className={`flex flex-col items-start rounded-sm border px-3 py-2 text-left transition-colors ${on ? "border-primary bg-primary-soft" : "border-border-strong bg-surface hover:border-primary"}`}
                    >
                      <span className="font-semibold">{VISIT_TYPE_LABELS[t]}</span>
                      <span className="font-mono text-label text-ink-muted">{minor !== undefined ? formatMoney(minor) : chosen ? "No fee set" : "Fee after doctor"}</span>
                    </button>
                  );
                })}
              </div>
            )}
          />
          <Field label="Reason for the visit (optional)" htmlFor="appt-reason" hint="In the patient's words, for example: fever for 3 days" error={errors.reason?.message}>
            <Input id="appt-reason" invalid={!!errors.reason} {...register("reason")} />
          </Field>
          {!walkIn && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Booked by" htmlFor="appt-channel" hint="How the patient asked for it">
                <Select id="appt-channel" {...register("channel")}>
                  {APPOINTMENT_CHANNELS.filter((c) => c !== "WALK_IN").map((c) => (
                    <option key={c} value={c}>
                      {CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Seen" htmlFor="appt-mode" error={errors.mode?.message}>
                <Select id="appt-mode" {...register("mode")}>
                  <option value="IN_PERSON">In person</option>
                  <option value="TELECONSULT">By video call</option>
                </Select>
              </Field>
              {mode === "TELECONSULT" && (
                <Field
                  label="Video link (optional)"
                  htmlFor="appt-video"
                  className="sm:col-span-2"
                  hint="Paste a Meet, Zoom or Jitsi link. Left empty, one is made if video calls are set up."
                  error={errors.videoLink?.message}
                >
                  <Input id="appt-video" type="url" inputMode="url" placeholder="https://" invalid={!!errors.videoLink} {...register("videoLink")} />
                </Field>
              )}
            </div>
          )}
          {!walkIn && (
            <Checkbox id="appt-notify" label="Send the patient an SMS confirmation" description="Saved in the message outbox; sent once SMS is connected." {...register("notifyPatient")} />
          )}
        </Step>
      </div>

      <aside aria-label="Booking summary" className="flex flex-col gap-3 rounded-md border border-border-strong bg-surface p-4 lg:sticky lg:top-[68px]">
        <h2 className="text-section-title">{walkIn ? "Walk-in" : "Appointment"}</h2>
        <dl>
          <SummaryRow label="Patient" value={patientName ?? ""}>{patientName ?? <span className="text-ink-muted">Not chosen</span>}</SummaryRow>
          <SummaryRow label="Doctor" value={doctorId}>{chosen ? chosen.fullName : <span className="text-ink-muted">Not chosen</span>}</SummaryRow>
          <SummaryRow label="When" value={when}>
            <span className="font-mono">{when}</span>
          </SummaryRow>
          <SummaryRow label="Visit" value={visitType}>{VISIT_TYPE_LABELS[visitType]}</SummaryRow>
          <SummaryRow label="Fee" value={String(fee ?? chosen?.id ?? "")}>
            {fee !== undefined ? <span className="font-mono text-section-title">{formatMoney(fee)}</span> : <span className="text-ink-muted">{chosen ? "No fee set" : "Shown after the doctor"}</span>}
          </SummaryRow>
          <SummaryRow label="Token" value={kind}>{walkIn ? "Next in today's queue, given on booking" : "Given on booking"}</SummaryRow>
        </dl>
        {blocked && (
          <Alert tone="warning" title={`${chosen?.fullName} cannot be booked on ${formatDay(date)}`}>
            {blocked}. Choose another day, or another doctor.
          </Alert>
        )}
        {formError && (
          <Alert tone="critical" title="Not booked">
            {formError}
          </Alert>
        )}
        <Button type="submit" className="w-full" disabled={book.isPending || !who || !!blocked}>
          {book.isPending ? "Saving…" : walkIn ? "Add to queue" : "Book visit"}
        </Button>
        {!who && <p className="text-caption text-ink-muted">Choose the patient to book.</p>}
      </aside>
    </form>
  );
}

// Booking a visit, or adding a walk-in to today's queue, on one screen: patient, doctor, day and
// time, visit, with a summary that stays in view. Started from a patient's record the page shows
// their banner (patientHeader) and the patient step is already done.
export function BookAppointmentPage({ patientId, patientHeader }: { patientId?: string; patientHeader?: ReactNode }) {
  const { hospital } = useSessionInfo();
  // Today is only known in the browser (Cache Components keep render free of the clock).
  const today = useSyncExternalStore(noSubscribe, () => todayIn(hospital.timezone), () => "");
  const [round, setRound] = useState(0);
  return (
    <>
      {patientId && patientHeader}
      <PageHeader title="Book appointment" description="A time with a doctor, or a walk-in for today. Each gets a token for the queue." />
      {today ? <BookingForm key={round} patientId={patientId} today={today} onAnother={() => setRound((n) => n + 1)} /> : <ContentSkeleton />}
    </>
  );
}
