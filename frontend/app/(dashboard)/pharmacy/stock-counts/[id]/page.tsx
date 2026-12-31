import type { Metadata } from "next";
import { StockCountDetailPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Stock count" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.stock.count">
      <StockCountDetailPage id={id} />
    </RequirePermission>
  );
}
