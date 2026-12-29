import type { Metadata } from "next";
import { ReorderPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Reorder" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <ReorderPage />
    </RequirePermission>
  );
}
