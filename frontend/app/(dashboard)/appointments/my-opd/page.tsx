import type { Metadata } from "next";
import { MyOpdCard } from "@/features/appointments";
import { PageHeader } from "@/shared/components/page-header";
import { RequirePermission } from "@/shared/components/require-permission";

export const metadata: Metadata = { title: "My OPD" };

export default function Page() {
  return (
    <RequirePermission permission="appointments.session.run">
      <PageHeader title="My OPD" description="Start, pause or end your OPD for today, and post a delay notice." />
      <MyOpdCard />
    </RequirePermission>
  );
}
