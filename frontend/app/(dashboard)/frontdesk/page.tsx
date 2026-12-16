import type { Metadata } from "next";
import { FrontdeskHomePage } from "@/features/frontdesk";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Front desk" };

export default function Page() {
  return (
    <RequirePermission anyOf={["appointments.read", "frontdesk.enquiry.read"]}>
      <FrontdeskHomePage />
    </RequirePermission>
  );
}
