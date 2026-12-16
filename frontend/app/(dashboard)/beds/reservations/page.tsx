import type { Metadata } from "next";
import { ReservationsPage } from "@/features/beds";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Bed reservations" };

export default function Page() {
  return (
    <RequirePermission permission="beds.read">
      <ReservationsPage />
    </RequirePermission>
  );
}
