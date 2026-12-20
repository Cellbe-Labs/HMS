import type { Metadata } from "next";
import { ShiftCashPage } from "@/features/frontdesk";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Shift cash" };

export default function Page() {
  return (
    <RequirePermission anyOf={["billing.payments.record", "accounts.post"]}>
      <ShiftCashPage />
    </RequirePermission>
  );
}
