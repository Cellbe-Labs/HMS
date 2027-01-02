"use client";

import { ChevronRight, Search, SearchX, UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { buttonClass } from "@/shared/components/button";
import { StatusPill } from "@/shared/components/status-pill";
import { Skeleton } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { formatAge, formatPhone, initials } from "@/shared/lib/format";
import { usePatientSearch } from "../hooks/use-patients";
import { CATEGORY_LABELS, GENDER_LABELS } from "../labels";

// Two columns where the picker itself is wide; one in a dialog or on a phone.
const RESULT_GRID = "grid gap-2 @3xl:grid-cols-2";

export interface PickedPatient {
  id: string;
  mrn: string;
  fullName: string;
  gender?: string;
}

// Find a patient by name, MRN or phone and pick one, for screens that start without a patient
// (a new bill, a booking). The search box is the whole screen's first move, so it is large;
// before anything is typed it lists the newest patients, usually the one standing at the desk;
// each result carries enough (age, sex, phone, category) to tell two people with one name apart.
// `embedded` drops the card frame and heading, for use inside a dialog that already has them.
export function PatientPicker({ title, onPick, embedded = false }: { title: string; onPick: (patient: PickedPatient) => void; embedded?: boolean }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const patients = usePatientSearch({ page: 1, pageSize: 8, search: term || undefined, sort: term ? undefined : "-createdAt" });
  const canRegister = usePermission("patients.create");
  const rows = patients.data?.data ?? [];
  const total = patients.data?.meta?.total ?? rows.length;
  // Rows kept from the previous search are not answers to this one.
  const searching = patients.isPending || patients.isPlaceholderData;

  return (
    <section aria-label={title} className={embedded ? "@container flex w-full flex-col gap-4" : "@container flex w-full flex-col gap-4 rounded-md border border-border bg-surface p-5 sm:p-6"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          {!embedded && <h2 className="text-section-title">{title}</h2>}
          <p className="text-label text-ink-muted">Type a name, the MRN, or the mobile number. Four digits of a phone number are enough.</p>
        </div>
        {canRegister && (
          <Link href="/patients/new" className={buttonClass("secondary", "sm")}>
            <UserPlus size={16} aria-hidden /> Add patient
          </Link>
        )}
      </div>

      <div className="relative">
        <Search size={20} aria-hidden className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          autoFocus
          autoComplete="off"
          aria-label="Find the patient"
          placeholder="Name, MRN or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-14 w-full rounded-md border border-border-strong bg-surface-sunken pr-4 pl-12 text-[17px] text-ink placeholder:text-ink-muted focus:bg-surface"
        />
      </div>

      {patients.isError ? (
        <Alert tone="critical" title="Could not load patients">
          {patients.error.message}
        </Alert>
      ) : searching ? (
        <ul aria-label="Searching" className={RESULT_GRID}>
          {[0, 1, 2, 3].map((i) => (
            <li key={i}>
              <Skeleton className="h-16 w-full" />
            </li>
          ))}
        </ul>
      ) : rows.length === 0 && term === "" ? (
        <p className="rounded-md border border-border bg-surface-sunken px-4 py-6 text-center text-label text-ink-muted">No patients registered yet.</p>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-md border border-border bg-surface-sunken px-4 py-8 text-center">
          <SearchX size={28} aria-hidden className="text-ink-muted" />
          <p>
            <span className="font-medium">No patient matches</span> <span className="text-ink-muted">&ldquo;{term}&rdquo;.</span>
          </p>
          <p className="text-label text-ink-muted">Check the spelling, or search by mobile number. If the patient is new, register them first.</p>
          {canRegister && (
            <Link href="/patients/new" className={buttonClass("secondary", "sm")}>
              <UserPlus size={16} aria-hidden /> Add patient
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-caption text-ink-muted" aria-live="polite">
            {term === "" ? "Recently added patients" : total > rows.length ? `Showing ${rows.length} of ${total}. Type more to narrow it down.` : `${total} ${total === 1 ? "patient" : "patients"} found`}
          </p>
          <ul aria-label={term === "" ? "Recently added patients" : "Patients found"} className={RESULT_GRID}>
            {rows.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onPick(p)}
                  className="group flex w-full items-center gap-4 rounded-md border border-border bg-surface px-4 py-3 text-left transition-colors hover:border-primary hover:bg-primary-soft"
                >
                  <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-pill bg-primary-soft text-label font-semibold text-primary group-hover:bg-surface">
                    {initials(p.fullName)}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-x-2">
                      <span className="truncate font-semibold">{p.fullName}</span>
                      {p.category !== "GENERAL" && <StatusPill tone="info">{CATEGORY_LABELS[p.category]}</StatusPill>}
                    </span>
                    <span className="text-label text-ink-muted">
                      {GENDER_LABELS[p.gender]}, {formatAge(p.dateOfBirth)}
                      {p.city ? `, ${p.city}` : ""}
                    </span>
                  </span>
                  <span className="hidden shrink-0 flex-col items-end @md:flex">
                    <span className="font-mono text-label">{p.mrn}</span>
                    <span className="font-mono text-label text-ink-muted">{formatPhone(p.phone)}</span>
                  </span>
                  <ChevronRight size={18} aria-hidden className="shrink-0 text-ink-muted group-hover:text-primary" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
