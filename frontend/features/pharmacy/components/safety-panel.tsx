"use client";

import { useState } from "react";
import { Alert } from "@/shared/components/alert";
import { Field, Input, Select } from "@/shared/components/field";
import { StatusPill } from "@/shared/components/status-pill";
import { useSafetyCheck } from "../hooks/use-safety";
import {
  FOOD_ADVICE_LABEL,
  SAFETY_KIND_LABEL,
  SAFETY_SOURCE_LABEL,
  SEVERITY_INFO,
  type FoodAdvice,
  type PharmacySafetyCheckItemInput,
  type PharmacySafetyWarning,
} from "../safety-types";

export interface LineCounselling {
  howToTake: string;
  foodAdvice: string;
  warnings: string;
}

// Merges the warnings found on screen with those the API gave on a refusal.
export function mergeSafety(live: PharmacySafetyWarning[], fromApi: PharmacySafetyWarning[] | null) {
  const seen = new Set<string>();
  return [...live, ...(fromApi ?? [])].filter((w) => {
    const key = `${w.kind}|${w.medicineId}|${w.otherMedicine ?? ""}|${w.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Interaction, duplicate-therapy, dose, pregnancy and age warnings for the basket, with the reason
// to go ahead when one is blocking (MAJOR or CONTRAINDICATED). Warnings of lower severity inform only.
export function SafetyPanel({
  patientId,
  visitId,
  items,
  apiWarnings,
  reason,
  onReasonChange,
  error,
}: {
  patientId: string | null;
  visitId?: string | null;
  items: PharmacySafetyCheckItemInput[];
  apiWarnings: PharmacySafetyWarning[] | null;
  reason: string;
  onReasonChange: (value: string) => void;
  error?: string;
}) {
  const body = items.length > 0 ? { patientId, visitId: visitId ?? null, items } : null;
  const check = useSafetyCheck(body);
  const warnings = mergeSafety(check.data ?? [], apiWarnings);
  const blocking = warnings.some((w) => w.blocking);
  if (warnings.length === 0) return null;

  return (
    <section aria-label="Medicine safety checks" className={`flex flex-col gap-3 rounded-sm border p-3 ${blocking ? "border-critical" : "border-border"}`}>
      <Alert tone={blocking ? "critical" : "warning"} title={blocking ? "Check before giving these medicines" : "Things to know before giving these medicines"}>
        <ul className="mt-1 flex flex-col gap-2">
          {warnings.map((w) => (
            <li key={`${w.kind}-${w.medicineId}-${w.otherMedicine ?? ""}`} className="flex flex-col gap-1">
              <span className="flex flex-wrap items-center gap-2">
                <StatusPill tone={SEVERITY_INFO[w.severity].tone}>{SEVERITY_INFO[w.severity].label}</StatusPill>
                <span className="font-semibold">{SAFETY_KIND_LABEL[w.kind]}</span>
                <span className="text-caption text-ink-muted">
                  {w.medicine}
                  {w.otherMedicine && ` and ${w.otherMedicine}`} ({SAFETY_SOURCE_LABEL[w.source]})
                </span>
              </span>
              <span>{w.message}</span>
            </li>
          ))}
        </ul>
      </Alert>
      {blocking && (
        <Field label="Reason to go ahead anyway" htmlFor="safety-override" required error={error} hint="Kept in the audit log with the sale.">
          <Input id="safety-override" invalid={!!error} value={reason} onChange={(e) => onReasonChange(e.target.value)} placeholder="e.g. Doctor confirmed, dose is monitored" />
        </Field>
      )}
    </section>
  );
}

// How to take each medicine in the basket, printed on its label. One short block per distinct medicine.
export function CounsellingFields({
  medicines,
  value,
  onChange,
}: {
  medicines: { id: string; name: string }[];
  value: Record<string, LineCounselling>;
  onChange: (next: Record<string, LineCounselling>) => void;
}) {
  const [open, setOpen] = useState(false);
  const unique = [...new Map(medicines.map((m) => [m.id, m])).values()];
  if (unique.length === 0) return null;
  const set = (id: string, patch: Partial<LineCounselling>) =>
    onChange({ ...value, [id]: { ...value[id], ...patch } as LineCounselling });

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-sm border border-border">
      <summary className="cursor-pointer px-3 py-2 text-label font-medium text-ink">Counselling for the label (optional)</summary>
      <div className="flex flex-col gap-4 border-t border-border p-3">
        {unique.map((m) => {
          const c = value[m.id];
          return (
            <fieldset key={m.id} className="grid gap-3 sm:grid-cols-3">
              <legend className="mb-1 text-label font-semibold text-ink">{m.name}</legend>
              <Field label="How to take" htmlFor={`counsel-${m.id}-how`}>
                <Input id={`counsel-${m.id}-how`} value={c?.howToTake ?? ""} maxLength={200} placeholder="e.g. 1 tablet twice a day for 5 days" onChange={(e) => set(m.id, { howToTake: e.target.value })} />
              </Field>
              <Field label="With food" htmlFor={`counsel-${m.id}-food`}>
                <Select id={`counsel-${m.id}-food`} value={c?.foodAdvice ?? ""} onChange={(e) => set(m.id, { foodAdvice: e.target.value })}>
                  <option value="">Not said</option>
                  {(Object.keys(FOOD_ADVICE_LABEL) as FoodAdvice[]).map((k) => (
                    <option key={k} value={k}>
                      {FOOD_ADVICE_LABEL[k]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Warnings" htmlFor={`counsel-${m.id}-warn`}>
                <Input id={`counsel-${m.id}-warn`} value={c?.warnings ?? ""} maxLength={300} placeholder="e.g. May cause drowsiness" onChange={(e) => set(m.id, { warnings: e.target.value })} />
              </Field>
            </fieldset>
          );
        })}
      </div>
    </details>
  );
}
