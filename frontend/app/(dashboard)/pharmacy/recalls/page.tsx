import type { Metadata } from "next";
import { RecallsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Batch recalls" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.recall.manage">
      <RecallsPage />
    </RequirePermission>
  );
}
