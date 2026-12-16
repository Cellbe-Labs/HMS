import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForAppointmentPage } from "@/features/appointments";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Register patient" };

export default function Page() {
  return (
    <RequirePermission permission="patients.create">
      <Suspense fallback={<PageSkeleton />}>
        <RegisterForAppointmentPage />
      </Suspense>
    </RequirePermission>
  );
}
