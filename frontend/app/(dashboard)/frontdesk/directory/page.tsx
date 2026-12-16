import type { Metadata } from "next";
import { DepartmentDirectoryPage } from "@/features/frontdesk";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "Department directory" };

export default function Page() {
  return (
    <RequirePermission permission="settings.read">
      <DepartmentDirectoryPage />
    </RequirePermission>
  );
}
