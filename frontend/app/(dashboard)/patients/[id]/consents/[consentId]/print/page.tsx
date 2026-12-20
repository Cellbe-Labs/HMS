import type { Metadata } from "next";
import { Suspense } from "react";
import { ConsentPrintPage } from "@/features/patients";
import { RequirePermission } from "@/shared/components/require-permission";
import { PageSkeleton } from "@/shared/components/skeleton";

export const metadata: Metadata = { title: "Consent form" };

async function Form({ params }: { params: PageProps<"/patients/[id]/consents/[consentId]/print">["params"] }) {
  const { id, consentId } = await params;
  return <ConsentPrintPage patientId={id} consentId={consentId} />;
}

export default function Page({ params }: PageProps<"/patients/[id]/consents/[consentId]/print">) {
  return (
    <RequirePermission permission="patients.read">
      <Suspense fallback={<PageSkeleton />}>
        <Form params={params} />
      </Suspense>
    </RequirePermission>
  );
}
