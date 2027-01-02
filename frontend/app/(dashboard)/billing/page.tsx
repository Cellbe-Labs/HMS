import type { Metadata } from "next";
import { BillingHome } from "@/features/billing";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Billing" };

export default function Page() {
  return (
    <RequirePermission permission="billing.read">
      <BillingHome />
    </RequirePermission>
  );
}
