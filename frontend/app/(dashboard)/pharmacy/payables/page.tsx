import type { Metadata } from "next";
import { PayablesPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Supplier payments" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <PayablesPage />
    </RequirePermission>
  );
}
