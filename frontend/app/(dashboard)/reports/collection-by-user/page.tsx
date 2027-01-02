import type { Metadata } from "next";
import { CollectionByUserPage } from "@/features/reports";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Collection by user" };

export default function Page() {
  return (
    <RequirePermission permission="reports.revenue">
      <CollectionByUserPage />
    </RequirePermission>
  );
}
