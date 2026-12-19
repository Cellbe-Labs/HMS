import type { Metadata } from "next";
import { PantryMenuPage } from "@/features/diet";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Pantry menu" };

export default function Page() {
  return (
    <RequirePermission permission="diet.pantry.manage">
      <PantryMenuPage />
    </RequirePermission>
  );
}
