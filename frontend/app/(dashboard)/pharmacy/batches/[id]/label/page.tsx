import type { Metadata } from "next";
import { BatchLabelPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Batch label" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.read">
      <BatchLabelPage batchId={id} />
    </RequirePermission>
  );
}
