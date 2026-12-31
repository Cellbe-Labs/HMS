import type { Metadata } from "next";
import { PriceListDetailPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Price list" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.read">
      <PriceListDetailPage id={id} />
    </RequirePermission>
  );
}
