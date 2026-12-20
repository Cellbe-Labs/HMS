"use client";

import { useState } from "react";
import { toSortParam, type SortState } from "@/shared/components/data-table";
import { useDebouncedValue } from "./use-debounced-value";

// useListState: everything a paginated list page keeps track of (page, search, filters, sort),
// in one place. Changing the search, a filter or the sort goes back to page 1.
//
//   const list = useListState({ filters: { kind: "" } });
//   const departments = useDepartments({ ...list.query, kind: list.filters.kind || undefined });
//   <SearchInput value={list.search} onChange={list.setSearch} ... />
//   <DataTable sort={list.sort} onSortChange={list.setSort}
//              pagination={departments.data && { ...departments.data.meta, onPageChange: list.setPage }} ... />
export function useListState<F extends Record<string, string> = Record<string, never>>({
  pageSize = 25,
  filters: initialFilters = {} as F,
  sort: initialSort = null,
}: { pageSize?: number; filters?: F; sort?: SortState | null } = {}) {
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<F>(initialFilters);
  const [sort, setSortValue] = useState<SortState | null>(initialSort);
  const debouncedSearch = useDebouncedValue(search.trim());
  // The page belongs to the search it was chosen for: a new (debounced) search starts at page 1
  // in the same render, so typing never fetches page 1 of the old search on the way.
  const [paged, setPaged] = useState({ page: 1, search: "" });
  const page = paged.search === debouncedSearch ? paged.page : 1;
  // Asking for the page already shown keeps the same state, so the DataTable page clamp cannot loop.
  const setPage = (next: number) =>
    setPaged((current) => (current.page === next && current.search === debouncedSearch ? current : { page: next, search: debouncedSearch }));

  return {
    page,
    setPage,
    search,
    setSearch,
    // The search actually sent to the API (trimmed, after typing pauses).
    debouncedSearch,
    filters,
    setFilter: <K extends keyof F>(name: K, value: F[K]) => {
      setFilters((current) => ({ ...current, [name]: value }));
      setPage(1);
    },
    sort,
    setSort: (next: SortState | null) => {
      setSortValue(next);
      setPage(1);
    },
    // Page, size, search and sort, ready to spread into a list hook's query.
    query: { page, pageSize, search: debouncedSearch || undefined, sort: toSortParam(sort) },
  };
}
