"use client";

import { useActiveDepartments } from "@/features/settings";
import { useStaffList } from "@/features/staff";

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

export function ReferralDepartmentOptions({
  current,
}: {
  current: { id: string; name: string | null } | null;
}) {
  const departments = useActiveDepartments();
  const rows = departments.data?.data ?? [];
  const hasCurrent = current && rows.some((d) => d.id === current.id);
  return (
    <>
      {current && !hasCurrent && <option value={current.id}>{current.name ?? current.id}</option>}
      {rows.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </>
  );
}

export function ReferralDoctorOptions({
  current,
  excludeDoctorId,
}: {
  current: { id: string; name: string | null } | null;
  excludeDoctorId: string;
}) {
  const doctors = useStaffList({ page: 1, pageSize: 100, staffType: "DOCTOR", isActive: true });
  const rows = (doctors.data?.data ?? []).filter((d) => d.id !== excludeDoctorId);
  const hasCurrent = current && rows.some((d) => d.id === current.id);
  return (
    <>
      {current && !hasCurrent && <option value={current.id}>{current.name ?? current.id}</option>}
      {rows.map((d) => (
        <option key={d.id} value={d.id}>
          {d.fullName}
          {d.specialty ? ` (${d.specialty})` : ""}
        </option>
      ))}
    </>
  );
}
