import type { Metadata } from "next";
import { AdmissionEstimatePage } from "@/features/ipd";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Admission estimate" };

export default function Page() {
  return (
    <RequirePermission anyOf={["ipd.read", "ipd.list.read"]}>
      <AdmissionEstimatePage />
    </RequirePermission>
  );
}
