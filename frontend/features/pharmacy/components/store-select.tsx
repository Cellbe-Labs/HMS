"use client";

import { Field, Select } from "@/shared/components/field";
import { useStores } from "../hooks/use-stock-control";

// Which store stock comes from or goes into. The main store is "main"; an empty value is the
// caller's default (any store on a sale, the main store on a receipt). Only shown when the branch
// has more than the main store, so a single-store pharmacy sees no extra control.
export function StoreSelect({ id, value, onChange, emptyLabel, label = "Store", hint, className }: { id: string; value: string; onChange: (value: string) => void; emptyLabel: string; label?: string; hint?: string; className?: string }) {
  const stores = useStores();
  const rows = (stores.data ?? []).filter((s) => s.isActive);
  if (rows.length <= 1) return null;
  const select = (
    <Select id={id} aria-label={label} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {rows.map((s) => (
        <option key={s.id ?? "main"} value={s.id ?? "main"}>
          {s.name}
        </option>
      ))}
    </Select>
  );
  // With a hint it sits in a form field; without, bare (list toolbars).
  return hint ? (
    <Field label={label} htmlFor={id} hint={hint}>
      {select}
    </Field>
  ) : (
    select
  );
}
