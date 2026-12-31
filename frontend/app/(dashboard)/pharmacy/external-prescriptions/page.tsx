import type { Metadata } from "next";
import { ExternalPrescriptionsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Outside prescriptions" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <ExternalPrescriptionsPage />
    </RequirePermission>
  );
}
