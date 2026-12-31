import type { Metadata } from "next";
import { StoresPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Pharmacy stores" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.read">
      <StoresPage />
    </RequirePermission>
  );
}
