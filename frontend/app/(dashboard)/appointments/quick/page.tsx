import type { Metadata } from "next";
import { QuickBookingPage } from "@/features/appointments";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Quick booking" };

export default function Page() {
  return (
    <RequirePermission permission="appointments.book">
      <QuickBookingPage />
    </RequirePermission>
  );
}
