import type { Metadata } from "next";
import { RecallNoticePrintPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Recall notice" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.recall.manage">
      <RecallNoticePrintPage id={id} />
    </RequirePermission>
  );
}
