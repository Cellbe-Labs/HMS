"use client";

import { useDepartments, type Department } from "@/features/settings";
import { DataTable, type Column } from "@/shared/components/data-table";
import { PageHeader } from "@/shared/components/page-header";
import { SearchInput } from "@/shared/components/search-input";
import { useListState } from "@/shared/hooks/use-list-state";
import { formatPhone } from "@/shared/lib/format";

const notSet = <span className="text-ink-muted">Not set</span>;

// Read-only: where each active department is, when its OPD runs and how to call its desk.
// Details are kept in Settings, Departments.
export function DepartmentDirectoryPage() {
  const list = useListState();
  const departments = useDepartments({ ...list.query, isActive: true });

  const columns: Column<Department>[] = [
    { key: "name", header: "Department", sortKey: "name", cell: (d) => <span className="font-semibold">{d.name}</span> },
    {
      key: "where",
      header: "Where",
      cell: (d) => (d.floor || d.wing ? [d.floor, d.wing].filter(Boolean).join(", ") : notSet),
    },
    { key: "timings", header: "OPD timings", cell: (d) => d.opdTimings ?? notSet },
    { key: "phone", header: "Desk phone", cell: (d) => (d.phone ? <span className="font-mono">{formatPhone(d.phone)}</span> : notSet) },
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
        sort={list.sort}
        onSortChange={list.setSort}
        pagination={departments.data && { ...departments.data.meta, onPageChange: list.setPage }}
        emptyMessage={list.debouncedSearch ? "No departments match this search." : "No departments yet. An administrator adds them in Settings."}
        toolbar={<SearchInput label="Search departments" placeholder="Search by name or code" value={list.search} onChange={list.setSearch} />}
      />
    </>
  );
}
