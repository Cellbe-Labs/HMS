"use client";

import { Search, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Alert } from "@/shared/components/alert";
import { buttonClass } from "@/shared/components/button";
import { StatusPill } from "@/shared/components/status-pill";
import { Skeleton } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { followAnchor, placeBelowOrAbove } from "@/shared/lib/floating";
import { formatAge, formatPhone, initials } from "@/shared/lib/format";
import { usePatientSearch } from "../hooks/use-patients";
import { CATEGORY_LABELS, GENDER_LABELS } from "../labels";

export interface PickedPatient {
  id: string;
  mrn: string;
  fullName: string;
  gender?: string;
}

// Find a patient by name, MRN or phone and pick one, for screens that start without a patient
// (a new bill, a booking). Results drop down under the box; opened before anything is typed it
// lists the newest patients, usually the one standing at the desk. Each result carries enough (age, sex, phone, category) to tell two people with one name apart.
// `embedded` drops the card frame and heading, for use inside a dialog that already has them.
export function PatientPicker({ title, onPick, embedded = false }: { title: string; onPick: (patient: PickedPatient) => void; embedded?: boolean }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const patients = usePatientSearch({ page: 1, pageSize: 8, search: term || undefined, sort: term ? undefined : "-createdAt" });
  const canRegister = usePermission("patients.create");
  const rows = patients.data?.data ?? [];
  const total = patients.data?.meta?.total ?? rows.length;
  // Rows kept from the previous search are not answers to this one.
  const searching = patients.isPending || patients.isPlaceholderData || search.trim() !== term;

  // Opened by a click, typing or the down arrow, not by focus alone: the box is focused on page
  // load and an open list would cover what is below it.
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [floatStyle, setFloatStyle] = useState<CSSProperties>({});
  useEffect(() => {
    if (!open) return;
    const place = () => {
      if (boxRef.current) setFloatStyle(placeBelowOrAbove(boxRef.current, { wanted: 360 }).style);
    };
    place();
    return followAnchor(place);
  }, [open]);

  const pick = (patient: PickedPatient) => {
    setOpen(false);
    onPick(patient);
  };
  // Up and down walk the results; Escape closes the list (and not the dialog around it).
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      boxRef.current?.querySelector("input")?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (!open) return setOpen(true);
    const options = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = at + (e.key === "ArrowDown" ? 1 : -1);
    if (next < 0) boxRef.current?.querySelector("input")?.focus();
    else options[Math.min(next, options.length - 1)]?.focus();
  };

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

      <div
        ref={boxRef}
        className="relative"
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <Search size={20} aria-hidden className="pointer-events-none absolute top-6 left-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          autoFocus
          autoComplete="off"
          aria-label="Find the patient"
          aria-expanded={open}
          placeholder="Name, MRN or phone"
          value={search}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
          }}
          className="h-12 w-full rounded-md border border-border-strong bg-surface-sunken pr-4 pl-12 text-ink placeholder:text-ink-muted focus:bg-surface"
        />
        {open && (
          <div
            ref={listRef}
            style={floatStyle}
            // Keeps focus in the box, so a click on a result is not lost to the list closing.
            onMouseDown={(e) => e.preventDefault()}
            className="z-50 overflow-y-auto rounded-md border border-border bg-surface shadow-overlay"
          >
            {patients.isError ? (
              <div className="p-2">
                <Alert tone="critical" title="Could not load patients">
                  {patients.error.message}
                </Alert>
              </div>
            ) : searching ? (
              <ul aria-label="Searching" className="flex flex-col gap-2 p-2">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <Skeleton className="h-10 w-full" />
                  </li>
                ))}
              </ul>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-start gap-2 px-4 py-3">
                {term === "" ? (
                  <p className="text-label text-ink-muted">No patients registered yet.</p>
                ) : (
                  <>
                    <p>
                      <span className="font-medium">No patient matches</span> <span className="text-ink-muted">&ldquo;{term}&rdquo;.</span>
                    </p>
                    <p className="text-label text-ink-muted">Check the spelling, or search by mobile number.</p>
                  </>
                )}
                {canRegister && (
                  <Link href="/patients/new" className={buttonClass("secondary", "sm")}>
                    <UserPlus size={16} aria-hidden /> Add patient
                  </Link>
                )}
              </div>
            ) : (
              <>
                <p className="border-b border-border px-4 py-1.5 text-caption text-ink-muted" aria-live="polite">
                  {term === "" ? "Recently added patients" : total > rows.length ? `Showing ${rows.length} of ${total}. Type more to narrow it down.` : `${total} ${total === 1 ? "patient" : "patients"} found`}
                </p>
                <ul aria-label={term === "" ? "Recently added patients" : "Patients found"} className="divide-y divide-border">
                  {rows.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => pick(p)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-primary-soft focus-visible:bg-primary-soft">
                        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-pill bg-primary-soft text-caption font-semibold text-primary">
                          {initials(p.fullName)}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex items-center gap-2">
                            <span className="truncate font-semibold">{p.fullName}</span>
                            {p.category !== "GENERAL" && <StatusPill tone="info">{CATEGORY_LABELS[p.category]}</StatusPill>}
                          </span>
                          <span className="truncate text-caption text-ink-muted">
                            {GENDER_LABELS[p.gender]}, {formatAge(p.dateOfBirth)}
                            {p.city ? `, ${p.city}` : ""}
                          </span>
                        </span>
                        <span className="hidden shrink-0 flex-col items-end @md:flex">
                          <span className="font-mono text-label">{p.mrn}</span>
                          <span className="font-mono text-caption text-ink-muted">{formatPhone(p.phone)}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
