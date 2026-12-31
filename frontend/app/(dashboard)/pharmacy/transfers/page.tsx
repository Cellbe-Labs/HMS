import type { Metadata } from "next";
import { TransfersPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Stock transfers" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.transfers.manage">
      <TransfersPage />
    </RequirePermission>
  );
}
