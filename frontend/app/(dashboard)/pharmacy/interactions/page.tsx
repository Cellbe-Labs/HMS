import type { Metadata } from "next";
import { InteractionsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Drug safety" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <InteractionsPage />
    </RequirePermission>
  );
}
