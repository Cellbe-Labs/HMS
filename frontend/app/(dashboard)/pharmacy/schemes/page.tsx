import type { Metadata } from "next";
import { SchemesPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Schemes" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <SchemesPage />
    </RequirePermission>
  );
}
