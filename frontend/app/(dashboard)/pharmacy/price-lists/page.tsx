import type { Metadata } from "next";
import { PriceListsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Price lists" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <PriceListsPage />
    </RequirePermission>
  );
}
