import type { Metadata } from "next";
import { NewTransferPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Request transfer" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.transfers.manage">
      <NewTransferPage />
    </RequirePermission>
  );
}
