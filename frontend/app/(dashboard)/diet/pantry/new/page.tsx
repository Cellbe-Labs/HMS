import type { Metadata } from "next";
import { PantryPatientPicker } from "@/features/diet";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "New pantry order" };

export default function Page() {
  return (
    <RequirePermission permission="diet.pantry.order">
      <PantryPatientPicker />
    </RequirePermission>
  );
}
