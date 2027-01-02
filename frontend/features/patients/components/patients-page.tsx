"use client";

import { SlidersHorizontal, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, buttonClass } from "@/shared/components/button";
import { DataTable, type Column } from "@/shared/components/data-table";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatAge, formatDateTime, formatPhone } from "@/shared/lib/format";
import { useSessionInfo } from "@/shared/lib/session-context";
import { Input, Select } from "@/shared/components/field";
import { StatusPill } from "@/shared/components/status-pill";
import { usePatientSearch } from "../hooks/use-patients";
import { BLOOD_GROUP_LABELS, CATEGORY_LABELS, GENDER_LABELS } from "../labels";
import { PATIENT_CATEGORIES, type BloodGroup, type Gender, type PatientCategory, type PatientSummary } from "../types";

const SEX = { MALE: "M", FEMALE: "F", OTHER: "O", UNKNOWN: "Sex unknown" } as const;

export function PatientsPage() {
  const router = useRouter();
  const { hospital } = useSessionInfo();
  const canRegister = usePermission("patients.create");
  const list = useListState({ filters: { category: "", gender: "", bloodGroup: "", city: "", registeredFrom: "", registeredTo: "" } });
  const city = useDebouncedValue(list.filters.city.trim());
  const patients = usePatientSearch({ ...list.query, category: (list.filters.category || undefined) as PatientCategory | undefined,
    gender: (list.filters.gender || undefined) as Gender | undefined,
    bloodGroup: (list.filters.bloodGroup || undefined) as BloodGroup | undefined,
    city: city || undefined,
    registeredFrom: list.filters.registeredFrom || undefined,
    registeredTo: list.filters.registeredTo || undefined,
  });

  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = Object.values(list.filters).filter(Boolean).length;
  const showFilters = filtersOpen || activeFilters > 0;

  const columns: Column<PatientSummary>[] = [
    { key: "mrn", header: "MRN", sortKey: "mrn", cell: (p) => <span className="font-mono">{p.mrn}</span> },
    {
      key: "name",
      header: "Patient",
      sortKey: "fullName",
      cell: (p) => (
        <Link href={`/patients/${p.id}`} className="font-semibold text-ink hover:text-primary hover:underline">
          {p.fullName}
        </Link>
      ),
    },
    {
      key: "sexAge",
      header: "Sex · Age",
      cell: (p) => (
        <span className="text-ink-muted">
          {SEX[p.gender]} · {formatAge(p.dateOfBirth)}
          {p.dobIsEstimated && " (est.)"}
        </span>
      ),
    },
    { key: "phone", header: "Phone", cell: (p) => <span className="font-mono">{formatPhone(p.phone)}</span> },
    { key: "category", header: "Category", cell: (p) => (p.category === "GENERAL" ? <span className="text-ink-muted">General</span> : <StatusPill tone="info">{CATEGORY_LABELS[p.category]}</StatusPill>) },
    { key: "city", header: "City", cell: (p) => p.city ?? <span className="text-ink-muted">—</span> },
    {
      key: "registered",
      header: "Registered",
      sortKey: "createdAt",
      cell: (p) => <span className="font-mono text-label">{formatDateTime(p.createdAt, hospital.timezone)}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title="Patients"
        description={list.debouncedSearch || list.sort ? undefined : "Newest registrations first"}
        actions={
          canRegister && (
            <Link href="/patients/new" className={buttonClass("primary")}>
              <UserPlus size={18} aria-hidden /> Register patient
            </Link>
          )
        }
      />
      <DataTable
        caption="Patients"
        columns={columns}
        rows={patients.data?.data}
        rowKey={(p) => p.id}
        rowHref={(p) => `/patients/${p.id}`}
        loading={patients.isPending}
        busy={patients.isPlaceholderData}
        error={patients.error?.message}
        sort={list.sort}
        onSortChange={list.setSort}
        pagination={patients.data && { ...patients.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No patient matches. Check the spelling or search by phone number." : "No patients registered yet."}
        toolbar={
          <div className="flex w-full flex-wrap items-end gap-3">
          <form
            role="search"
            className="w-full max-w-sm"
            onSubmit={(e) => {
              e.preventDefault();
              // Enter on an exact single match opens it straight away.
              const only = patients.data?.data.length === 1 ? patients.data.data[0] : null;
              if (only && list.debouncedSearch) router.push(`/patients/${only.id}`);
            }}
          >
            <SearchInput label="Search patients" placeholder="Name, phone number or MRN" value={list.search} onChange={list.setSearch} />
          </form>
          <Button variant="secondary" aria-expanded={showFilters} aria-controls="patient-filters" onClick={() => setFiltersOpen(!showFilters)}>
            <SlidersHorizontal size={18} aria-hidden /> Filters{activeFilters > 0 ? ` (${activeFilters})` : ""}
          </Button>
          {showFilters && (
          <div id="patient-filters" className="flex w-full flex-wrap items-end gap-3">
          <Select aria-label="Category" className="max-w-56" value={list.filters.category} onChange={(e) => list.setFilter("category", e.target.value)}>
            <option value="">All categories</option>
            {PATIENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
          <Select aria-label="Gender" className="max-w-40" value={list.filters.gender} onChange={(e) => list.setFilter("gender", e.target.value)}>
            <option value="">Any gender</option>
            {(["MALE", "FEMALE", "OTHER", "UNKNOWN"] as const).map((g) => (
              <option key={g} value={g}>
                {GENDER_LABELS[g]}
              </option>
            ))}
          </Select>
          <Select aria-label="Blood group" className="max-w-40" value={list.filters.bloodGroup} onChange={(e) => list.setFilter("bloodGroup", e.target.value)}>
            <option value="">Any blood group</option>
            {(Object.keys(BLOOD_GROUP_LABELS) as BloodGroup[]).map((b) => (
              <option key={b} value={b}>
                {BLOOD_GROUP_LABELS[b]}
              </option>
            ))}
          </Select>
          <Input aria-label="City" placeholder="City" className="max-w-40" value={list.filters.city} onChange={(e) => list.setFilter("city", e.target.value)} />
          <label className="flex flex-col gap-1 text-label text-ink-muted">
            Registered from
            <Input aria-label="Registered from" type="date" className="w-44" value={list.filters.registeredFrom} max={list.filters.registeredTo || undefined} onChange={(e) => list.setFilter("registeredFrom", e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-label text-ink-muted">
            Registered to
            <Input aria-label="Registered to" type="date" className="w-44" value={list.filters.registeredTo} min={list.filters.registeredFrom || undefined} onChange={(e) => list.setFilter("registeredTo", e.target.value)} />
          </label>
          </div>
          )}
          </div>
        }
      />
    </>
  );
}
