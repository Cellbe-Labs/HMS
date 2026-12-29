"use client";

import { AsyncCombobox } from "@/shared/components/async-combobox";
import { PICKER_PAGE_SIZE } from "@/shared/hooks/use-async-picker";
import { usePriceLists } from "../hooks/use-pricing";

function usePriceListOptions({ search, enabled }: { search: string; enabled: boolean }) {
  const q = usePriceLists({ page: 1, pageSize: PICKER_PAGE_SIZE, search: search || undefined, isActive: true }, enabled);
  return { options: (q.data?.data ?? []).map((l) => ({ value: l.id, label: l.name, caption: `${l.discountPercent}% off general price` })), isPending: q.isPending && enabled, isError: q.isError };
}

// Price lists in use, searched on the server once the list is opened. "General price" clears it.
export function PriceListPicker({ id, value, onChange, disabled }: { id: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  return (
    <AsyncCombobox
      id={id}
      value={value}
      onChange={onChange}
      disabled={disabled}
      placeholder="General price"
      extraOptions={[{ value: "", label: "General price" }]}
      emptyMessage="No price list matches."
      useOptions={usePriceListOptions}
    />
  );
}
