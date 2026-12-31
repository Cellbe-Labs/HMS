import type { Metadata } from "next";
import { SuppliersPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Suppliers" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <SuppliersPage />
    </RequirePermission>
  );
}
