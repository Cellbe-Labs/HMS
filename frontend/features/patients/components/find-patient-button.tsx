"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/shared/components/button";
import { Dialog } from "@/shared/components/dialog";
import { PatientPicker } from "./patient-picker";

// "Find patient" from a home page: searches right here in a dialog and opens the chosen
// patient's record, instead of sending the user to the patient list first.
export function FindPatientButton({ label = "Find patient" }: { label?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Search size={18} aria-hidden /> {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Find patient" description="Choose the patient to open their record.">
        <PatientPicker
          embedded
          title="Find patient"
          onPick={(p) => {
            setOpen(false);
            router.push(`/patients/${p.id}`);
          }}
        />
      </Dialog>
    </>
  );
}
