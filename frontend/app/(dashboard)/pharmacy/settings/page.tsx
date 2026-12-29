import type { Metadata } from "next";
import { PharmacySettingsPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Counter settings" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.settings.manage">
      <PharmacySettingsPage />
    </RequirePermission>
  );
}
