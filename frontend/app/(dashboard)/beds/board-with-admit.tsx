"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { BedBoardPage } from "@/features/beds";

function GoToAdmit({ bedId, onClose }: { bedId: string; onClose: () => void }) {
  const router = useRouter();
  useEffect(() => {
    router.push(`/ipd/admit?bedId=${bedId}`);
    onClose();
  }, [router, bedId, onClose]);
  return null;
}

// The bed board with "Admit to this bed": opens the admission page with the chosen bed.
export function BedBoardWithAdmit() {
  return <BedBoardPage renderAdmit={({ bedId, onClose }) => <GoToAdmit bedId={bedId} onClose={onClose} />} />;
}
