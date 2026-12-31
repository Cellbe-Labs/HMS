import type { Metadata } from "next";
import { MedicineImportPage } from "@/features/pharmacy";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Import medicines" };

export default function Page() {
  return (
    <RequirePermission permission="pharmacy.medicines.manage">
      <MedicineImportPage />
    </RequirePermission>
  );
}
