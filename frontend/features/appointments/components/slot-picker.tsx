"use client";

import { PanelLoader } from "@/shared/components/skeleton";
import { useMinimumLoading } from "@/shared/hooks/use-minimum-loading";
import { useSlots } from "../hooks/use-appointments";
import type { Slot } from "../types";

// Slots fall into the parts of the day the desk talks in ("a morning slot").
const PARTS = [
  { label: "Morning", until: "12:00" },
  { label: "Afternoon", until: "17:00" },
  { label: "Evening", until: "24:00" },
] as const;

function byPart(slots: Slot[]) {
  return PARTS.map((part, i) => ({
    label: part.label,
    slots: slots.filter((s) => s.time < part.until && (i === 0 || s.time >= PARTS[i - 1].until)),
  })).filter((g) => g.slots.length > 0);
}

// A doctor's slots on a day as buttons, grouped Morning / Afternoon / Evening: free ones can be
// chosen; taken and past ones say so in words and cannot be.
export function SlotPicker({ doctorId, date, value, onChange }: { doctorId: string; date: string; value: string; onChange: (time: string) => void }) {
  const slots = useSlots(doctorId, date);
  const showLoading = useMinimumLoading(slots.isPending);
  if (showLoading || slots.isPending) return <PanelLoader label="Loading slots" />;
  if (slots.isError) return <p className="text-critical">{slots.error.message}</p>;
  const day = slots.data;
  if (day.doctor.onLeave) return <p className="text-ink-muted">{day.doctor.fullName} is on leave that day.</p>;
  if (day.slots.length === 0) return <p className="text-ink-muted">{day.doctor.fullName} has no sessions that day.</p>;
  if (day.doctor.sessionStatus === "ENDED") return <p className="text-ink-muted">{day.doctor.fullName} has ended OPD for today. Book another day or another doctor.</p>;
  const free = day.slots.filter((s) => s.available).length;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-label text-ink-muted">
        {free} of {day.slots.length} slots free{day.doctor.sessions[0]?.room ? ` · ${day.doctor.sessions[0].room}` : ""}
      </p>
      <div role="group" aria-label="Time" className="flex flex-col gap-3">
        {byPart(day.slots).map((part) => (
          <div key={part.label} role="group" aria-label={part.label} className="flex flex-col gap-1.5">
            <p aria-hidden className="text-label font-medium text-ink-muted">
              {part.label} <span className="font-normal">· {part.slots.filter((s) => s.available).length} free</span>
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] gap-2">
              {part.slots.map((s) => {
                const chosen = value === s.time;
                const state = s.taken ? "Booked" : !s.available ? "Past" : chosen ? "Chosen" : "Free";
                return (
                  <button
                    key={s.time}
                    type="button"
                    disabled={!s.available}
                    aria-pressed={chosen}
                    title={s.taken ? "Already booked" : !s.available ? "This time has passed" : undefined}
                    onClick={() => onChange(s.time)}
                    className={`flex flex-col items-center rounded-sm border px-2 py-1.5 font-mono transition-colors ${
                      chosen
                        ? "border-primary bg-primary text-on-primary"
                        : s.available
                          ? "border-border-strong bg-surface hover:border-primary hover:bg-primary-soft"
                          : "cursor-not-allowed border-border bg-surface-sunken text-ink-muted"
                    }`}
                  >
                    <span className={s.available ? undefined : "line-through"}>{s.time}</span>
                    <span className="font-sans text-caption">{state}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
