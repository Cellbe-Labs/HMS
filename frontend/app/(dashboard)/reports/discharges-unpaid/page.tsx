import type { Metadata } from "next";
import { DischargesUnpaidPage } from "@/features/reports";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Discharges with unpaid bills" };

export default function Page() {
  return (
    <RequirePermission permission="reports.dues">
      <DischargesUnpaidPage />
    </RequirePermission>
  );
}
