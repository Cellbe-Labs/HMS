"use client";

export interface RecordedAllergy {
  id: string;
  kind: string;
  allergen: string;
  severity: string;
}

export function matchAllergies(
  allergies: readonly RecordedAllergy[],
  medicines: readonly { medicine?: string }[],
) {
  const active = allergies.filter((a) => a.allergen.trim() !== "");
  const hitsByIndex = new Map<number, RecordedAllergy[]>();
  if (active.length === 0) return hitsByIndex;
  medicines.forEach((row, index) => {
    const med = (row.medicine ?? "").trim().toLowerCase();
    if (!med) return;
    const matched = active.filter((a) => {
      const needle = a.allergen.trim().toLowerCase();
      return med.includes(needle) || needle.includes(med);
    });
    if (matched.length > 0) hitsByIndex.set(index, matched);
  });
  return hitsByIndex;
}
