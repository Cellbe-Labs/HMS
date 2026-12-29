"use client";

import { useState } from "react";
import { useDebouncedValue } from "./use-debounced-value";

// State for a server-searched pick-list: fetch only once the list has been opened, with the typed
// text debounced into `term` for the `?search=` query. Page size for pickers is PICKER_PAGE_SIZE.
//   const p = useAsyncPicker();
//   const doctors = useStaffList({ page: 1, pageSize: PICKER_PAGE_SIZE, search: p.term || undefined }, { enabled: p.opened });
//   <Combobox {...p.comboProps} options={...} loading={doctors.isFetching} />
export const PICKER_PAGE_SIZE = 20;

export function useAsyncPicker(delayMs = 300) {
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState(false);
  const term = useDebouncedValue(search.trim(), delayMs);
  return {
    search,
    term,
    opened,
    comboProps: {
      onSearchChange: setSearch,
      onOpenChange: (open: boolean) => {
        if (open) setOpened(true);
      },
    },
  };
}
