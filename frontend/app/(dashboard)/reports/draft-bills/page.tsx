import type { Metadata } from "next";
import { DraftBillsPage } from "@/features/reports";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Draft bills" };

export default function Page() {
  return (
    <RequirePermission permission="reports.dues">
      <DraftBillsPage />
    </RequirePermission>
  );
}
