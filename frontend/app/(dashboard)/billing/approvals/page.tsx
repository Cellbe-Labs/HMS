import type { Metadata } from "next";
import { ApprovalsPage } from "@/features/billing";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Approvals" };

export default function Page() {
  return (
    <RequirePermission anyOf={["billing.refunds.approve", "billing.discount.approve"]}>
      <ApprovalsPage />
    </RequirePermission>
  );
}
