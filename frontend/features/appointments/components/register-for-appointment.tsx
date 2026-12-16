"use client";

import { useSearchParams } from "next/navigation";
import { RegisterPatientPage } from "@/features/patients";
import { Alert } from "@/shared/components/alert";
import { useAppointment, useLinkPatient } from "../hooks/use-appointments";

// Registering someone who booked by phone: the form starts with the caller's name and phone, and
// saving the record links it to the appointment and checks them in at the front of today's line.
export function RegisterForAppointmentPage() {
  const params = useSearchParams();
  const id = params.get("appointment") ?? "";
  const appointment = useAppointment(id);
  const link = useLinkPatient();
  const a = appointment.data;
  if (!id) return <RegisterPatientPage />;
  if (appointment.isPending) return null;
  return (
    <RegisterPatientPage
      prefill={{ name: a?.patient.fullName ?? params.get("name") ?? "", phone: a?.guestPhone ?? params.get("phone") ?? "" }}
      banner={
        a && (
          <Alert tone="info" title={a.doctor.name ? `Phone booking, token ${a.tokenNumber} with ${a.doctor.name}` : "Phone booking, doctor to be decided"}>
            Saving this record links it to the booking and checks the patient in, ahead of walk-ins.
          </Alert>
        )
      }
      afterRegister={async (patient) => {
        if (!a) return;
        await link.mutateAsync({ id: a.id, patientId: patient.id, checkIn: true, version: a.version });
        return `/appointments?date=${a.date}`;
      }}
    />
  );
}
