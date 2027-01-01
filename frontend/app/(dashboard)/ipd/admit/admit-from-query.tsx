"use client";

import { useSearchParams } from "next/navigation";
import { AdmitPage } from "@/features/ipd";

// The admission page opened with a patient, bed, doctor or OPD visit already chosen (from the query).
export function AdmitFromQuery() {
  const q = useSearchParams();
  return (
    <AdmitPage
      initialPatientId={q.get("patientId") ?? undefined}
      initialBedId={q.get("bedId") ?? undefined}
      initialDoctorId={q.get("doctorId") ?? undefined}
      initialVisitId={q.get("visitId") ?? undefined}
    />
  );
}
