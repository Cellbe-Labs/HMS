import { StatusPill, type Tone } from "@/shared/components/status-pill";
import type { DoctorPresence } from "../types";

// Whether a doctor is in today, from HR check-in and check-out: a word and a tone, never colour
// alone. Not in yet is a warning, not critical: booking still goes ahead.
export const DOCTOR_PRESENCE: Record<DoctorPresence, { label: string; tone: Tone }> = {
  PRESENT: { label: "In", tone: "success" },
  LEFT: { label: "Left for the day", tone: "neutral" },
  NOT_IN_YET: { label: "Not in yet", tone: "warning" },
  ON_LEAVE: { label: "On leave", tone: "neutral" },
};

export function DoctorPresencePill({ presence }: { presence: DoctorPresence | null | undefined }) {
  if (!presence) return null;
  const { label, tone } = DOCTOR_PRESENCE[presence];
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

// "4 booked, 1 walk-in": today's load beside the presence word.
export function bookedLine(d: { booked: number; walkIns: number }) {
  return `${d.booked} booked${d.walkIns ? `, ${d.walkIns} walk-in${d.walkIns === 1 ? "" : "s"}` : ""}`;
}
