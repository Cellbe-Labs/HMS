import type { Metadata } from "next";
import { PurchaseOrdersPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Purchase orders" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <PurchaseOrdersPage />
    </RequirePermission>
  );
}
