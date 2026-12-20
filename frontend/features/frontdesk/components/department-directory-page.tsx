"use client";

import { useDepartments, type Department } from "@/features/settings";
import { DataTable, type Column } from "@/shared/components/data-table";
import { Select } from "@/shared/components/field";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatPhone } from "@/shared/lib/format";

type Kind = Department["kind"];

const KIND_LABELS: Record<Kind, string> = {
  CLINICAL: "Clinical",
  DIAGNOSTIC: "Diagnostic",
  SUPPORT: "Support",
  ADMINISTRATIVE: "Administrative",
};

// A missing detail: a muted dash with a word for screen readers.
const notSet = (
  <span className="text-ink-muted">
    <span aria-hidden>—</span>
    <span className="sr-only">Not set</span>
  </span>
);

// Read-only reception lookup: where each active department is, when its OPD runs and how to call
// its desk. The list is paginated and searched on the API. Details are kept in Settings, Departments.
export function DepartmentDirectoryPage() {
  const list = useListState({ filters: { kind: "" }, sort: { key: "name", direction: "asc" } });
  const departments = useDepartments({ ...list.query, isActive: true, kind: (list.filters.kind as Kind) || undefined });
  const filtered = Boolean(list.debouncedSearch || list.filters.kind);

  const columns: Column<Department>[] = [
    {
      key: "name",
      header: "Department",
      sortKey: "name",
      cell: (d) => (
        <div className="min-w-40">
          <div className="font-semibold">{d.name}</div>
          <div className="text-sm text-ink-muted">
            <span className="font-mono">{d.code}</span> · {KIND_LABELS[d.kind]}
          </div>
        </div>
      ),
    },
    {
      key: "where",
      header: "Where",
      cell: (d) => (d.floor || d.wing ? [d.floor, d.wing].filter(Boolean).join(", ") : notSet),
    },
    { key: "timings", header: "OPD timings", cell: (d) => (d.opdTimings ? <span className="font-mono text-sm">{d.opdTimings}</span> : notSet) },
    {
      key: "phone",
      header: "Desk phone",
      cell: (d) =>
        d.phone ? (
          <a href={`tel:${d.phone}`} className="whitespace-nowrap font-mono text-primary underline-offset-2 hover:underline" aria-label={`Call ${d.name} desk, ${formatPhone(d.phone)}`}>
            {formatPhone(d.phone)}
          </a>
        ) : (
          notSet
        ),
    },
  ];

  return (
    <>
      <PageHeader title="Department directory" description="Where to send a visitor, OPD timings and the desk phone of each department" />
      <DataTable
        caption="Department directory"
        columns={columns}
        rows={departments.data?.data}
        rowKey={(d) => d.id}
        loading={departments.isPending}
        busy={departments.isPlaceholderData}
        error={departments.error?.message}
        onRetry={() => departments.refetch()}
        sort={list.sort}
        onSortChange={list.setSort}
        pagination={departments.data && { ...departments.data.meta, onPageChange: list.setPage }}
        emptyMessage={filtered ? "No departments match these filters." : "No departments yet. An administrator adds them in Settings, Departments."}
        toolbar={
          <>
            <SearchInput label="Search departments" placeholder="Search by name or code" value={list.search} onChange={list.setSearch} />
            <Select aria-label="Filter by type" className="w-full sm:max-w-48" value={list.filters.kind} onChange={(e) => list.setFilter("kind", e.target.value)}>
              <option value="">All types</option>
              {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </>
        }
      />
    </>
  );
}
