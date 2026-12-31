import type { Metadata } from "next";
import { PurchaseOrderFormPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "New purchase order" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.purchase_orders.manage">
      <PurchaseOrderFormPage />
    </RequirePermission>
  );
}
