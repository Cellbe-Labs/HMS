"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { DataTable, type Column, type DataTableProps } from "@/shared/components/data-table";
import { StatusPill } from "@/shared/components/status-pill";
import { formatDay } from "@/shared/lib/format";
import { APPOINTMENT_STATUS, VISIT_TYPE_LABELS, type Appointment } from "../types";
import { AppointmentActions } from "./appointment-actions";

// Appointments in queue order: token, time (or "Walk-in"), patient, doctor, the reason, and the
// state in words, with the next steps. `showDate` for lists across days.
export function AppointmentsTable({
  appointments,
  caption,
  showDate = false,
  showPatient = true,
  emptyMessage,
  onHasRecord,
  ...table
}: {
  appointments: Appointment[] | undefined;
  caption: string;
  showDate?: boolean;
  showPatient?: boolean;
  emptyMessage: string;
  onHasRecord?: (a: Appointment) => void;
  toolbar?: ReactNode;
} & Pick<DataTableProps<Appointment>, "loading" | "busy" | "error" | "pagination">) {
  const columns: Column<Appointment>[] = [
    { key: "token", header: "Token", numeric: true, cell: (a) => <span className="font-mono text-[18px] font-medium">{a.tokenNumber}</span> },
    ...(showDate ? [{ key: "date", header: "Day", cell: (a: Appointment) => <span className="font-mono whitespace-nowrap">{formatDay(a.date)}</span> }] : []),
    { key: "time", header: "Time", cell: (a) => (a.time ? <span className="font-mono">{a.time}</span> : <span className="text-ink-muted">Walk-in</span>) },
    ...(showPatient
      ? [
          {
            key: "patient",
            header: "Patient",
            cell: (a: Appointment) =>
              a.patient.id ? (
                <Link href={`/patients/${a.patient.id}`} className="text-primary hover:underline">
                  <span className="font-medium">{a.patient.fullName}</span>
                </Link>
              ) : (
                <span className="flex flex-col">
                  <span className="font-medium">{a.patient.fullName}</span>
                  <span className="text-caption text-ink-muted">Phone booking{a.guestPhone ? ` · ${a.guestPhone}` : ""} · not registered</span>
                </span>
              ),
          },
        ]
      : []),
    { key: "doctor", header: "Doctor", cell: (a) => a.doctor.name ?? <span className="text-ink-muted">{a.doctor.id ? "—" : "To be decided"}</span> },
    {
      key: "visit",
      header: "Visit",
      cell: (a) => (
        <span className="flex flex-col">
          <span>
            {VISIT_TYPE_LABELS[a.visitType]}
            {a.mode === "TELECONSULT" && <span className="text-ink-muted"> · Video call</span>}
          </span>
          {a.reason && <span className="text-caption text-ink-muted">{a.reason}</span>}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (a) => (
        <span className="flex flex-col items-start gap-1">
          <StatusPill tone={APPOINTMENT_STATUS[a.status].tone}>{APPOINTMENT_STATUS[a.status].label}</StatusPill>
          {a.cancelReason && <span className="text-caption text-ink-muted">{a.cancelReason}</span>}
        </span>
      ),
    },
  ];
  // Position among the waiting patients shown, per doctor, so the reorder buttons appear only where a move is possible.
  const line = new Map<string, number[]>();
  for (const x of appointments ?? []) {
    if (x.status === "CHECKED_IN" && x.doctor.id) line.set(x.doctor.id, [...(line.get(x.doctor.id) ?? []), x.queueRank ?? Number.MAX_SAFE_INTEGER]);
  }
  const moves = (a: Appointment) => {
    const ranks = line.get(a.doctor.id ?? "") ?? [];
    const mine = a.queueRank ?? Number.MAX_SAFE_INTEGER;
    return { canMoveUp: ranks.some((r) => r < mine), canMoveDown: ranks.some((r) => r > mine) };
  };
  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={appointments}
      rowKey={(a) => a.id}
      actions={(a) => <AppointmentActions appointment={a} onHasRecord={onHasRecord} {...moves(a)} />}
      actionsHeader="Next step"
      emptyMessage={emptyMessage}
      {...table}
    />
  );
}
