import type { Metadata } from "next";
import { StockCountsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Stock counts" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.stock.count">
      <StockCountsPage />
    </RequirePermission>
  );
}
