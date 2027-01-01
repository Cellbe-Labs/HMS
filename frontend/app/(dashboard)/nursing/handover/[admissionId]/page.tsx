import type { Metadata } from "next";
import { Suspense } from "react";
import { AdmissionHandoverPage } from "@/features/nursing";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";
import { AdmissionPatientBanner } from "../../patient-banner-slot";

export const metadata: Metadata = { title: "Shift handover" };

// The id is only known at request time, so it is read inside Suspense.
async function Handover({ params, searchParams }: { params: PageProps<"/nursing/handover/[admissionId]">["params"]; searchParams: Promise<{ write?: string }> }) {
  const { admissionId } = await params;
  const { write } = await searchParams;
  return <AdmissionHandoverPage admissionId={admissionId} banner={<AdmissionPatientBanner admissionId={admissionId} />} startWriting={write === "1"} />;
}

export default function Page({ params, searchParams }: PageProps<"/nursing/handover/[admissionId]">) {
  return (
    <RequirePermission permission="nursing.read">
      <Suspense fallback={<PageSkeleton variant="patient" />}>
        <Handover params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}
