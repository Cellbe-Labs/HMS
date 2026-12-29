import type { Metadata } from "next";
import { TransferNotePrintPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Transfer note" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.transfers.manage">
      <TransferNotePrintPage id={id} />
    </RequirePermission>
  );
}
