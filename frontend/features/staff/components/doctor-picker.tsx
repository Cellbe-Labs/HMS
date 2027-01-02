"use client";

import { useState, type Ref } from "react";
import { Combobox, type ComboboxOption } from "@/shared/components/combobox";
import { PICKER_PAGE_SIZE, useAsyncPicker } from "@/shared/hooks/use-async-picker";
import { useStaffList } from "../hooks/use-staff";

// Active doctors, found by name as the user types (20 per search, nothing fetched until the list
// is opened). `valueKind` says what the form stores: the staff record id, or the doctor's login
// (user id, for fields that name a user; doctors without a login are then not offered).
// Pass `selectedLabel` when the current value is a loaded record's doctor.
export function DoctorPicker({
  id,
  value,
  onChange,
  onBlur,
  name,
  invalid,
  disabled,
  ref,
  valueKind = "staff",
  excludeId,
  includeInactive = false,
  selectedLabel,
  placeholder = "Type a doctor's name",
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
  valueKind?: "staff" | "user";
  // A staff id to leave out (the referring doctor).
  excludeId?: string;
  // Also offer doctors marked inactive, shown with "Inactive" (a referral may name one).
  includeInactive?: boolean;
  selectedLabel?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const picker = useAsyncPicker();
  const [labels, setLabels] = useState<Record<string, string>>({});
  const doctors = useStaffList(
    { page: 1, pageSize: PICKER_PAGE_SIZE, staffType: "DOCTOR", isActive: includeInactive ? undefined : true, sort: "fullName", search: picker.term || undefined },
    { enabled: picker.opened },
  );
  const options: ComboboxOption[] = (doctors.data?.data ?? [])
    .filter((d) => d.id !== excludeId && (valueKind === "staff" || d.userId))
    .map((d) => ({
      value: valueKind === "user" ? d.userId! : d.id,
      label: d.fullName,
      caption: [d.specialty, d.isActive ? null : "Inactive"].filter(Boolean).join(" · ") || undefined,
    }));
  return (
    <Combobox
      id={id}
      value={value}
      name={name}
      ref={ref}
      invalid={invalid}
      disabled={disabled}
      aria-label={ariaLabel}
      onBlur={onBlur}
      options={options}
      loading={picker.opened && doctors.isPending} error={doctors.error?.message}
      placeholder={placeholder}
      selectedLabel={selectedLabel ?? labels[value]}
      emptyMessage={
        doctors.isError
          ? "The list of doctors could not load."
          : picker.term
            ? "No doctor matches. Try fewer letters."
            : valueKind === "user"
              ? "No active doctor has a login yet. Create one from the staff profile."
              : "No active doctor yet."
      }
      {...picker.comboProps}
      onChange={(next) => {
        const picked = options.find((o) => o.value === next);
        if (picked) setLabels((l) => ({ ...l, [next]: picked.label }));
        onChange(next);
      }}
    />
  );
}
