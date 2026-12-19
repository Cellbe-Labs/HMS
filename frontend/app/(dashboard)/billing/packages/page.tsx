import type { Metadata } from "next";
import { PackagesPage } from "@/features/billing";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Packages" };

export default function Page() {
  return (
    <RequirePermission permission="billing.read">
      <PackagesPage />
    </RequirePermission>
  );
}
