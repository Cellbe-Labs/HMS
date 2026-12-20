import type { Metadata } from "next";
import { LeadsPage } from "@/features/crm";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Enquiries" };

export default function Page() {
  return (
    <RequirePermission anyOf={["crm.read", "crm.enquiries.manage"]}>
      <LeadsPage />
    </RequirePermission>
  );
}
