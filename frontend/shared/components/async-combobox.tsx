"use client";

import { useState, type Ref } from "react";
import { useAsyncPicker } from "@/shared/hooks/use-async-picker";
import { Combobox, type ComboboxOption } from "./combobox";

// A server-searched pick-list. Nothing is fetched until the list is opened; typing is debounced
// into `search` (send it as `?search=`), and the page size is 20 (PICKER_PAGE_SIZE). The caller
// supplies `useOptions`, a hook that runs the query (a TanStack Query hook from its feature) and maps
// the rows to options. It must pass `enabled` through to the query.
//   <AsyncCombobox id="bill-tariff" value={v} onChange={set}
//     useOptions={({ search, enabled }) => {
//       const q = useTariffs({ page: 1, pageSize: PICKER_PAGE_SIZE, search: search || undefined }, { enabled });
//       return { options: (q.data?.data ?? []).map((t) => ({ value: t.id, label: t.name })), isPending: q.isPending, isError: q.isError };
//     }} />
// Remembers the label of what was chosen, so the box still shows it after the search moves on;
// pass `selectedLabel` for a value already loaded with a record.

export interface AsyncOptionsResult {
  options: ComboboxOption[];
  isPending: boolean;
  isError?: boolean;
}

export interface AsyncComboboxProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  useOptions: (args: { search: string; enabled: boolean }) => AsyncOptionsResult;
  // Options placed first (for example "All" or a record's current value).
  extraOptions?: ComboboxOption[];
  onBlur?: () => void;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
  placeholder?: string;
  emptyMessage?: string;
  selectedLabel?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
  "aria-label"?: string;
}

export function AsyncCombobox({ useOptions, extraOptions = [], onChange, selectedLabel, emptyMessage, ...props }: AsyncComboboxProps) {
  const picker = useAsyncPicker();
  const [labels, setLabels] = useState<Record<string, string>>({});
  const found = useOptions({ search: picker.term, enabled: picker.opened });
  const options = [...extraOptions.filter((o) => !found.options.some((f) => f.value === o.value)), ...found.options];
  return (
    <Combobox
      {...props}
      options={options}
      loading={picker.opened && found.isPending}
      selectedLabel={selectedLabel ?? labels[props.value]}
      emptyMessage={found.isError ? "The list could not load. Try again." : (emptyMessage ?? (picker.term ? "Nothing matches. Try fewer letters." : "Nothing to choose yet."))}
      {...picker.comboProps}
      onChange={(next) => {
        const picked = options.find((o) => o.value === next);
        if (picked) setLabels((l) => ({ ...l, [next]: picked.label }));
        onChange(next);
      }}
    />
  );
}
