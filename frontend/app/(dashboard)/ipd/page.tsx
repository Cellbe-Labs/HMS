import type { Metadata } from "next";
import { AdmissionListPage } from "@/features/ipd";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Admitted patients" };

export default function Page() {
  return (
    <RequirePermission anyOf={["ipd.read", "ipd.list.read"]}>
      <AdmissionListPage />
    </RequirePermission>
  );
}
