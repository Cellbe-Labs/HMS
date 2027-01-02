"use client";

import Link from "next/link";
import { Alert } from "@/shared/components/alert";
import { buttonClass } from "@/shared/components/button";
import { useOpenStay } from "../hooks/use-ipd";

// On a new bill: an admitted patient's charges belong on the stay's running bill.
export function StayBillNotice({ patientId }: { patientId: string }) {
  const stay = useOpenStay(patientId);
  if (!stay) return null;
  return (
    <Alert tone="warning" title={`This patient is admitted (${stay.admissionNumber}) and has a running stay bill`}>
      <p>Charges for the stay go on that bill. Start a separate bill only for something outside the stay.</p>
      {stay.admissionId && (
        <Link href={`/ipd/${stay.admissionId}?tab=bill`} className={buttonClass("secondary", "sm")}>
          Add to stay bill
        </Link>
      )}
    </Alert>
  );
}
