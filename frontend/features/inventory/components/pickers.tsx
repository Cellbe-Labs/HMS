"use client";

import { useState, type Ref } from "react";
import { Select } from "@/shared/components/field";
import { Combobox, type ComboboxOption } from "@/shared/components/combobox";
import { PICKER_PAGE_SIZE, useAsyncPicker } from "@/shared/hooks/use-async-picker";
import { useItemChoices, useLocationChoices, useSupplierChoices } from "../hooks/use-inventory";

interface PickerProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
  placeholder?: string;
  // Names the current value before the list has been opened (an edited record).
  selectedLabel?: string;
}

// Server-searched pick-lists: 20 per search, nothing fetched until the list is opened.
function usePicked(onChange: (v: string) => void, selectedLabel: string | undefined, value: string) {
  const picker = useAsyncPicker();
  const [labels, setLabels] = useState<Record<string, string>>({});
  return {
    picker,
    selectedLabel: selectedLabel ?? labels[value],
    choose: (options: ComboboxOption[]) => (next: string) => {
      const o = options.find((x) => x.value === next);
      if (o) setLabels((l) => ({ ...l, [next]: o.label }));
      onChange(next);
    },
  };
}

export function ItemPicker({ selectedLabel, onChange, placeholder = "Type an item name or code", ...rest }: PickerProps) {
  const p = usePicked(onChange, selectedLabel, rest.value);
  const items = useItemChoices({ search: p.picker.term || undefined, enabled: p.picker.opened });
  const options = (items.data?.data ?? []).map((i) => ({ value: i.id, label: i.name, caption: `${i.code} · ${i.unit}` }));
  return (
    <Combobox {...rest} options={options} placeholder={placeholder} loading={p.picker.opened && items.isPending} error={items.error?.message} selectedLabel={p.selectedLabel} emptyMessage="No item matches. Try fewer letters." {...p.picker.comboProps} onChange={p.choose(options)} />
  );
}

export function SupplierPicker({ selectedLabel, onChange, placeholder = "Type a supplier name", ...rest }: PickerProps) {
  const p = usePicked(onChange, selectedLabel, rest.value);
  const suppliers = useSupplierChoices({ search: p.picker.term || undefined, enabled: p.picker.opened });
  const options = (suppliers.data?.data ?? []).map((s) => ({ value: s.id, label: s.name }));
  return (
    <Combobox {...rest} options={options} placeholder={placeholder} loading={p.picker.opened && suppliers.isPending} error={suppliers.error?.message} selectedLabel={p.selectedLabel} emptyMessage="No supplier matches. Try fewer letters." {...p.picker.comboProps} onChange={p.choose(options)} />
  );
}

export function LocationPicker({ selectedLabel, onChange, placeholder = "Type a place name", ...rest }: PickerProps) {
  const p = usePicked(onChange, selectedLabel, rest.value);
  const locations = useLocationChoices({ search: p.picker.term || undefined, enabled: p.picker.opened });
  const options = (locations.data?.data ?? []).map((l) => ({ value: l.id, label: l.name, caption: l.code }));
  return (
    <Combobox {...rest} options={options} placeholder={placeholder} loading={p.picker.opened && locations.isPending} error={locations.error?.message} selectedLabel={p.selectedLabel} emptyMessage="No place matches. Try fewer letters." {...p.picker.comboProps} onChange={p.choose(options)} />
  );
}

export { PICKER_PAGE_SIZE };

// A toolbar filter: a native select whose 20 places load the first time it is focused.
export function LocationFilter({ value, onChange, label = "Filter by location" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const [opened, setOpened] = useState(false);
  const locations = useLocationChoices({ enabled: opened });
  const rows = locations.data?.data ?? [];
  return (
    <Select aria-label={label} className="max-w-52" value={value} onFocus={() => setOpened(true)} onMouseDown={() => setOpened(true)} onChange={(e) => onChange(e.target.value)}>
      <option value="">All locations</option>
      {value && !rows.some((l) => l.id === value) && <option value={value}>Selected place</option>}
      {rows.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </Select>
  );
}
