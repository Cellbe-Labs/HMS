"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdmitDialog } from "@/features/ipd";
import { Button } from "@/shared/components/button";
import { usePermission } from "@/shared/hooks/use-permission";

// "Admit" on the patient record: opens the admission form with this patient chosen.
export function AdmitPatientAction({ patientId }: { patientId: string }) {
  const allowed = usePermission("ipd.admit");
  const [open, setOpen] = useState(false);
  const router = useRouter();
  if (!allowed) return null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={() => setOpen(true)}>
        Admit patient
      </Button>
      <AdmitDialog open={open} onClose={() => setOpen(false)} onAdmitted={() => router.push("/ipd")} initialPatientId={patientId} />
    </>
  );
}
