import type { Metadata } from "next";
import { RecallPatientsPrintPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Recall patient list" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequirePermission permission="pharmacy.recall.manage">
      <RecallPatientsPrintPage id={id} />
    </RequirePermission>
  );
}
