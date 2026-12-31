import type { Metadata } from "next";
import { StockCountSheetPrintPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Count sheet" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.stock.count">
      <StockCountSheetPrintPage id={id} />
    </RequirePermission>
  );
}
