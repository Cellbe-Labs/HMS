"use client";

import Link from "next/link";
import { buttonClass } from "@/shared/components/button";
import { usePermission } from "@/shared/hooks/use-permission";

// "Admit" on the patient record: opens the admission page with this patient chosen.
export function AdmitPatientAction({ patientId }: { patientId: string }) {
  const allowed = usePermission("ipd.admit");
  if (!allowed) return null;
  return (
    <Link href={`/ipd/admit?patientId=${patientId}`} className={buttonClass("secondary", "sm")}>
      Admit patient
    </Link>
  );
}
