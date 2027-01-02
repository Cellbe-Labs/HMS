"use client";

import { ChevronRight, Search, SearchX } from "lucide-react";
import { useState } from "react";
import { useAdmissions } from "@/features/ipd";
import { Alert } from "@/shared/components/alert";
import { SkeletonList } from "@/shared/components/skeleton";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";

// Find the admitted patient on this page (name, MRN, phone or admission number), so the ward
// can order medicines without leaving to the inpatient list first.
export function AdmissionSearch({ onPick }: { onPick: (admissionId: string) => void }) {
  const [search, setSearch] = useState("");
  const term = useDebouncedValue(search.trim());
  const found = useAdmissions({ status: "ADMITTED", search: term || undefined, page: 1, pageSize: 8 });

  return (
    <section aria-label="Whose medicines?" className="@container flex w-full flex-col gap-4 rounded-md border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-section-title">Whose medicines?</h2>
        <p className="text-label text-ink-muted">Choose the admitted patient. Their ward, bed and allergies come with the admission.</p>
      </div>
      <div className="relative">
        <Search size={20} aria-hidden className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-ink-muted" />
        <input
          type="search"
          autoFocus
          autoComplete="off"
          aria-label="Find the admitted patient"
          placeholder="Name, MRN, phone or admission number"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-12 w-full rounded-md border border-border-strong bg-surface-sunken pr-4 pl-12 text-ink placeholder:text-ink-muted focus:bg-surface"
        />
      </div>
      {found.loading ? (
        <SkeletonList rows={3} label="Searching admitted patients" />
      ) : found.error ? (
        <Alert tone="critical" title="Search did not work">
          {found.error}
        </Alert>
      ) : found.admissions.length === 0 ? (
        <p className="flex items-center justify-center gap-2 rounded-md border border-border bg-surface-sunken px-4 py-6 text-label text-ink-muted">
          <SearchX size={20} aria-hidden /> {term ? <>No admitted patient matches &ldquo;{term}&rdquo;.</> : "No patient is admitted right now."}
        </p>
      ) : (
        <ul aria-label="Admitted patients" className="grid gap-2 @3xl:grid-cols-2">
          {found.admissions.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                onClick={() => onPick(a.id)}
                className="group flex w-full items-center gap-4 rounded-md border border-border bg-surface px-4 py-3 text-left transition-colors hover:border-primary hover:bg-primary-soft"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{a.patientName}</span>
                  <span className="text-label text-ink-muted">
                    {a.wardName}, bed <span className="font-mono">{a.bedCode}</span>
                  </span>
                </span>
                <span className="hidden shrink-0 flex-col items-end @md:flex">
                  <span className="font-mono text-label">{a.uhid}</span>
                  <span className="font-mono text-label text-ink-muted">{a.admissionNumber}</span>
                </span>
                <ChevronRight size={18} aria-hidden className="shrink-0 text-ink-muted group-hover:text-primary" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
