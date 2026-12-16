"use client";

import { useHospital } from "@/features/settings";
import { Alert } from "@/shared/components/alert";
import { PrintLayout } from "@/shared/components/print-layout";
import { PageSkeleton } from "@/shared/components/skeleton";
import { ApiError } from "@/shared/lib/api-client";
import { formatDay } from "@/shared/lib/format";
import { useAppointment } from "../hooks/use-appointments";

// The slip the patient carries to the doctor's room: token in large type, who, where and when.
// Only name, MRN, doctor and token; no reason for the visit or clinical detail.
export function TokenSlipPage({ appointmentId }: { appointmentId: string }) {
  const hospital = useHospital();
  const appointment = useAppointment(appointmentId);

  if (appointment.isPending || hospital.isPending) return <PageSkeleton />;
  if (appointment.isError) {
    const missing = appointment.error instanceof ApiError && appointment.error.status === 404;
    return (
      <Alert tone={missing ? "warning" : "critical"} title={missing ? "Appointment not found" : "Appointment could not load"}>
        {missing ? "Go back to the queue and search again." : appointment.error.message}
      </Alert>
    );
  }
  if (hospital.isError) {
    return (
      <Alert tone="critical" title="Hospital details could not load">
        {hospital.error.message}
      </Alert>
    );
  }

  const a = appointment.data;
  return (
    <PrintLayout hospital={hospital.data} title="Token slip" backHref="/appointments" backLabel="Back to queue">
      {a.status === "CANCELLED" && (
        <div className="mb-3 print:hidden">
          <Alert tone="warning" title="This appointment is cancelled">
            Do not hand this slip to the patient.
          </Alert>
        </div>
      )}
      <div className="mx-auto flex w-full max-w-[90mm] flex-col gap-3 rounded-md border-2 border-ink p-4 text-[10pt] leading-snug">
        <p className="text-center text-[9pt] uppercase">Token</p>
        <p aria-label={`Token ${a.tokenNumber}`} className="text-center font-mono text-[48pt] leading-none font-bold">
          {a.tokenNumber}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 border-t border-ink pt-2">
          <dt>Patient</dt>
          <dd className="font-semibold">{a.patient.fullName}</dd>
          <dt>MRN</dt>
          <dd className="font-mono">{a.patient.mrn}</dd>
          <dt>Doctor</dt>
          <dd className="font-semibold">{a.doctor.name ?? "To be decided"}</dd>
          {a.room && (
            <>
              <dt>Room</dt>
              <dd className="font-semibold">{a.room}</dd>
            </>
          )}
          <dt>Date</dt>
          <dd className="font-mono">{formatDay(a.date)}</dd>
          <dt>Time</dt>
          <dd className="font-mono">{a.time ?? "Walk-in"}</dd>
        </dl>
        <p className="border-t border-ink pt-2 text-[8.5pt]">Wait for your token number to be called. Keep this slip with you.</p>
      </div>
    </PrintLayout>
  );
}
