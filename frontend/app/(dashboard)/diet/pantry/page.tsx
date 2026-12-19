import type { Metadata } from "next";
import { PantryQueuePage } from "@/features/diet";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Pantry orders" };

export default function Page() {
  return (
    <RequirePermission anyOf={["diet.read", "diet.pantry.order", "diet.pantry.manage"]}>
      <PantryQueuePage />
    </RequirePermission>
  );
}
