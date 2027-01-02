"use client";

import { ArrowLeft, BedDouble, Clock, DoorOpen, MapPin, Search, SearchX, Stethoscope, Ticket, UserRound } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { DoctorPresencePill } from "@/features/appointments";
import { usePatientSearch } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { Button, buttonClass } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { Field, Input, Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { Skeleton, SkeletonList } from "@/shared/components/skeleton";
import { StatCard } from "@/shared/components/stat-card";
import { StatusPill } from "@/shared/components/status-pill";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { usePermission } from "@/shared/hooks/use-permission";
import { formatDateTime, formatPhone } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { useBedAvailability, useDoctorsToday, useFrontdeskSummary, usePatientLocation } from "../hooks/use-frontdesk";
import { APPOINTMENT_STATUS_WORDS, MAX_ACTIVE_VISITORS, type BedAvailability, type DoctorDay, type PatientLocation } from "../types";

interface Picked {
  id: string;
  mrn: string;
  fullName: string;
}

// ---------------------------------------------------------------- Where is this patient?

// The answer in large type the person at the counter can read across the desk.
// No clinical detail, only where to go and who to ask.
function LocationAnswer({ location }: { location: PatientLocation }) {
  const { hospital } = useSessionInfo();
  const canPass = usePermission("frontdesk.visitors.manage");
  const { admission, emergency, appointments } = location;
  const today = appointments.filter((a) => a.status !== "CANCELLED");

  if (location.deceased) {
    return (
      <Alert tone="info" title="Please ask the duty manager">
        Front desk cannot give this patient&apos;s location. Call the duty manager to speak with the family.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {admission && (
        <section aria-label="Admitted" className="flex flex-col gap-4 rounded-md border border-primary bg-primary-soft p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="primary">Admitted</StatusPill>
            <span className="font-mono text-label text-ink-muted">{admission.admissionNumber}</span>
          </div>
          <dl className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <dt className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">Ward</dt>
              <dd className="text-page-title">{admission.wardName}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">Room</dt>
              <dd className="text-page-title">{admission.roomName ?? "Not set"}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">Bed</dt>
              <dd className="font-mono text-page-title">{admission.bedCode}</dd>
            </div>
          </dl>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-label text-ink-muted">
            <span className="inline-flex items-center gap-1">
              <UserRound size={16} aria-hidden /> {admission.doctorName ? `Under ${admission.doctorName}` : "Doctor not recorded"}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock size={16} aria-hidden /> Admitted <span className="font-mono">{formatDateTime(admission.admittedAt, hospital.timezone)}</span>
            </span>
          </p>
          <p className="rounded-sm border border-border bg-surface px-3 py-2 text-label">
            Visitors need a pass from this desk. Up to {MAX_ACTIVE_VISITORS} visitors at a time.
          </p>
          {canPass && (
            <p>
              <Link href={`/frontdesk/visitors?patient=${location.patient.id}`} className={buttonClass("primary")}>
                <Ticket size={20} aria-hidden /> Issue visitor pass
              </Link>
            </p>
          )}
        </section>
      )}
      {emergency && (
        <section aria-label="In Emergency" className="flex flex-col gap-2 rounded-md border border-warning bg-warning-soft p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="warning">In Emergency</StatusPill>
            <span className="font-mono text-label text-ink-muted">{emergency.caseNumber}</span>
          </div>
          <p>
            {emergency.status === "WAITING" ? "Waiting to be seen." : "Being treated."} Arrived{" "}
            <span className="font-mono">{formatDateTime(emergency.arrivalTime, hospital.timezone)}</span>.
          </p>
          <p className="text-label text-ink-muted">Family waits in the Emergency waiting area.</p>
        </section>
      )}
      {today.length > 0 && (
        <section aria-label="OPD visits today" className="flex flex-col gap-2 rounded-md border border-border bg-surface p-4">
          <h3 className="text-section-title">OPD today</h3>
          <ul className="flex flex-col divide-y divide-border">
            {today.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex flex-col">
                  <span className="font-medium">{a.doctorName ?? "Doctor"}</span>
                  <span className="text-label text-ink-muted">
                    {a.room ? `Room ${a.room}` : "Room not set"} · <span className="font-mono">{a.time ?? "Walk-in"}</span>
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-mono text-vital">Token {a.tokenNumber}</span>
                  <StatusPill tone={APPOINTMENT_STATUS_WORDS[a.status]?.tone ?? "neutral"}>{APPOINTMENT_STATUS_WORDS[a.status]?.label ?? a.status}</StatusPill>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!admission && !emergency && today.length === 0 && (
        <Alert tone="info" title="Not in the hospital now">
          {location.patient.fullName} is not admitted, not in Emergency and has no OPD visit today.
        </Alert>
      )}
    </div>
  );
}

function PickedPatient({ picked, onBack }: { picked: Picked; onBack: () => void }) {
  const location = usePatientLocation(picked.id);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-section-title">{picked.fullName}</span>
          <span className="font-mono text-label text-ink-muted">{picked.mrn}</span>
        </p>
        <Button variant="secondary" size="sm" onClick={onBack}>
          <ArrowLeft size={16} aria-hidden /> Find another patient
        </Button>
      </div>
      {location.isPending ? (
        <div role="status" className="flex flex-col gap-3">
          <span className="sr-only">Finding where the patient is</span>
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : location.isError ? (
        <Alert tone="critical" title="Location could not load">
          {location.error.message}
        </Alert>
      ) : (
        <LocationAnswer location={location.data} />
      )}
    </div>
  );
}

function PatientFinder() {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const term = useDebouncedValue(search.trim());
  const patients = usePatientSearch({ page: 1, pageSize: 8, search: term || undefined });
  const rows = term ? (patients.data?.data ?? []) : [];
  const total = patients.data?.meta?.total ?? rows.length;
  const searching = term !== "" && (patients.isPending || (patients.isFetching && patients.isPlaceholderData));

  return (
    <section aria-labelledby="where-title" className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 id="where-title" className="flex items-center gap-2 text-section-title">
          <MapPin size={20} aria-hidden className="text-primary" /> Where is this patient?
        </h2>
        <p className="text-label text-ink-muted">Search by name, MRN or mobile number. Every lookup is recorded.</p>
      </div>

      {picked ? (
        <PickedPatient picked={picked} onBack={() => setPicked(null)} />
      ) : (
        <>
          <div className="relative">
            <Search size={20} aria-hidden className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              autoComplete="off"
              aria-label="Find the patient"
              placeholder="Name, MRN or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-14 w-full rounded-md border border-border-strong bg-surface-sunken pr-4 pl-12 text-[17px] text-ink placeholder:text-ink-muted focus:bg-surface"
            />
          </div>

          {term === "" ? (
            <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-label text-ink-muted">
              Type at least a few letters of the name, or four digits of the phone number.
            </p>
          ) : searching ? (
            <SkeletonList rows={3} label="Searching patients" />
          ) : patients.isError ? (
            <Alert tone="critical" title="Search did not work">
              {patients.error.message}
            </Alert>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-md border border-border bg-surface-sunken px-4 py-8 text-center">
              <SearchX size={20} aria-hidden className="text-ink-muted" />
              <p>
                <span className="font-medium">No patient matches</span> <span className="text-ink-muted">&ldquo;{term}&rdquo;.</span>
              </p>
              <p className="text-label text-ink-muted">Check the spelling, or try the mobile number.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-caption text-ink-muted" aria-live="polite">
                {total > rows.length ? `Showing ${rows.length} of ${total}. Type more to narrow it down.` : `${total} ${total === 1 ? "patient" : "patients"} found`}
              </p>
              <ul aria-label="Patients found" className="flex flex-col divide-y divide-border rounded-md border border-border">
                {rows.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setPicked({ id: p.id, mrn: p.mrn, fullName: p.fullName })}
                      className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors hover:bg-primary-soft"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate font-semibold">{p.fullName}</span>
                        <span className="text-label text-ink-muted">{p.city ?? "City not recorded"}</span>
                      </span>
                      <span className="flex flex-col sm:items-end">
                        <span className="font-mono text-label">{p.mrn}</span>
                        <span className="font-mono text-label text-ink-muted">{formatPhone(p.phone)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- Doctors on duty

function DoctorStatus({ doctor }: { doctor: DoctorDay }) {
  if (doctor.onLeave) return <StatusPill tone="neutral">On leave</StatusPill>;
  if (doctor.presence === "NOT_IN_YET" && doctor.sessions.length > 0) {
    const first = doctor.sessions.map((s) => s.start).sort()[0];
    return (
      <span className="flex flex-col items-end gap-0.5">
        <DoctorPresencePill presence={doctor.presence} />
        <span className="font-mono text-caption text-ink-muted">Expected {first}</span>
      </span>
    );
  }
  if (doctor.presence) return <DoctorPresencePill presence={doctor.presence} />;
  return <StatusPill tone="neutral">Check-in not recorded</StatusPill>;
}

// In first, then not in yet, then left, then on leave.
function rank(d: DoctorDay) {
  if (d.onLeave || d.presence === "ON_LEAVE") return 4;
  if (d.presence === "PRESENT") return 0;
  if (d.presence === "LEFT") return 3;
  return d.presence === "NOT_IN_YET" ? 1 : 2;
}

const NO_DEPARTMENT = "Other doctors";

function DoctorsOnDuty() {
  const doctors = useDoctorsToday();
  const [name, setName] = useState("");
  const [department, setDepartment] = useState("");
  const list = useMemo(() => doctors.data?.doctors ?? [], [doctors.data]);
  const departments = useMemo(() => [...new Set(list.map((d) => d.department?.name ?? NO_DEPARTMENT))].sort(), [list]);

  const groups = useMemo(() => {
    const q = name.trim().toLowerCase();
    const shown = list.filter(
      (d) => (!department || (d.department?.name ?? NO_DEPARTMENT) === department) && (!q || d.fullName.toLowerCase().includes(q) || (d.specialty ?? "").toLowerCase().includes(q)),
    );
    const byDept = new Map<string, DoctorDay[]>();
    for (const d of shown) {
      const key = d.department?.name ?? NO_DEPARTMENT;
      byDept.set(key, [...(byDept.get(key) ?? []), d]);
    }
    return [...byDept.entries()]
      .sort(([a], [b]) => (a === NO_DEPARTMENT ? 1 : b === NO_DEPARTMENT ? -1 : a.localeCompare(b)))
      .map(([dept, ds]) => ({ dept, doctors: ds.sort((a, b) => rank(a) - rank(b) || a.fullName.localeCompare(b.fullName)) }));
  }, [list, name, department]);

  const inNow = list.filter((d) => !d.onLeave && d.presence === "PRESENT").length;

  return (
    <Card title="Doctors on duty now" description={doctors.data ? `${inNow} in now, ${list.length} with OPD today. Updates every 30 seconds.` : "Updates every 30 seconds."}>
      {doctors.isPending ? (
        <SkeletonList rows={4} label="Checking today's doctors" />
      ) : doctors.isError ? (
        <Alert tone="critical" title="Doctors could not load">
          {doctors.error.message}
        </Alert>
      ) : list.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-label text-ink-muted">No OPD sessions today.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Doctor or speciality" htmlFor="enquiry-doctor-name">
              <Input id="enquiry-doctor-name" type="search" autoComplete="off" placeholder="Type a name" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Department" htmlFor="enquiry-doctor-dept">
              <Select id="enquiry-doctor-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {groups.length === 0 ? (
            <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-label text-ink-muted">No doctor matches. Clear the filter to see everyone.</p>
          ) : (
            groups.map((g) => (
              <section key={g.dept} aria-label={g.dept} className="flex flex-col gap-2">
                <h3 className="text-eyebrow font-semibold tracking-[0.06em] text-ink-muted uppercase">{g.dept}</h3>
                <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
                  {g.doctors.map((d) => {
                    const rooms = [...new Set(d.sessions.map((s) => s.room).filter(Boolean))];
                    return (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                        <span className="flex min-w-0 flex-col">
                          <span className="font-medium">{d.fullName}</span>
                          {d.specialty && <span className="text-caption text-ink-muted">{d.specialty}</span>}
                        </span>
                        <span className="flex flex-wrap items-center gap-3">
                          {!d.onLeave && (
                            <span className="flex flex-col sm:items-end">
                              <span className="font-mono text-label">{d.sessions.length ? d.sessions.map((s) => `${s.start}–${s.end}`).join(", ") : "No OPD hours"}</span>
                              <span className="text-caption text-ink-muted">{rooms.length ? rooms.map((r) => `Room ${r}`).join(", ") : "Room not set"}</span>
                            </span>
                          )}
                          <DoctorStatus doctor={d} />
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Free beds

function WardTiles({ beds }: { beds: BedAvailability }) {
  if (beds.wards.length === 0) {
    return <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-label text-ink-muted">No wards set up yet.</p>;
  }
  return (
    <ul aria-label="Beds by ward" className="grid gap-3 sm:grid-cols-2">
      {beds.wards.map((w) => {
        const pct = (n: number) => (w.total === 0 ? 0 : (n / w.total) * 100);
        const other = [w.cleaning > 0 && `${w.cleaning} being cleaned`, w.reserved > 0 && `${w.reserved} reserved`].filter(Boolean).join(", ");
        return (
          <li key={w.wardId} className="flex flex-col gap-2 rounded-md border border-border p-4">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium">{w.wardName}</span>
              {w.total === 0 ? <StatusPill tone="neutral">No beds</StatusPill> : w.free === 0 ? <StatusPill tone="warning">Full</StatusPill> : <StatusPill tone="success">Beds free</StatusPill>}
            </div>
            <p className="flex items-baseline gap-2">
              <span className="font-mono text-page-title">{w.free}</span>
              <span className="text-label text-ink-muted">free of {w.total}</span>
            </p>
            <div className="flex h-2 overflow-hidden rounded-pill border border-border bg-surface-sunken" aria-hidden>
              <span className="bg-primary" style={{ width: `${pct(w.free)}%` }} />
              <span className="bg-info" style={{ width: `${pct(w.cleaning)}%` }} />
              <span className="bg-warning" style={{ width: `${pct(w.reserved)}%` }} />
            </div>
            <span className="text-caption text-ink-muted">{other || `${w.occupied} occupied`}</span>
          </li>
        );
      })}
    </ul>
  );
}

function FreeBeds() {
  const beds = useBedAvailability();
  return (
    <Card title="Free beds" description={beds.data ? `${beds.data.totals.free} free of ${beds.data.totals.total} across all wards. Counts only.` : "Counts only."}>
      {beds.isPending ? (
        <SkeletonList rows={3} label="Counting beds" />
      ) : beds.isError ? (
        <Alert tone="critical" title="Beds could not load">
          {beds.error.message}
        </Alert>
      ) : (
        <WardTiles beds={beds.data} />
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- Page

// The enquiry counter: where is a patient, which doctors are in, which beds are free.
export function EnquiryPage() {
  const summary = useFrontdeskSummary();
  const canPass = usePermission("frontdesk.visitors.manage");

  return (
    <>
      <PageHeader title="Information desk" description="Where a patient is, doctors on duty and free beds. No clinical details are shown here." />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Free beds" icon={BedDouble} loading={summary.isPending} value={summary.data?.freeBeds ?? 0} meta={summary.data ? `of ${summary.data.totalBeds} beds` : undefined} />
        <StatCard label="Doctors in now" icon={Stethoscope} loading={summary.isPending} value={summary.data?.doctorsIn ?? 0} meta={summary.data ? `of ${summary.data.doctorsToday} with OPD today` : undefined} />
        <StatCard label="Visitors inside" icon={DoorOpen} loading={summary.isPending} value={summary.data?.visitorsInside ?? 0} meta="Checked in on a pass" href={canPass ? "/frontdesk/visitors" : undefined} />
      </div>
      <PatientFinder />
      <div className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <DoctorsOnDuty />
        <FreeBeds />
      </div>
    </>
  );
}
