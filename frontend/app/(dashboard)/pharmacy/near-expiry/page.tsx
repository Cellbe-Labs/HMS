import type { Metadata } from "next";
import { NearExpiryPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Near-expiry stock" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <NearExpiryPage />
    </RequirePermission>
  );
}
