"use client";

import type { ReactNode } from "react";
import { NewBillPage } from "@/features/billing";
import { StayBillNotice } from "@/features/ipd";

// Billing and inpatients come together here, so neither feature imports the other.
export function NewBillWithStay({ patientId, patientHeader }: { patientId?: string; patientHeader?: ReactNode }) {
  return <NewBillPage patientId={patientId} patientHeader={patientHeader} patientNotice={(id) => <StayBillNotice patientId={id} />} />;
}
