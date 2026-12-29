"use client";

import type { Ref } from "react";
import { AsyncCombobox } from "@/shared/components/async-combobox";
import type { ComboboxOption } from "@/shared/components/combobox";
import { useDepartmentOptions } from "../hooks/use-settings";

function useDepartmentChoices({ search, enabled }: { search: string; enabled: boolean }) {
  const q = useDepartmentOptions({ search, enabled });
  return { options: (q.data?.data ?? []).map((d) => ({ value: d.id, label: d.name, caption: d.code })), isPending: q.isPending, isError: q.isError };
}

// Active departments, found by name or code as the user types (20 per search, nothing fetched until
// the list is opened). `noneLabel` adds a first option with the empty value ("None", "No department");
// leave it out for a required field. Pass `current` to keep a department that is no longer active (or
// is not in the first 20) shown by name.
export function DepartmentPicker({
  id,
  value,
  onChange,
  onBlur,
  name,
  invalid,
  disabled,
  ref,
  noneLabel,
  current,
  placeholder = "Type a department",
  "aria-label": ariaLabel,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  invalid?: boolean;
  disabled?: boolean;
  ref?: Ref<HTMLInputElement>;
  noneLabel?: string;
  current?: { id: string; name: string | null } | null;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const extra: ComboboxOption[] = noneLabel ? [{ value: "", label: noneLabel }] : [];
  return (
    <AsyncCombobox
      id={id}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      name={name}
      invalid={invalid}
      disabled={disabled}
      ref={ref}
      aria-label={ariaLabel}
      placeholder={placeholder}
      extraOptions={extra}
      selectedLabel={current && current.id === value ? (current.name ?? undefined) : undefined}
      emptyMessage="No department matches."
      useOptions={useDepartmentChoices}
    />
  );
}
