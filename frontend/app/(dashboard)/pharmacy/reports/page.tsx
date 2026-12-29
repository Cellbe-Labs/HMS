import type { Metadata } from "next";
import { ReportHubPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Pharmacy reports" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.reports.read">
      <ReportHubPage />
    </RequirePermission>
  );
}
