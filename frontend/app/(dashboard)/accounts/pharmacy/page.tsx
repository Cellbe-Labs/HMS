import type { Metadata } from "next";
import { PharmacyPostingsPage } from "@/features/accounts";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Pharmacy postings" };

export default function Page() {
  return (
    <RequirePermission permission="accounts.read">
      <PharmacyPostingsPage />
    </RequirePermission>
  );
}
