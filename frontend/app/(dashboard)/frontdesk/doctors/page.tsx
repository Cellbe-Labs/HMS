import type { Metadata } from "next";
import { DoctorsAvailablePage } from "@/features/frontdesk";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Doctors available" };

export default function Page() {
  return (
    <RequirePermission permission="appointments.read">
      <DoctorsAvailablePage />
    </RequirePermission>
  );
}
