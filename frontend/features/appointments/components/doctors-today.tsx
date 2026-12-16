"use client";

import { Settings2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/shared/components/button";
import { Card } from "@/shared/components/card";
import { SkeletonList } from "@/shared/components/skeleton";
import { usePermission } from "@/shared/hooks/use-permission";
import { useDoctorDays } from "../hooks/use-appointments";
import { bookedLine, DoctorPresencePill } from "./doctor-presence-pill";
import { OpdSessionControls } from "./opd-session-controls";
import { DelayNotice, OpdSessionPill } from "./opd-session-pill";

// Today's OPD doctors for the desk: whether each is in (from HR check-in), their hours and how
// many are booked. Polled every 30 s, so a doctor checking in shows up without a reload.
export function DoctorsTodayList({ date }: { date: string }) {
  const doctors = useDoctorDays(date, undefined, { live: true });
  // The desk runs any doctor's OPD from here (decision 0025): one row open at a time.
  const canManage = usePermission("appointments.session.manage");
  const [open, setOpen] = useState<string | null>(null);
  const working = (doctors.data ?? []).filter((d) => d.sessions.length > 0 || d.presence === "PRESENT" || d.presence === "LEFT");
  return (
    <Card title="Doctors today" description="Whether each doctor has checked in, and how their OPD is going. Updates every 30 seconds.">
      {doctors.isPending ? (
        <SkeletonList rows={3} label="Checking today's doctors" />
      ) : doctors.isError ? (
        <p className="text-ink-muted">Doctors could not load. {doctors.error.message}</p>
      ) : working.length === 0 ? (
        <p className="text-ink-muted">No OPD sessions today.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {working.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex flex-col">
                <span className="font-medium">{d.fullName}</span>
                <span className="text-caption text-ink-muted">{d.department?.name ?? d.specialty ?? "OPD"}</span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                {d.sessions.length > 0 && <span className="font-mono text-label text-ink-muted">{d.sessions.map((s) => `${s.start}–${s.end}`).join(", ")}</span>}
                <span className="text-label text-ink-muted">{bookedLine(d)}</span>
                <DoctorPresencePill presence={d.presence} />
                <OpdSessionPill status={d.sessionStatus} />
                <DelayNotice delayMinutes={d.delayMinutes} delayReason={d.delayReason} />
                {canManage && d.sessions.length > 0 && (
                  <Button size="sm" variant="ghost" aria-expanded={open === d.id} aria-controls={`opd-${d.id}`} onClick={() => setOpen(open === d.id ? null : d.id)}>
                    <Settings2 size={16} aria-hidden /> {open === d.id ? "Close" : "Manage OPD"}
                  </Button>
                )}
              </span>
              {canManage && open === d.id && (
                <div id={`opd-${d.id}`} className="w-full rounded-sm border border-border bg-ground p-3">
                  <OpdSessionControls doctor={d} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
