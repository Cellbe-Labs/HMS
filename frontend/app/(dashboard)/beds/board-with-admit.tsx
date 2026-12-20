"use client";

import { BedBoardPage } from "@/features/beds";
import { AdmitDialog } from "@/features/ipd";

// The bed board with "Admit to this bed": the IPD admit flow opens with the chosen bed.
export function BedBoardWithAdmit() {
  return <BedBoardPage renderAdmit={({ bedId, onClose }) => <AdmitDialog open initialBedId={bedId} onClose={onClose} onAdmitted={() => {}} />} />;
}
