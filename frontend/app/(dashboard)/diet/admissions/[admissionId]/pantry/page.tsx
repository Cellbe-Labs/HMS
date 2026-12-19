import type { Metadata } from "next";
import { Suspense } from "react";
import { NewPantryOrderPage } from "@/features/diet";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";
import { AdmissionPatientBanner } from "../patient-banner-slot";

export const metadata: Metadata = { title: "New pantry order" };

// The id is only known at request time, so it is read inside Suspense.
async function NewOrder({ params }: { params: Promise<{ admissionId: string }> }) {
  const { admissionId } = await params;
  return <NewPantryOrderPage admissionId={admissionId} banner={<AdmissionPatientBanner admissionId={admissionId} />} />;
}

export default function Page({ params }: { params: Promise<{ admissionId: string }> }) {
  return (
    <RequirePermission permission="diet.pantry.order">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <NewOrder params={params} />
      </Suspense>
    </RequirePermission>
  );
}
