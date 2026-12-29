"use client";

import { Checkbox } from "@/shared/components/field";

// Bill the patient's insurer, TPA or company: the API takes the payer from the patient's tariff.
// Used by the counter sale and the prescription dispense, so both say the same thing.
export function PayerToggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Checkbox
      id={id}
      label="Bill the patient's insurer, TPA or company"
      description="The bill carries the payer's share from the patient's tariff; the invoice shows what is covered and what the patient pays."
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
